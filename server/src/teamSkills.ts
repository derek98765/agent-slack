import { basename } from 'node:path';
import {
  BUILT_IN_TEMPLATES, ENGINES, PORTRAIT_AVATAR, allSkills, engineStatus, nextFreeName, onVacation, sameAgentName, templateEngine,
  type Agent, type AgentTemplate, type EnginesInfo, type TeamAddition,
} from 'shared';
import type { NewAgent } from './agents.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ensureDm } from './seed.ts';
import { agentSkills, inspectSkillFolder } from './skills.ts';

/** Which skills the team has right now, and which templates would bring the ones it lacks. The app checks these facts;
 *  the Manager judges which skills a job needs. */
export interface SkillContext { engines: () => EnginesInfo; home?: string }

/** The skills an agent can really use here: the folders it is equipped with (its linked file's too) that this Mac has. */
export const workingSkills = (a: Pick<Agent, 'skills' | 'linked'>, home?: string): string[] =>
  agentSkills(allSkills(a), home).map((s) => s.name);

/** Who can be given work: not the Manager, not a Mind, not an agent on vacation. */
export const rosterable = (a: Agent): boolean => !a.admin && a.engine !== 'minds' && !onVacation(a);

/** The skills only one template has: how an older agent, saved before `templateId`, is told to come from it. */
const ownSkills = (t: AgentTemplate): string[] =>
  t.skills.filter((s) => !BUILT_IN_TEMPLATES.some((o) => o.id !== t.id && o.skills.includes(s))).map((s) => basename(s));

/** Whether an agent was made from the template. An older agent doesn't say, so its name tells, or half of the skills
 *  that only this template has. */
function cameFrom(a: Agent, t: AgentTemplate, skills: string[]): boolean {
  if (a.templateId) return a.templateId === t.id;
  if (sameAgentName(a.name, t.name)) return true;
  const own = ownSkills(t);
  return own.length > 0 && own.filter((s) => skills.includes(s)).length >= own.length / 2;
}

/** covered: `agent` has all the template's skills (or, for a template without skills, came from it). adds: `agent` came
 *  from it but lost `skills` (folders). away: the one who has it is on vacation. blocked: it can't be added here. */
export type TemplateState =
  | { kind: 'covered'; agent: Agent }
  | { kind: 'adds'; agent: Agent; skills: string[] }
  | { kind: 'away'; agent: Agent }
  | { kind: 'blocked'; reason: string }
  | { kind: 'new' };

export function templateState(t: AgentTemplate, agents: Agent[], ctx: SkillContext, skillsOf = (a: Agent) => workingSkills(a, ctx.home)): TemplateState {
  const known = agents.filter((a) => !a.admin && a.engine !== 'minds').map((agent) => ({ agent, skills: skillsOf(agent) }));
  // A skill this Mac lacks can't be missed by an agent, or given to one.
  const folders = t.skills.filter((s) => inspectSkillFolder(s, ctx.home).skills.length > 0);
  const missing = (skills: string[]) => folders.filter((f) => !skills.includes(basename(f)));
  const from = known.filter((k) => cameFrom(k.agent, t, k.skills));
  const has = (k: (typeof known)[number]) => (folders.length ? !missing(k.skills).length : from.includes(k));
  const ready = [...from, ...known].filter(has);

  const covered = ready.find((k) => !onVacation(k.agent));
  if (covered) return { kind: 'covered', agent: covered.agent };
  const own = from.find((k) => !onVacation(k.agent));
  if (own) return { kind: 'adds', agent: own.agent, skills: missing(own.skills) };
  const away = ready[0] ?? from[0];
  if (away) return { kind: 'away', agent: away.agent };
  if (t.skills.length && !folders.length) return { kind: 'blocked', reason: "its skills aren't on this Mac" };
  if (t.needsEngine && !engineStatus(ctx.engines(), t.needsEngine).available) return { kind: 'blocked', reason: `it needs ${ENGINES[t.needsEngine].short}, which isn't connected` };
  return { kind: 'new' };
}

export const findTemplate = (ref: string): AgentTemplate | undefined =>
  BUILT_IN_TEMPLATES.find((t) => t.id === ref.trim().toLowerCase()) ?? BUILT_IN_TEMPLATES.find((t) => sameAgentName(t.name, ref));

/** The settings a new agent takes from a template. Its engine, when this Mac lacks it, is Claude with its default model. */
export function templateAgent(t: AgentTemplate, engines: EnginesInfo, taken: readonly string[]): NewAgent {
  const { engine, model } = templateEngine(t, engines);
  return {
    templateId: t.id, name: nextFreeName(t.name, taken), avatar: PORTRAIT_AVATAR, portrait: t.portrait, description: t.description, persona: t.persona,
    language: t.language, replyLength: t.replyLength, tone: t.tone, engine, model, sandbox: t.sandbox, networkAccess: t.networkAccess,
    askPatterns: t.askPatterns, disallowedTools: t.disallowedTools, maxBudgetUsd: t.maxBudgetUsd, skills: t.skills, useChrome: t.useChrome && ENGINES[engine].chrome,
  };
}

export interface Staff { agentIds: string[]; adds: TeamAddition[] }

/** Names as the Manager writes them, matched to agents: a name or slug, or "new:<template>" for an expert the team lacks.
 *  Someone who can't take part is left out; null when an expert was named who can't be had, since the rest isn't the
 *  roster it meant. The facts decide what "new:" becomes: an agent who already has the skills is simply used. */
export function resolveStaff(agents: Agent[], names: string[], ctx: SkillContext): Staff | null {
  const agentIds: string[] = [];
  const adds: TeamAddition[] = [];
  const use = (a: Agent) => { if (rosterable(a) && !agentIds.includes(a.id)) agentIds.push(a.id); };
  for (const raw of names) {
    const ref = raw.trim().replace(/^@/, '');
    const wantsNew = /^new\s*:/i.test(ref);
    const name = ref.replace(/^new\s*:\s*/i, '').trim();
    const agent = wantsNew ? undefined : agents.find((x) => x.id === name || x.name.toLowerCase() === name.toLowerCase() || x.slug.toLowerCase() === name.toLowerCase());
    if (agent) { use(agent); continue; }
    // A template's plain name counts too: the Manager may forget the "new:".
    const t = findTemplate(name);
    if (!t) { if (wantsNew) return null; continue; }
    if (adds.some((x) => x.templateId === t.id)) continue;
    const state = templateState(t, agents, ctx);
    if (state.kind === 'away' || state.kind === 'blocked') return null;
    if (state.kind === 'covered') { use(state.agent); continue; }
    if (state.kind === 'adds') {
      use(state.agent);
      adds.push({ templateId: t.id, name: state.agent.name, agentId: state.agent.id, skills: state.skills });
    } else adds.push({ templateId: t.id, name: t.name });
  }
  return { agentIds, adds };
}

/** What each of these agents can do now, kept on a card so Start can tell when one lost a skill since. */
export function skillsNow(agents: Agent[], ids: string[], home?: string): Record<string, string[]> | undefined {
  const entries = ids.flatMap((id) => {
    const a = agents.find((x) => x.id === id);
    const skills = a ? workingSkills(a, home) : [];
    return skills.length ? [[id, skills] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

const ASK_AGAIN = 'Ask the Manager for another option.';

/** Why what a card promised no longer holds, or null: an agent lost a skill since, or an expert can't be added now. */
export function staffProblem(agents: Agent[], card: { adds?: TeamAddition[]; skills?: Record<string, string[]> }, ctx: SkillContext): string | null {
  for (const [id, had] of Object.entries(card.skills ?? {})) {
    const a = agents.find((x) => x.id === id);
    const now = a ? workingSkills(a, ctx.home) : [];
    const lost = a ? had.filter((s) => !now.includes(s)) : [];
    if (lost.length) return `${a!.name} no longer has ${lost.length === 1 ? 'the skill' : 'the skills'} ${lost.join(', ')}. ${ASK_AGAIN}`;
  }
  for (const add of card.adds ?? []) {
    if (add.agentId) continue; // its roster check covers it: the agent is still there and at work
    const t = findTemplate(add.templateId);
    if (!t) return `${add.name} can't be added any more. ${ASK_AGAIN}`;
    const state = templateState(t, agents, ctx);
    if (state.kind === 'away') return `${state.agent.name} already does this but is on vacation. ${ASK_AGAIN}`;
    if (state.kind === 'blocked') return `${add.name} can't be added: ${state.reason}. ${ASK_AGAIN}`;
    // The card said a new agent joins, not that one of theirs changes.
    if (state.kind === 'adds') return `${state.agent.name} is on your team now, without all of its skills. ${ASK_AGAIN}`;
  }
  return null;
}

/** Adds what the user agreed to on the card, and answers with who each addition is. Call it after every other check. An
 *  expert the team got since is used as is, so trying again never makes a second one. */
export async function addToTeam(deps: { db: Db; bus: EventBus }, adds: TeamAddition[], ctx: SkillContext): Promise<string[]> {
  const { db, bus } = deps;
  const ids: string[] = [];
  let changed = false;
  for (const add of adds) {
    if (add.agentId) {
      const a = db.getAgent(add.agentId);
      if (!a) continue;
      const now = workingSkills(a, ctx.home);
      const back = (add.skills ?? []).filter((f) => !now.includes(basename(f)));
      if (back.length) { db.updateAgent(a.id, { skills: [...new Set([...(a.skills ?? []), ...back])] }); changed = true; }
      ids.push(a.id);
      continue;
    }
    const t = findTemplate(add.templateId)!;
    const agents = db.listAgents();
    const state = templateState(t, agents, ctx);
    let agent = state.kind === 'covered' ? state.agent : null;
    if (!agent) {
      agent = db.createAgent(templateAgent(t, ctx.engines(), agents.map((a) => a.name)));
      changed = true;
    }
    await ensureDm(db, agent);
    ids.push(agent.id);
  }
  if (changed) bus.emit({ type: 'agents.changed' });
  return ids;
}

/** For the Manager's list_agents: each agent's working skills by id, and where each template stands. */
export interface TeamSkills {
  agents: Record<string, string[]>;
  templates: { id: string; name: string; description: string; skills: string[]; state: TemplateState['kind']; agent?: string; missing?: string[]; reason?: string }[];
}

export function teamSkills(agents: Agent[], ctx: SkillContext): TeamSkills {
  // Each agent's folders are read once, not once per template.
  const skills: Record<string, string[]> = Object.fromEntries(agents.map((a) => [a.id, a.engine === 'minds' ? [] : workingSkills(a, ctx.home)]));
  return {
    agents: skills,
    templates: BUILT_IN_TEMPLATES.map((t) => {
      const s = templateState(t, agents, ctx, (a) => skills[a.id]);
      return {
        id: t.id, name: t.name, description: t.description, skills: t.skills.map((f) => basename(f)), state: s.kind,
        ...('agent' in s ? { agent: s.agent.name } : {}), ...(s.kind === 'adds' ? { missing: s.skills.map((f) => basename(f)) } : {}),
        ...(s.kind === 'blocked' ? { reason: s.reason } : {}),
      };
    }),
  };
}

import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { MAX_LANES } from './lanes.ts';
import { templateAgent, type TeamSkills } from './teamSkills.ts';
import {
  APP_SERVER, APP_TOOLS, PREVIEW_PAGES_MAX, sameAgentName,
  type Agent, type AgentTemplate, type ConversationWithMembers, type EnginesInfo, type Task, type TodoBarInfo, type WorkspaceInfo,
} from 'shared';

/** Calls one of the app's own HTTP routes in-process (Hono's `app.request`), so every change the admin makes runs
 *  the same code as the UI: same checks, same events, and every open tab updates live. */
export type AppFetch = (url: string, init: RequestInit) => Response | Promise<Response>;

export interface AppTools {
  server: McpSdkServerConfigWithInstance;
  /** The tool definitions (tests call their handlers directly). */
  definitions: SdkMcpToolDefinition<any>[];
}

/** A route answered with an error: its message is what the tool reports. */
class RouteError extends Error {}

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
const fail = (s: string) => ({ content: [{ type: 'text' as const, text: s }], isError: true });
const lines = (xs: string[], empty: string) => (xs.length ? xs.join('\n') : empty);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "~/Projects/foo" → "/Users/me/Projects/foo"; a relative path is taken from the home folder. */
export function expandPath(p: string): string {
  const t = p.trim();
  if (t === '~') return homedir();
  if (t.startsWith('~/')) return join(homedir(), t.slice(2));
  return isAbsolute(t) ? resolve(t) : resolve(homedir(), t);
}

/** The admin's app tools. Reads and additions run straight away; edits and removals are ask-first (permissions.ts
 *  sends them to the approval card before the handler ever runs). With `channelId` (the admin in a channel) only the
 *  channel tools are there, and they act on that channel and its workspace. */
export function createAppTools(opts: { fetch: AppFetch; channelId?: string | null; main?: boolean; workSourceId?: string }): AppTools {
  const here = opts.channelId ?? null;
  /** The Manager's DM and #general, where a card can offer someone new. */
  const canStaff = !here || !!opts.main;
  const call = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const res = await opts.fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) throw new RouteError((data as { error?: string } | null)?.error ?? `${method} ${url} failed (${res.status})`);
    return data as T;
  };
  const run = (fn: () => Promise<string>) => fn().then(text, (e: unknown) => fail(errText(e)));

  // ---- lookups: every tool takes an id or a name
  const workspaces = () => call<{ workspaces: WorkspaceInfo[] }>('GET', '/api/workspaces');
  const agents = () => call<Agent[]>('GET', '/api/agents');
  const channels = async () => (await call<ConversationWithMembers[]>('GET', '/api/conversations')).filter((c) => c.kind === 'group');
  /** The workspace named (id or name), or the only one when none is named (there is no selected project: stage 47). */
  const findWorkspace = async (ref?: string): Promise<WorkspaceInfo> => {
    const { workspaces: list } = await workspaces();
    if (!ref?.trim()) {
      const ws = list.length === 1 ? list[0] : null;
      if (!ws) throw new Error(list.length ? 'Say which project.' : 'There is no project yet. Create one with add_workspace.');
      return ws;
    }
    const r = ref.trim();
    const ws = list.find((w) => w.id === r) ?? list.find((w) => w.name.toLowerCase() === r.toLowerCase())
      ?? list.find((w) => w.path && expandPath(r) === w.path);
    if (!ws) throw new Error(`No project "${r}". Projects: ${list.map((w) => w.name).join(', ') || 'none'}.`);
    return ws;
  };
  const findAgent = (list: Agent[], ref: string): Agent => {
    const r = ref.trim().replace(/^@/, '');
    const a = list.find((x) => x.id === r) ?? list.find((x) => sameAgentName(x.name, r));
    if (!a) throw new Error(`No agent "${r}". Agents: ${list.map((x) => x.name).join(', ')}.`);
    return a;
  };
  const findChannel = async (ref: string): Promise<ConversationWithMembers> => {
    const r = ref.trim().replace(/^#/, '');
    const list = await channels();
    const hits = list.filter((c) => c.id === r || c.title.toLowerCase() === r.toLowerCase());
    if (hits.length > 1) {
      const { workspaces: ws } = await workspaces();
      throw new Error(`More than one channel is called #${r} (in ${hits.map((c) => (c.workspaceId ? ws.find((w) => w.id === c.workspaceId)?.name ?? '?' : 'no project')).join(', ')}): use its id.`);
    }
    if (!hits.length) throw new Error(`No channel "#${r}". Channels: ${list.map((c) => `#${c.title}`).join(', ') || 'none'}.`);
    return hits[0];
  };

  const describeAgent = (a: Agent) => `- ${a.name} (id ${a.id})${a.admin ? ' [Manager: you]' : ''}${a.status === 'vacation' ? ' [on vacation]' : ''}: ${a.description || '(no description)'} · ${a.engine}${a.model ? ` ${a.model}` : ''}${a.reasoningEffort ? ` (${a.reasoningEffort} effort)` : ''}`;
  /** A template worth a word to the Manager: one the team lacks, and what to write to suggest it. */
  const describeTemplate = (t: TeamSkills['templates'][number]): string[] => {
    if (t.state === 'covered') return [];
    if (t.state === 'adds') return [`- new:${t.id}: ${t.agent} was made as the ${t.name} but no longer has ${t.missing!.join(', ')}. Suggesting new:${t.id} offers the user to give those back to ${t.agent}.`];
    if (t.state === 'away') return [`- ${t.name}: ${t.agent} is this expert but is on vacation. Say so if the work needs them. A copy can't be suggested.`];
    if (t.state === 'blocked') return [`- ${t.name}: can't be added, because ${t.reason}.`];
    return [`- new:${t.id} (${t.name}, not made yet): ${t.description}.${t.skills.length ? ` Skills: ${t.skills.join(', ')}` : ''}`];
  };
  const describeChannel = (c: ConversationWithMembers, ws: WorkspaceInfo[]) =>
    `- #${c.title} (id ${c.id}) in ${(c.workspaceId ? ws.find((w) => w.id === c.workspaceId)?.name ?? '?' : 'no project')} · ${c.isMain ? 'main channel (read-only project files)' : c.taskId ? 'work (has a task card)' : 'discussion'}${c.archivedAt ? ' · archived' : ''} · members: ${c.members.filter((m) => !m.admin).map((m) => m.name).join(', ') || 'only you'}`;
  /** The channel a member tool acts on: this one in a channel, else the one named. */
  const channelFor = async (ref?: string) => {
    if (here) return findChannel(here);
    if (!ref?.trim()) throw new Error('Say which channel.');
    return findChannel(ref);
  };
  /** In a channel, workspace arguments are ignored: it is always the channel's own. */
  const workspaceFor = async (ref?: string) => {
    if (!here) return findWorkspace(ref);
    const conv = await findChannel(here);
    // A channel with no project (stage 48) has none of its own: the argument picks one.
    return findWorkspace(conv.workspaceId ?? ref);
  };

  // In a channel the TODO is always its own project's, so there is no project to name.
  const projectField = { workspace: z.string().optional().describe('Project id or name (default: the only one)') };
  const todoProject = (here ? {} : projectField) as typeof projectField;
  const todoWords = z.enum(['Open', 'Partial', 'Blocked', 'Done']);

  const channelRequest = {
    name: z.string().trim().min(1).max(80).describe('A short channel name (it becomes the channel and branch slug)'),
    title: z.string().trim().max(80).optional().describe('The task title: a few readable words, like a session name ("Launch page for Hello Minds"), not the slug'),
    members: z.array(z.string()).min(1).describe('One or more agent names or IDs'),
    brief: z.string().trim().min(1).max(4000).describe('What is being built and the decisions already made here'),
  };
  const openWork = (a: { name: string; title?: string; members: string[]; brief: string }) => run(async () => {
    if (!here || !opts.main || !opts.workSourceId) throw new Error('Open new work from a user request in a project planning channel.');
    const list = await agents();
    const members = [...new Set(a.members.map((name) => findAgent(list, name).id))];
    const conv = await call<ConversationWithMembers>('POST', `/api/conversations/${here}/start-work`, { ...a, members, proposed: true, sourceMessageId: opts.workSourceId });
    return `Opened #${conv.title} and added the request to its chat. The original channel already has a card linking to it; do not repeat the link in your reply.`;
  });

  const tools = [
    // ---- reads
    tool('list_workspaces', 'List the projects and their folders. The sidebar shows every one; each DM has its own.', {}, () => run(async () => {
      const { workspaces: list } = await workspaces();
      return lines(list.map((w) => `- ${w.name} (id ${w.id}): ${w.path ?? 'folder not set on this laptop'}${w.isGit ? ` · git, ${w.branch ?? 'detached'}` : ' · not a git repo'}`), 'No projects yet.');
    }), { alwaysLoad: true }),

    tool('list_agents', `List the user's agents with their ids, roles, models and the skills each one has now.${canStaff ? ' Then the experts the team lacks, from the templates.' : ''}`, {}, () => run(async () => {
      const [list, team] = await Promise.all([agents(), call<TeamSkills>('GET', '/api/team-skills')]);
      const roster = lines(list.map((a) => `${describeAgent(a)}${a.admin || a.engine === 'minds' ? '' : `\n  Skills: ${team.agents[a.id]?.join(', ') || 'none'}`}`), 'No agents.');
      const experts = canStaff ? team.templates.flatMap(describeTemplate) : [];
      return experts.length ? `${roster}\n\nExperts the team lacks:\n${experts.join('\n')}` : roster;
    }), { alwaysLoad: true }),

    tool('list_templates', 'List the built-in agent templates.', {}, () => run(async () => {
      const { templates } = await call<{ templates: AgentTemplate[] }>('GET', '/api/templates');
      return ['Templates:', ...templates.map((t) => `- ${t.avatar} ${t.name} (id ${t.id}, ${t.category}): ${t.description}`)].join('\n');
    }), { alwaysLoad: true }),

    tool('list_channels', 'List the channels, in every project or in one.', {
      workspace: z.string().optional().describe('Project id or name (default: all)'),
    }, (a) => run(async () => {
      const ws = (await workspaces()).workspaces;
      const only = a.workspace ? (await findWorkspace(a.workspace)).id : null;
      return lines((await channels()).filter((c) => !only || c.workspaceId === only).map((c) => describeChannel(c, ws)), 'No channels yet.');
    }), { alwaysLoad: true }),

    tool('list_tasks', "List a project's tasks on its board.", {
      workspace: z.string().optional().describe('Project id or name (default: the only one)'),
    }, (a) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const [tasks, list] = await Promise.all([call<Task[]>('GET', `/api/workspaces/${ws.id}/tasks`), agents()]);
      const team = (t: Task) => (t.channel?.memberIds ?? []).map((id) => list.find((x) => x.id === id)).filter((x) => x && !x.admin).map((x) => x!.name);
      return lines(tasks.map((t) => `- ${t.title} (id ${t.id}) · ${t.status} · ${t.priority} · ${team(t).join(', ') || 'no agents yet'}${t.assignee === 'user' ? ' · waiting on the user' : ''}`), `No tasks in ${ws.name}.`);
    }), { alwaysLoad: true }),

    // ---- additions (no approval)
    tool('add_workspace', 'Create a project after the user agrees. For new projects without a requested path, supply only the name to use the user’s default project location.', {
      path: z.string().optional().describe('Supply a path when the user wants a specific folder. A missing folder is created.'),
      name: z.string().optional().describe('Required when no path is supplied. Otherwise defaults to the folder name.'),
    }, (a) => run(async () => {
      const path = a.path?.trim();
      const ws = await call<WorkspaceInfo>('POST', '/api/workspaces', {
        name: a.name?.trim(), ...(path ? { path: expandPath(path) } : { newFolder: true }),
      });
      return `Created the project ${ws.name} (id ${ws.id}) at ${ws.path}.${ws.isGit ? '' : ' It is not a git repo, so agents work in the folder itself, not on a branch.'}`;
    }), { alwaysLoad: true }),

    tool('create_agent', 'Create an agent with its DM: from a template (templateId), or blank (name and the rest). Fields given override the template.', {
      templateId: z.string().optional().describe('A template id or name from list_templates'),
      name: z.string().optional(),
      avatar: z.string().optional().describe('An emoji'),
      description: z.string().optional().describe('One line on what it is for; you route work by it'),
      persona: z.string().optional().describe('How it behaves: its instructions'),
      model: z.string().optional().describe("e.g. 'sonnet', 'opus', 'haiku' (default: the template's, or Claude's default)"),
    }, (a) => run(async () => {
      const taken = (await agents()).map((x) => x.name);
      let body: Record<string, unknown>;
      if (a.templateId) {
        const { templates } = await call<{ templates: AgentTemplate[] }>('GET', '/api/templates');
        const t = templates.find((x) => x.id === a.templateId) ?? templates.find((x) => sameAgentName(x.name, a.templateId!));
        if (!t) throw new Error(`No template "${a.templateId}". Templates: ${templates.map((x) => x.id).join(', ')}.`);
        // A template whose engine this Mac lacks runs on Claude, with Claude's default model (as the form does).
        body = { ...templateAgent(t, await call<EnginesInfo>('GET', '/api/engines'), taken), avatar: t.avatar, portrait: null };
      } else {
        if (!a.name?.trim()) throw new Error('Give a name, or a templateId.');
        body = { name: a.name.trim() };
      }
      for (const k of ['name', 'avatar', 'description', 'persona', 'model'] as const) if (a[k] !== undefined && a[k] !== '') body[k] = a[k];
      const { agent } = await call<{ agent: Agent }>('POST', '/api/agents', body);
      return `Created ${agent.name} (id ${agent.id}) with its DM.`;
    }), { alwaysLoad: true }),

    tool('suggest_team', 'Show a selectable team card in this project planning channel. Match agents by the skills list_agents shows; an expert the team lacks can be on it too, and joins only when the user chooses them. Ask scope questions separately and wait for the user to choose the team. Never write out the proposed roster in chat.', {
      agents: z.array(z.object({
        agent: z.string().describe('Agent id or name, or new:<template id> for an expert the team lacks, as list_agents gives it'),
        reason: z.string().trim().min(1).max(180).describe('What this agent would do for this request'),
      })).min(1),
    }, (a) => run(async () => {
      if (!here || !opts.main || !opts.workSourceId) throw new Error('Suggest a team from a user request in a project planning channel.');
      const list = await agents();
      const picks = a.agents.map(({ agent, reason }) => ({ id: /^new\s*:/i.test(agent) ? agent.trim().toLowerCase().replace(/^new\s*:\s*/, 'new:') : findAgent(list, agent).id, reason }));
      await call('POST', `/api/conversations/${here}/team-proposal`, { agents: picks, sourceMessageId: opts.workSourceId });
      return 'Team card shown. Ask only about scope still needed to start. Do not repeat the roster in your reply.';
    }), { alwaysLoad: true }),
    tool('open_suggested_work', 'Only for splitting a request across several work channels: asks the user, then opens one of them. One piece of work is suggested with a TASK block in your reply instead.', channelRequest, openWork, { alwaysLoad: true }),

    tool('create_channel', 'Create a work channel and its task card in a project. You join it and coordinate its agents. Use #general for discussion.', {
      name: z.string().describe('Channel name, without #'),
      members: z.array(z.string()).describe('IDs or names of additional agents. Use an empty list to start with only the Manager.'),
      workspace: z.string().optional().describe('Project id or name (default: the only one)'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      const list = await agents();
      const ids = [...new Set(a.members.map((m) => findAgent(list, m).id))];
      const conv = await call<ConversationWithMembers>('POST', '/api/conversations', {
        title: a.name.trim().replace(/^#/, ''), memberIds: ids, workspaceId: ws.id,
      });
      return `Created #${conv.title} (id ${conv.id}) in ${ws.name} with ${conv.members.map((m) => m.name).join(', ')}${conv.taskId ? ', and its task card in In progress' : ''}.`;
    }), { alwaysLoad: true }),

    tool('create_task', `Add a task in To-do to the board for ${here ? "this channel's project" : "a project"}. It gets its own channel when it moves to In progress.`, {
      title: z.string(),
      description: z.string().optional(),
      ...(here ? {} : { workspace: z.string().optional().describe('Project id or name (default: the only one)') }),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      waitingOnYou: z.boolean().optional().describe('True when the user has to do something before it can go on'),
    }, (a: { title: string; description?: string; workspace?: string; priority?: 'low' | 'medium' | 'high' | 'urgent'; waitingOnYou?: boolean }) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const task = await call<Task>('POST', `/api/workspaces/${ws.id}/tasks`, {
        title: a.title, description: a.description ?? '', priority: a.priority, assignee: a.waitingOnYou ? 'user' : null,
      });
      return `Added the task "${task.title}" (id ${task.id}) to ${ws.name}, in ${task.status}.`;
    }), { alwaysLoad: true }),

    // ---- the project's TODO.md (stage 53): the app makes every change to the file
    tool('list_todo', "Read a project's TODO.md: its open items with their ids. Pass a section's heading to read that section with its notes.", {
      ...todoProject,
      all: z.boolean().optional().describe('Also list the finished items'),
      section: z.string().optional().describe('A heading in the file: returns its text instead of the list'),
    }, (a: { workspace?: string; all?: boolean; section?: string }) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const query = new URLSearchParams({ ...(a.all ? { all: '1' } : {}), ...(a.section ? { section: a.section } : {}) });
      return (await call<{ text: string }>('GET', `/api/workspaces/${ws.id}/todo?${query}`)).text;
    }), { alwaysLoad: true }),

    tool('add_to_todo', 'Add items to a project\'s TODO.md, for work to do later. Each one also gets a card on the board. Nothing starts.', {
      ...todoProject,
      items: z.array(z.object({
        title: z.string().trim().min(1).max(200).describe('A short name for the item, in plain words'),
        details: z.string().trim().max(6000).optional().describe('The screen or workflow, what should happen, and any limits. Keep every requirement the user gave.'),
        status: todoWords.optional(),
        solution: z.string().trim().max(2000).optional().describe('Only a solution the user approved'),
      })).min(1).max(40),
      section: z.string().optional().describe('The heading to add them under (default: where new feedback goes)'),
    }, (a: { workspace?: string; items: { title: string; details?: string; status?: string; solution?: string }[]; section?: string }) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const added: string[] = [];
      for (const item of a.items) {
        const task = await call<Task>('POST', `/api/workspaces/${ws.id}/todo/items`, { ...item, section: a.section });
        added.push(`"${task.title}" (${task.todoId})`);
      }
      return `Added to ${ws.name}'s TODO.md: ${added.join(', ')}.`;
    }), { alwaysLoad: true }),

    tool('update_todo', 'Change one item in TODO.md: its title, details, status or approved solution. Only what you pass changes.', {
      ...todoProject,
      id: z.string().describe('The item id from list_todo'),
      title: z.string().trim().min(1).max(200).optional(),
      details: z.string().max(6000).optional().describe('Replaces the details, so keep the requirements that still count'),
      status: todoWords.optional().describe('Done only after the work passed review or the user confirmed it'),
      solution: z.string().max(2000).optional().describe('A solution the user approved, for an item that has none. Leave it out otherwise: what is recorded stays.'),
      replacesSolution: z.boolean().optional().describe('True only when the user replaced or withdrew the recorded solution. The old one moves to the details.'),
    }, (a: { workspace?: string; id: string; title?: string; details?: string; status?: string; solution?: string; replacesSolution?: boolean }) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const { workspace: _ws, id, ...patch } = a;
      const task = await call<Task>('PUT', `/api/workspaces/${ws.id}/todo/items/${encodeURIComponent(id)}`, patch);
      return `Updated "${task.title}" in ${ws.name}'s TODO.md.`;
    }), { alwaysLoad: true }),

    tool('clean_up_todo', 'Clean up TODO.md in one call. The app makes the changes, keeps a backup, and keeps the original wording of merged items in the file.', {
      ...todoProject,
      merge: z.array(z.object({
        items: z.array(z.string()).min(2).describe('Ids of items that ask for the same thing. The first one stays.'),
        title: z.string().trim().min(1).max(200),
        details: z.string().trim().max(6000).optional().describe('Every distinct requirement of the merged items'),
      })).optional(),
      order: z.array(z.string()).optional().describe('Ids of unfinished items in the order to build them, related ones together. Items stay in their own section.'),
      convert: z.array(z.string()).optional().describe('Headings of sections whose checkboxes are work items: they become table rows'),
    }, (a: { workspace?: string; merge?: { items: string[]; title: string; details?: string }[]; order?: string[]; convert?: string[] }) => run(async () => {
      const ws = await workspaceFor(a.workspace);
      const { workspace: _ws, ...change } = a;
      const { before, after, run: items } = await call<{ before: number; after: number; run: string | null }>('POST', `/api/workspaces/${ws.id}/todo/clean-up`, change);
      return `Cleaned up ${ws.name}'s TODO.md: ${before} open items before, ${after} now. The file as it was is in the backups folder beside it.${items ? `\n${items}` : ''}`;
    }), { alwaysLoad: true }),

    tool('add_member', `Add an agent to ${here ? 'this channel' : 'a channel'}. The channel is told who joined.`, {
      ...(here ? {} : { channel: z.string().describe('Channel id or name') }),
      agent: z.string().describe('Agent id or name'),
    }, (a: { channel?: string; agent: string }) => run(async () => {
      const conv = await channelFor(a.channel);
      const x = findAgent(await agents(), a.agent);
      await call('POST', `/api/conversations/${conv.id}/members`, { agentId: x.id, byAdmin: true });
      return `Added ${x.name} to #${conv.title}.`;
    }), { alwaysLoad: true }),

    tool('open_lanes', `Run a TODO in up to ${MAX_LANES} lanes at once. ${here ? 'This channel' : 'The channel'} is lane 1; each other lane gets its own work channel (<name>-2nd, <name>-3rd) on a branch from this channel's branch, with this channel's agents and its items as the brief, and starts right away. Group first: items that touch the same files or depend on each other share a lane, in the TODO's order; an item that changes sign-in, dependencies or project-wide config runs alone. Once per channel.`, {
      ...(here ? {} : { channel: z.string().describe('The work channel to split (id or name)') }),
      items: z.array(z.string().trim().min(1).max(300)).min(1).max(40).describe("The TODO's items, in its order: a short title each"),
      lanes: z.array(z.object({
        items: z.array(z.number().int()).describe('Item numbers (1-based), in the order this lane runs them'),
        builders: z.array(z.string()).optional().describe("When the user pressed Start on the TODO: the agent who builds each item, in the items' order (one name when it is the same for all)"),
        reviewer: z.string().optional().describe('When the user pressed Start on the TODO: the agent who reviews this lane; builds nothing in it'),
      })).min(1)
        .describe('Lane 1 first (it stays in this channel), then lanes 2 and 3'),
      alone: z.array(z.number().int()).optional().describe('Item numbers that change sign-in, dependencies or project-wide config'),
      brief: z.string().trim().max(4000).optional().describe('What every lane needs to know: decisions made, how to check the work'),
    }, (a: { channel?: string; items: string[]; lanes: { items: number[]; builders?: string[]; reviewer?: string }[]; alone?: number[]; brief?: string }) => run(async () => {
      const conv = await channelFor(a.channel);
      const { lanes } = await call<{ lanes: ConversationWithMembers[] }>('POST', `/api/conversations/${conv.id}/lanes`, { items: a.items, lanes: a.lanes, alone: a.alone, brief: a.brief });
      if (!lanes.length) return `One lane: work through the items here in #${conv.title}, as usual.`;
      return `Opened ${lanes.map((l, i) => `lane ${i + 2} [#${l.title}](#/c/${l.id})`).join(' and ')}, with ${lanes.map((l) => l.members.filter((m) => !m.admin).map((m) => m.name).join(', ') || 'no agents yet').join(' and ')}; they start on their items now. #${conv.title} is lane 1: assign its items (${a.lanes[0].items.join(', ')}) here.`;
    }), { alwaysLoad: true }),

    tool('finish_lane', `Report ${here ? 'this lane' : 'a lane'}'s items: done (it passed review) or open (it still fails after the fix rounds), with what is still wrong. With partial: true, record items as they pass and keep working. Without it, the lane is finished: every item must be reported, now or earlier. When every lane has finished, the app merges the verified lanes and posts the report.`, {
      ...(here ? {} : { channel: z.string().describe('The lane channel (id or name)') }),
      items: z.array(z.object({
        n: z.number().int().describe('The item number, as in the TODO'),
        done: z.boolean().describe('True when it passed review'),
        issues: z.string().trim().max(2000).optional().describe('For an open item: what is still wrong'),
      })).min(1).describe('The items to report (without partial: every item not reported earlier)'),
      partial: z.boolean().optional().describe('True: record these items now and keep working; the lane stays open'),
    }, (a: { channel?: string; items: { n: number; done: boolean; issues?: string }[]; partial?: boolean }) => run(async () => {
      const conv = await channelFor(a.channel);
      return (await call<{ text: string }>('POST', `/api/conversations/${conv.id}/lane-finish`, { items: a.items, partial: a.partial })).text;
    }), { alwaysLoad: true }),

    tool('remove_member', `Remove an agent from ${here ? 'this channel' : 'a channel'}. You can't remove yourself.`, {
      ...(here ? {} : { channel: z.string().describe('Channel id or name') }),
      agent: z.string().describe('Agent id or name'),
    }, (a: { channel?: string; agent: string }) => run(async () => {
      const conv = await channelFor(a.channel);
      const x = findAgent(await agents(), a.agent);
      await call('DELETE', `/api/conversations/${conv.id}/members/${x.id}`, { byAdmin: true });
      return `Removed ${x.name} from #${conv.title}.`;
    }), { alwaysLoad: true }),

    tool('start_todo', "Build a project's open TODO.md items with the team, the same as the user's Start button. The user confirms it on a card first. It opens a work channel and runs by itself from there.", {
      ...projectField,
      costLimitUsd: z.number().positive().max(1000).optional().describe('What the whole run may cost at most (default: the suggested limit)'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      const bar = await call<TodoBarInfo>('GET', `/api/workspaces/${ws.id}/todo-run`);
      const { channelId } = await call<{ channelId: string }>('POST', `/api/workspaces/${ws.id}/todo-run/start`, { limitUsd: a.costLimitUsd ?? bar.suggestedLimitUsd, items: bar.open });
      return `Started on ${bar.open} open items in [#todo-run](#/c/${channelId}), with a limit of $${a.costLimitUsd ?? bar.suggestedLimitUsd}. You run it there. Tell the user in one line, with the link.`;
    }), { alwaysLoad: true }),

    tool('post_message', "Post a message in a channel for the user. It counts as the user's request there: you (or the @mentioned agents) take it from there.", {
      channel: z.string().describe('Channel id or name'),
      text: z.string(),
    }, (a) => run(async () => {
      const conv = await findChannel(a.channel);
      await call('POST', `/api/conversations/${conv.id}/messages`, { text: a.text, asAdmin: true });
      return `Posted in #${conv.title}.`;
    }), { alwaysLoad: true }),

    tool('show_preview', `Show the user the work in their browser: a card under your message, with a picture of the page and an Open preview button. The app starts whatever it needs and waits for the page to load, so this returns at once. Use it without being asked, once when there is a first version worth seeing and again when you wrap up; never for work with nothing to look at. Then say in one plain line that it's below ("Here's your page, have a look."), with no address and no talk of servers or ports.`, {
      ...(here ? {} : { channel: z.string().describe('The work channel whose work to show (id or name)') }),
      pages: z.array(z.object({
        name: z.string().trim().min(1).max(80).describe("What to call the page, in the user's language and plain words: \"Home page\", \"Sign-up form\""),
        page: z.string().trim().max(300).optional().describe('Which page: its file ("about.html") or its address in the app ("/pricing"). Leave out for the home page.'),
      })).min(1).max(PREVIEW_PAGES_MAX).describe('The pages this work changed, the most important first'),
      server: z.string().trim().max(80).optional().describe("Only when the project has several servers and the first isn't the one to show"),
    }, (a: { channel?: string; pages: { name: string; page?: string }[]; server?: string }) => run(async () => {
      const conv = await channelFor(a.channel);
      // In the Manager's DM the card belongs under its reply there.
      const showIn = here ? undefined : (await call<ConversationWithMembers[]>('GET', '/api/conversations')).find((c) => c.kind === 'direct' && c.members[0]?.admin)?.id;
      const shown = await call<{ waitingForUser?: boolean }>('POST', `/api/conversations/${conv.id}/preview`, { pages: a.pages, server: a.server, showIn });
      if (shown.waitingForUser) {
        return "The card will be under your reply, waiting for the user: the project's start command runs outside your sandbox, so the card shows it and nothing runs until they press Allow. That's expected, not a failure. Now write your reply: say in one plain line that the page is below and needs their OK to start (\"Here's your page. It needs your OK to start, below.\"), with no talk of commands, servers or ports.";
      }
      return 'The card will be under your reply. It says "Getting ready" until the page has loaded, and the user opens it there. Now write your reply.';
    }), { alwaysLoad: true }),

    // ---- edits and removals (ask first)
    tool('update_agent', "Edit an agent's name, avatar, description, persona, model or reply length.", {
      agent: z.string().describe('Agent id or name'),
      name: z.string().optional(), avatar: z.string().optional(), description: z.string().optional(), persona: z.string().optional(),
      model: z.string().optional().describe("e.g. 'sonnet'; '' for the default"),
      replyLength: z.enum(['concise', 'medium', 'long']).optional(),
    }, (a) => run(async () => {
      const agent = findAgent(await agents(), a.agent);
      const { agent: _ref, ...patch } = a;
      const body = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      if (!Object.keys(body).length) throw new Error('Nothing to change.');
      const next = await call<Agent>('PUT', `/api/agents/${agent.id}`, body);
      return `Updated ${next.name}: ${Object.keys(body).join(', ')}.`;
    }), { alwaysLoad: true }),

    tool('remove_agent', 'Remove an agent and its DM history (its memory files stay on disk). You cannot be removed while you are the Manager.', {
      agent: z.string().describe('Agent id or name'),
    }, (a) => run(async () => {
      const agent = findAgent(await agents(), a.agent);
      await call('DELETE', `/api/agents/${agent.id}`);
      return `Removed ${agent.name}.`;
    }), { alwaysLoad: true }),

    tool('update_channel', "Change a channel: its name, mode, members or limits.", {
      channel: z.string().describe('Channel id or name'),
      name: z.string().optional().describe('A new name, without # (a work channel\'s card and branch keep their names)'),
      mode: z.enum(['work', 'discuss', 'plan']).optional().describe("A work channel's mode: 'work', which the user knows as Build (you assign the work), 'discuss' (each agent gives its view) or 'plan' (you plan first, the user approves)"),
      addMembers: z.array(z.string()).optional().describe('Agent ids or names to add'),
      removeMembers: z.array(z.string()).optional().describe('Agent ids or names to remove'),
      maxAgentTurns: z.number().int().optional().describe('Agent replies per message before it stops (0–100)'),
      maxCostUsd: z.number().nullable().optional().describe('Cost cap in USD, or null for none'),
    }, (a) => run(async () => {
      const conv = await findChannel(a.channel);
      const list = await agents();
      const done: string[] = [];
      for (const m of a.addMembers ?? []) { const x = findAgent(list, m); await call('POST', `/api/conversations/${conv.id}/members`, { agentId: x.id, byAdmin: true }); done.push(`added ${x.name}`); }
      const patch = Object.fromEntries(Object.entries({ title: a.name?.trim() || undefined, mode: a.mode, maxAgentTurns: a.maxAgentTurns, maxCostUsd: a.maxCostUsd }).filter(([, v]) => v !== undefined));
      if (Object.keys(patch).length) { await call('PUT', `/api/conversations/${conv.id}`, patch); done.push(`set ${Object.keys(patch).map((k) => (k === 'title' ? 'name' : k)).join(', ')}`); }
      for (const m of a.removeMembers ?? []) {
        const x = findAgent(list, m);
        await call('DELETE', `/api/conversations/${conv.id}/members/${x.id}`, { byAdmin: true });
        done.push(`removed ${x.name}`);
      }
      if (!done.length) throw new Error('Nothing to change.');
      return `#${conv.title}: ${done.join('; ')}.`;
    }), { alwaysLoad: true }),

    tool('remove_channel', 'Delete a channel and its history. The agents are kept.', {
      channel: z.string().describe('Channel id or name'),
    }, (a) => run(async () => {
      const conv = await findChannel(a.channel);
      await call('DELETE', `/api/conversations/${conv.id}`);
      return `Deleted #${conv.title}.`;
    }), { alwaysLoad: true }),

    tool('remove_workspace', 'Remove a project with its channels, tasks and worktrees. The folder and its branches stay on disk.', {
      workspace: z.string().describe('Project id or name'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      await call('DELETE', `/api/workspaces/${ws.id}`);
      return `Removed the project ${ws.name}. The folder ${ws.path ?? ''} is still on disk.`;
    }), { alwaysLoad: true }),

    tool('change_settings', "Change the app's settings: the user's display name, or bring the tips back.", {
      displayName: z.string().optional(),
      showTipsAgain: z.boolean().optional(),
    }, (a) => run(async () => {
      const done: string[] = [];
      if (a.displayName?.trim()) { await call('PUT', '/api/profile', { displayName: a.displayName.trim() }); done.push(`display name is ${a.displayName.trim()}`); }
      if (a.showTipsAgain) { await call('PUT', '/api/settings', { tipsSeen: [] }); done.push('tips will show again'); }
      if (!done.length) throw new Error('Nothing to change.');
      return `Done: ${done.join('; ')}.`;
    }), { alwaysLoad: true }),
  ];

  // In a channel the admin gets only the channel tools (APP_TOOLS says which). A planning channel has no work to preview.
  const channelTools = new Set(APP_TOOLS.filter((t) => (t.channel && !(opts.main && t.name === 'show_preview')) || (opts.main && !!opts.workSourceId && t.main)).map((t) => t.name));
  const given = here ? tools.filter((t) => channelTools.has(t.name)) : tools.filter((t) => !APP_TOOLS.some((info) => info.main && info.name === t.name));
  return { server: createSdkMcpServer({ name: APP_SERVER, version: '1.0.0', tools: given }), definitions: given };
}

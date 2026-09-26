import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  APP_SERVER, ASSISTANT_ID, PM_ID, nextFreeName, sameAgentName,
  type Agent, type AgentTemplate, type ConversationWithMembers, type EnginesInfo, type Task, type TeamPack, type WorkspaceInfo,
} from 'shared';

/** Calls one of the app's own HTTP routes in-process (Hono's `app.request`), so every change the Assistant makes runs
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

/** The Assistant's app tools. Reads and additions run straight away; edits and removals are ask-first (permissions.ts
 *  sends them to the approval card before the handler ever runs). */
export function createAppTools(opts: { fetch: AppFetch }): AppTools {
  const call = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const res = await opts.fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) throw new RouteError((data as { error?: string } | null)?.error ?? `${method} ${url} failed (${res.status})`);
    return data as T;
  };
  const run = (fn: () => Promise<string>) => fn().then(text, (e: unknown) => fail(errText(e)));

  // ---- lookups: every tool takes an id or a name
  const workspaces = () => call<{ workspaces: WorkspaceInfo[]; selectedId: string | null }>('GET', '/api/workspaces');
  const agents = () => call<Agent[]>('GET', '/api/agents');
  const channels = async () => (await call<ConversationWithMembers[]>('GET', '/api/conversations')).filter((c) => c.kind === 'group');
  /** The workspace named (id or name), or the selected one when none is named. */
  const findWorkspace = async (ref?: string): Promise<WorkspaceInfo> => {
    const { workspaces: list, selectedId } = await workspaces();
    if (!ref?.trim()) {
      const ws = list.find((w) => w.id === selectedId) ?? (list.length === 1 ? list[0] : null);
      if (!ws) throw new Error(list.length ? 'Say which workspace.' : 'There is no workspace yet: add one with add_workspace.');
      return ws;
    }
    const r = ref.trim();
    const ws = list.find((w) => w.id === r) ?? list.find((w) => w.name.toLowerCase() === r.toLowerCase())
      ?? list.find((w) => w.path && expandPath(r) === w.path);
    if (!ws) throw new Error(`No workspace "${r}". Workspaces: ${list.map((w) => w.name).join(', ') || 'none'}.`);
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
      const { workspaces: ws, selectedId } = await workspaces();
      const here = hits.find((c) => c.workspaceId === selectedId);
      if (here) return here;
      throw new Error(`More than one channel is called #${r} (in ${hits.map((c) => ws.find((w) => w.id === c.workspaceId)?.name ?? '?').join(', ')}): use its id.`);
    }
    if (!hits.length) throw new Error(`No channel "#${r}". Channels: ${list.map((c) => `#${c.title}`).join(', ') || 'none'}.`);
    return hits[0];
  };

  const describeAgent = (a: Agent) => `- ${a.name} (id ${a.id})${a.id === PM_ID ? ' [PM]' : a.id === ASSISTANT_ID ? ' [you]' : ''}: ${a.description || '(no description)'} · ${a.engine}${a.model ? ` ${a.model}` : ''}`;
  const describeChannel = (c: ConversationWithMembers, ws: WorkspaceInfo[]) =>
    `- #${c.title} (id ${c.id}) in ${ws.find((w) => w.id === c.workspaceId)?.name ?? '?'} · ${c.mode === 'discuss' ? 'Discuss' : 'Work'} · members: ${c.members.map((m) => m.name).join(', ')}`
    + `${c.orchestratorId ? ` · orchestrator: ${c.members.find((m) => m.id === c.orchestratorId)?.name ?? '?'}` : ''}`;
  const mode = z.enum(['work', 'discuss']).optional().describe("'work' (the PM assigns the work; default) or 'discuss' (each agent gives its view)");

  const tools = [
    // ---- reads
    tool('list_workspaces', 'List the workspaces (project folders). The selected one is where DMs run and whose channels the sidebar shows.', {}, () => run(async () => {
      const { workspaces: list, selectedId } = await workspaces();
      return lines(list.map((w) => `- ${w.name} (id ${w.id})${w.id === selectedId ? ' [selected]' : ''}: ${w.path ?? 'folder not set on this laptop'}${w.isGit ? ` · git, ${w.branch ?? 'detached'}` : ' · not a git repo'}`), 'No workspaces yet.');
    }), { alwaysLoad: true }),

    tool('list_agents', "List the user's agents with their ids, roles and models.", {}, () => run(async () => lines((await agents()).map(describeAgent), 'No agents.')), { alwaysLoad: true }),

    tool('list_templates', 'List the built-in agent templates and the teams (a few templates plus a channel with the PM).', {}, () => run(async () => {
      const { templates, packs } = await call<{ templates: AgentTemplate[]; packs: TeamPack[] }>('GET', '/api/templates');
      return [
        'Templates:', ...templates.map((t) => `- ${t.avatar} ${t.name} (id ${t.id}, ${t.category}): ${t.description}`),
        '', 'Teams:', ...packs.map((p) => `- ${p.avatar} ${p.name} (id ${p.id}): ${p.description}. Members: ${p.templateIds.map((id) => templates.find((t) => t.id === id)?.name ?? id).join(', ')}. Channel: #${p.channel}`),
      ].join('\n');
    }), { alwaysLoad: true }),

    tool('list_channels', 'List the channels, in every workspace or in one.', {
      workspace: z.string().optional().describe('Workspace id or name (default: all)'),
    }, (a) => run(async () => {
      const ws = (await workspaces()).workspaces;
      const only = a.workspace ? (await findWorkspace(a.workspace)).id : null;
      return lines((await channels()).filter((c) => !only || c.workspaceId === only).map((c) => describeChannel(c, ws)), 'No channels yet.');
    }), { alwaysLoad: true }),

    tool('list_tasks', "List a workspace's tasks on its board.", {
      workspace: z.string().optional().describe('Workspace id or name (default: the selected one)'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      const [tasks, list] = await Promise.all([call<Task[]>('GET', `/api/workspaces/${ws.id}/tasks`), agents()]);
      const who = (id: string | null) => (id === 'user' ? 'the user' : id ? list.find((x) => x.id === id)?.name ?? '?' : 'nobody');
      return lines(tasks.map((t) => `- ${t.title} (id ${t.id}) · ${t.status} · ${t.priority} · ${who(t.assignee)}`), `No tasks in ${ws.name}.`);
    }), { alwaysLoad: true }),

    // ---- additions (no approval)
    tool('add_workspace', 'Add a project folder as a workspace (it is created if missing) and select it.', {
      path: z.string().describe('The folder, e.g. ~/Projects/shop'),
      name: z.string().optional().describe('Default: the folder name'),
    }, (a) => run(async () => {
      const ws = await call<WorkspaceInfo>('POST', '/api/workspaces', { path: expandPath(a.path), ...(a.name?.trim() ? { name: a.name.trim() } : {}) });
      await call('PUT', '/api/settings', { selectedWorkspaceId: ws.id });
      return `Added the workspace ${ws.name} (id ${ws.id}) at ${ws.path} and selected it.${ws.isGit ? '' : ' It is not a git repo, so agents work in the folder itself, not on a branch.'}`;
    }), { alwaysLoad: true }),

    tool('create_agent', 'Create an agent with its DM: from a template (templateId), or blank (name and the rest). Fields given override the template.', {
      templateId: z.string().optional().describe('A template id or name from list_templates'),
      name: z.string().optional(),
      avatar: z.string().optional().describe('An emoji'),
      description: z.string().optional().describe('One line on what it is for; the PM routes work by it'),
      persona: z.string().optional().describe('How it behaves: its instructions'),
      model: z.string().optional().describe("e.g. 'sonnet', 'opus', 'haiku' (default: the template's, or Claude's default)"),
    }, (a) => run(async () => {
      const taken = (await agents()).map((x) => x.name);
      let body: Record<string, unknown>;
      if (a.templateId) {
        const { templates } = await call<{ templates: AgentTemplate[] }>('GET', '/api/templates');
        const t = templates.find((x) => x.id === a.templateId) ?? templates.find((x) => sameAgentName(x.name, a.templateId!));
        if (!t) throw new Error(`No template "${a.templateId}". Templates: ${templates.map((x) => x.id).join(', ')}.`);
        // Without Codex on this Mac a Codex template runs on Claude, with Claude's default model (as the form does).
        const codex = (await call<EnginesInfo>('GET', '/api/engines')).codex.available;
        const onClaude = t.engine === 'codex' && !codex;
        body = {
          name: nextFreeName(t.name, taken), avatar: t.avatar, description: t.description, persona: t.persona, language: t.language,
          replyLength: t.replyLength, tone: t.tone, engine: onClaude ? 'claude' : t.engine, model: onClaude ? null : t.model,
          sandbox: t.sandbox, networkAccess: t.networkAccess, askPatterns: t.askPatterns, disallowedTools: t.disallowedTools, maxBudgetUsd: t.maxBudgetUsd,
        };
      } else {
        if (!a.name?.trim()) throw new Error('Give a name, or a templateId.');
        body = { name: a.name.trim() };
      }
      for (const k of ['name', 'avatar', 'description', 'persona', 'model'] as const) if (a[k] !== undefined && a[k] !== '') body[k] = a[k];
      const { agent } = await call<{ agent: Agent }>('POST', '/api/agents', body);
      return `Created ${agent.name} (id ${agent.id}) with its DM.`;
    }), { alwaysLoad: true }),

    tool('use_team', 'Set up a team: creates the team\'s agents that are missing (ones with the same name are reused) and a channel with them and the PM as orchestrator.', {
      teamId: z.string().describe('A team id or name from list_templates'),
      workspace: z.string().optional().describe('Workspace id or name (default: the selected one)'),
      channelName: z.string().optional().describe("Default: the team's suggested channel name"),
      mode,
    }, (a) => run(async () => {
      const { packs } = await call<{ packs: TeamPack[] }>('GET', '/api/templates');
      const pack = packs.find((p) => p.id === a.teamId) ?? packs.find((p) => p.name.toLowerCase() === a.teamId.trim().toLowerCase());
      if (!pack) throw new Error(`No team "${a.teamId}". Teams: ${packs.map((p) => p.id).join(', ')}.`);
      const ws = await findWorkspace(a.workspace);
      const r = await call<{ conversation: ConversationWithMembers; created: Agent[]; reused: Agent[] }>('POST', `/api/packs/${pack.id}`,
        { title: a.channelName?.trim() || pack.channel, workspaceId: ws.id, ...(a.mode ? { mode: a.mode } : {}) });
      return [`Created #${r.conversation.title} (id ${r.conversation.id}) in ${ws.name} with ${r.conversation.members.map((m) => m.name).join(', ')}.`,
        r.created.length ? `New agents: ${r.created.map((x) => x.name).join(', ')}.` : 'No new agents were needed.',
        r.reused.length ? `Reused: ${r.reused.map((x) => x.name).join(', ')}.` : ''].filter(Boolean).join(' ');
    }), { alwaysLoad: true }),

    tool('create_channel', 'Create a channel in a workspace with some agents. The PM joins and orchestrates unless orchestrator is "none".', {
      name: z.string().describe('Channel name, without #'),
      members: z.array(z.string()).describe('Agent ids or names (at least one besides the PM)'),
      workspace: z.string().optional().describe('Workspace id or name (default: the selected one)'),
      orchestrator: z.string().optional().describe('Agent id or name that routes messages (default: the PM), or "none"'),
      mode,
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      const list = await agents();
      const none = a.orchestrator?.trim().toLowerCase() === 'none';
      const orch = none ? null : a.orchestrator?.trim() ? findAgent(list, a.orchestrator) : list.find((x) => x.id === PM_ID) ?? null;
      const ids = [...new Set([...(orch ? [orch.id] : []), ...a.members.map((m) => findAgent(list, m).id)])];
      const conv = await call<ConversationWithMembers>('POST', '/api/conversations', {
        title: a.name.trim().replace(/^#/, ''), memberIds: ids, orchestratorId: orch?.id ?? null, workspaceId: ws.id, ...(a.mode ? { mode: a.mode } : {}),
      });
      return `Created #${conv.title} (id ${conv.id}) in ${ws.name} with ${conv.members.map((m) => m.name).join(', ')}${orch ? `; ${orch.name} orchestrates` : ''}.`;
    }), { alwaysLoad: true }),

    tool('create_task', "Add a task to a workspace's board.", {
      title: z.string(),
      description: z.string().optional(),
      workspace: z.string().optional().describe('Workspace id or name (default: the selected one)'),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      assignee: z.string().optional().describe('An agent id or name, or "user"'),
      status: z.enum(['backlog', 'in_progress', 'review', 'done']).optional().describe('Default: backlog'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      const assignee = !a.assignee ? null : a.assignee.trim().toLowerCase() === 'user' ? 'user' : findAgent(await agents(), a.assignee).id;
      const task = await call<Task>('POST', `/api/workspaces/${ws.id}/tasks`, {
        title: a.title, description: a.description ?? '', priority: a.priority, assignee, status: a.status,
      });
      return `Added the task "${task.title}" (id ${task.id}) to ${ws.name}, in ${task.status}.`;
    }), { alwaysLoad: true }),

    tool('post_message', "Post a message in a channel as you. It counts as the user's request: the PM (or the @mentioned agents) take it from there.", {
      channel: z.string().describe('Channel id or name'),
      text: z.string(),
    }, (a) => run(async () => {
      const conv = await findChannel(a.channel);
      await call('POST', `/api/conversations/${conv.id}/messages`, { text: a.text, asAssistant: true });
      return `Posted in #${conv.title}.`;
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

    tool('remove_agent', 'Remove an agent and its DM history (its memory files stay on disk). The PM and you cannot be removed.', {
      agent: z.string().describe('Agent id or name'),
    }, (a) => run(async () => {
      const agent = findAgent(await agents(), a.agent);
      await call('DELETE', `/api/agents/${agent.id}`);
      return `Removed ${agent.name}.`;
    }), { alwaysLoad: true }),

    tool('update_channel', "Change a channel: its mode, orchestrator, members or limits.", {
      channel: z.string().describe('Channel id or name'),
      mode,
      orchestrator: z.string().optional().describe('A member id or name, or "none"'),
      addMembers: z.array(z.string()).optional().describe('Agent ids or names to add'),
      removeMembers: z.array(z.string()).optional().describe('Agent ids or names to remove'),
      maxAgentTurns: z.number().int().optional().describe('Agent replies per message before it stops (0–100)'),
      maxCostUsd: z.number().nullable().optional().describe('Cost cap in USD, or null for none'),
    }, (a) => run(async () => {
      const conv = await findChannel(a.channel);
      const list = await agents();
      const done: string[] = [];
      for (const m of a.addMembers ?? []) { const x = findAgent(list, m); await call('POST', `/api/conversations/${conv.id}/members`, { agentId: x.id }); done.push(`added ${x.name}`); }
      const orchestratorId = a.orchestrator === undefined ? undefined : a.orchestrator.trim().toLowerCase() === 'none' ? null : findAgent(list, a.orchestrator).id;
      const patch = Object.fromEntries(Object.entries({ mode: a.mode, orchestratorId, maxAgentTurns: a.maxAgentTurns, maxCostUsd: a.maxCostUsd }).filter(([, v]) => v !== undefined));
      if (Object.keys(patch).length) { await call('PUT', `/api/conversations/${conv.id}`, patch); done.push(`set ${Object.keys(patch).join(', ')}`); }
      for (const m of a.removeMembers ?? []) {
        const x = findAgent(list, m);
        const cur = (await findChannel(conv.id));
        // Removing the orchestrator: the PM takes over when it stays, else orchestration goes off.
        const heir = cur.orchestratorId === x.id ? (cur.members.find((y) => y.id === PM_ID && y.id !== x.id)?.id ?? null) : undefined;
        await call('DELETE', `/api/conversations/${conv.id}/members/${x.id}`, heir === undefined ? undefined : { orchestratorId: heir });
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

    tool('remove_workspace', 'Remove a workspace with its channels, tasks and worktrees. The folder itself and its branches are not touched.', {
      workspace: z.string().describe('Workspace id or name'),
    }, (a) => run(async () => {
      const ws = await findWorkspace(a.workspace);
      await call('DELETE', `/api/workspaces/${ws.id}`);
      return `Removed the workspace ${ws.name}. The folder ${ws.path ?? ''} is still on disk.`;
    }), { alwaysLoad: true }),

    tool('change_settings', "Change the app's settings: the user's display name, the selected workspace, or bring the tips back.", {
      displayName: z.string().optional(),
      selectedWorkspace: z.string().optional().describe('Workspace id or name'),
      showTipsAgain: z.boolean().optional(),
    }, (a) => run(async () => {
      const done: string[] = [];
      if (a.displayName?.trim()) { await call('PUT', '/api/profile', { displayName: a.displayName.trim() }); done.push(`display name is ${a.displayName.trim()}`); }
      if (a.selectedWorkspace) { const ws = await findWorkspace(a.selectedWorkspace); await call('PUT', '/api/settings', { selectedWorkspaceId: ws.id }); done.push(`selected ${ws.name}`); }
      if (a.showTipsAgain) { await call('PUT', '/api/settings', { tipsSeen: [] }); done.push('tips will show again'); }
      if (!done.length) throw new Error('Nothing to change.');
      return `Done: ${done.join('; ')}.`;
    }), { alwaysLoad: true }),
  ];

  return { server: createSdkMcpServer({ name: APP_SERVER, version: '1.0.0', tools }), definitions: tools };
}

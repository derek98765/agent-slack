/** The Assistant's app tools (server/src/appTool.ts): an in-process MCP server named `app`, so each tool reaches the
 *  agent as mcp__app__<name>. `ask` tools go through the usual approval card first. The list is shared so the
 *  Assistant's profile can say what it can do, and the approval card can say it in words. */
export const APP_SERVER = 'app';

export interface AppToolInfo { name: string; label: string; ask: boolean }

export const APP_TOOLS: readonly AppToolInfo[] = [
  { name: 'list_workspaces', label: 'See your workspaces', ask: false },
  { name: 'list_agents', label: 'See your agents', ask: false },
  { name: 'list_templates', label: 'See the templates and teams', ask: false },
  { name: 'list_channels', label: 'See your channels', ask: false },
  { name: 'list_tasks', label: "See a workspace's tasks", ask: false },
  { name: 'add_workspace', label: 'Add a workspace from a folder', ask: false },
  { name: 'create_agent', label: 'Create an agent, blank or from a template', ask: false },
  { name: 'use_team', label: 'Set up a team with its channel', ask: false },
  { name: 'create_channel', label: 'Create a channel', ask: false },
  { name: 'create_task', label: 'Create a task', ask: false },
  { name: 'post_message', label: 'Post a message in a channel', ask: false },
  { name: 'update_agent', label: 'Edit an agent', ask: true },
  { name: 'remove_agent', label: 'Remove an agent', ask: true },
  { name: 'update_channel', label: 'Edit a channel', ask: true },
  { name: 'remove_channel', label: 'Remove a channel', ask: true },
  { name: 'remove_workspace', label: 'Remove a workspace', ask: true },
  { name: 'change_settings', label: 'Change settings', ask: true },
];

/** The name the SDK uses for an app tool. */
export const appToolName = (name: string) => `mcp__${APP_SERVER}__${name}`;

/** The app tool behind an SDK tool name (`mcp__app__remove_agent`), or null for any other tool. */
export function appToolOf(toolName: string): AppToolInfo | null {
  const prefix = `mcp__${APP_SERVER}__`;
  return toolName.startsWith(prefix) ? APP_TOOLS.find((t) => t.name === toolName.slice(prefix.length)) ?? null : null;
}

/** App tools that always ask first, by SDK tool name. */
export const APP_ASK_TOOLS: ReadonlySet<string> = new Set(APP_TOOLS.filter((t) => t.ask).map((t) => appToolName(t.name)));

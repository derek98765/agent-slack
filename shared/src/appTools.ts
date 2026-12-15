/** The admin's app tools (server/src/appTool.ts): an in-process MCP server named `app`, so each tool reaches the
 *  agent as mcp__app__<name>. `ask` tools go through the usual approval card first. `channel` tools are the only ones
 *  the admin gets in a channel (members and tasks there); the rest are for its DM. The list is shared so the admin's
 *  profile can say what it can do, and the approval card can say it in words. */
export const APP_SERVER = 'app';

export interface AppToolInfo { name: string; label: string; ask: boolean; channel?: boolean; main?: boolean }

export const APP_TOOLS: readonly AppToolInfo[] = [
  { name: 'list_workspaces', label: 'See your workspaces', ask: false },
  { name: 'list_agents', label: 'See your agents', ask: false, channel: true },
  { name: 'list_templates', label: 'See the templates', ask: false },
  { name: 'list_channels', label: 'See your channels', ask: false },
  { name: 'list_tasks', label: "See a workspace's tasks", ask: false, channel: true },
  { name: 'add_workspace', label: 'Create a workspace from a folder', ask: false },
  { name: 'create_agent', label: 'Create an agent, blank or from a template', ask: false },
  { name: 'create_channel', label: 'Create a channel', ask: false },
  { name: 'suggest_team', label: 'Show a suggested team card', ask: false, main: true },
  { name: 'open_suggested_work', label: 'Open a suggested work channel', ask: true, main: true },
  { name: 'create_task', label: 'Create a task', ask: false, channel: true },
  { name: 'list_todo', label: "Read a project's TODO.md", ask: false, channel: true },
  { name: 'add_to_todo', label: 'Add items to TODO.md', ask: false, channel: true },
  { name: 'update_todo', label: 'Change an item in TODO.md', ask: false, channel: true },
  { name: 'clean_up_todo', label: 'Clean up TODO.md', ask: false, channel: true },
  { name: 'add_member', label: 'Add an agent to a channel', ask: false, channel: true },
  { name: 'open_lanes', label: 'Split a TODO into lanes, each in its own work channel', ask: false, channel: true },
  { name: 'finish_lane', label: "Report a lane's items as done or open", ask: false, channel: true },
  { name: 'show_preview', label: 'Show you the work in your browser', ask: false, channel: true },
  { name: 'start_todo', label: "Build a project's open TODO items with the team", ask: true },
  { name: 'post_message', label: 'Post a message in a channel', ask: false },
  { name: 'update_agent', label: 'Edit an agent', ask: true },
  { name: 'remove_agent', label: 'Remove an agent', ask: true },
  { name: 'remove_member', label: 'Remove an agent from a channel', ask: true, channel: true },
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

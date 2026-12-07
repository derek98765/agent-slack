-- Stage 48: a channel may have no project (workspace_id NULL): a chat with no folder, branch, worktree or task card.
-- The "Personal Workspace" project's # discussions (no branch, no task card) move there; its work channels keep it.
-- Its #general is one of them, so it stops being the project's main channel, and the server gives the project a new
-- empty #general on start (ensureMainChannels). Everything else is kept: messages, members, stars and the old
-- sessions (agents catch up from the history, since a no-project channel runs in its own folder). Running it again
-- changes nothing: a moved row no longer matches, and the new #general (id main-<project>, see ensureMainChannel) stays.
UPDATE conversations c SET workspace_id = NULL, is_main = FALSE
WHERE c.kind = 'group'
  AND c.workspace_id IN (SELECT w.id FROM workspaces w WHERE w.name = 'Personal Workspace')
  AND c.branch IS NULL
  AND (NOT c.is_main OR c.id = 'general-' || c.workspace_id)
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.conversation_id = c.id);

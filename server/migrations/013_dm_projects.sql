-- Stage 47: a DM owns its project instead of following the selected one. Each DM keeps the project it ran in so far:
-- the selected project, or the first one when none is selected (what WorkspaceService.selected() picked). With no
-- projects at all it stays NULL: No project, a scratch folder. Folder overrides (conversation_paths) become projects
-- on each laptop at start (dmProject.ts), since they need that laptop's folders; the table is kept.
UPDATE conversations SET workspace_id = COALESCE(
  (SELECT w.id FROM workspaces w JOIN settings s ON s.key = 'selected_workspace_id' AND s.value = w.id),
  (SELECT w.id FROM workspaces w ORDER BY w.created_at, w.id LIMIT 1))
WHERE kind = 'direct' AND workspace_id IS NULL;

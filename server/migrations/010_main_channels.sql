ALTER TABLE conversations ADD COLUMN is_main BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE conversations ADD CONSTRAINT main_channel_keeps_project
  CHECK (NOT is_main OR (kind = 'group' AND workspace_id IS NOT NULL AND title = 'general'
    AND branch IS NULL AND archived_at IS NULL AND NOT starred));
CREATE UNIQUE INDEX conversations_one_main_per_workspace ON conversations(workspace_id) WHERE is_main;

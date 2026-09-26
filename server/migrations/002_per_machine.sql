-- Stage 27: the same data on two laptops. Folders, worktrees, Claude sessions and pending approvals belong to one
-- laptop (data/machine.json). Rows that existed before get machine_id '' and are claimed by the laptop that runs this
-- migration (claimLocalRows in db.ts), since that laptop's data is where they came from.

CREATE TABLE workspace_paths (
  workspace_id TEXT NOT NULL, machine_id TEXT NOT NULL, path TEXT NOT NULL,
  PRIMARY KEY (workspace_id, machine_id)
);
INSERT INTO workspace_paths (workspace_id, machine_id, path) SELECT id, '', path FROM workspaces;
ALTER TABLE workspaces DROP COLUMN path;

-- A DM's "work directly in this folder" override.
CREATE TABLE conversation_paths (
  conversation_id TEXT NOT NULL, machine_id TEXT NOT NULL, path TEXT NOT NULL,
  PRIMARY KEY (conversation_id, machine_id)
);
INSERT INTO conversation_paths (conversation_id, machine_id, path) SELECT id, '', cwd_override FROM conversations WHERE cwd_override IS NOT NULL;
ALTER TABLE conversations DROP COLUMN cwd_override;

ALTER TABLE worktrees ADD COLUMN machine_id TEXT NOT NULL DEFAULT '';
ALTER TABLE worktrees DROP CONSTRAINT worktrees_pkey;
ALTER TABLE worktrees ADD PRIMARY KEY (workspace_id, machine_id, branch);

-- A Claude session id only means something on the laptop that has the session file.
ALTER TABLE agent_sessions ADD COLUMN machine_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_sessions DROP CONSTRAINT agent_sessions_pkey;
ALTER TABLE agent_sessions ADD PRIMARY KEY (conversation_id, agent_id, workspace_id, machine_id);

-- A pending approval is held by the process that asked, so only that laptop can answer or clean it up.
ALTER TABLE approvals ADD COLUMN machine_id TEXT NOT NULL DEFAULT '';
CREATE INDEX approvals_machine ON approvals(machine_id, status);

-- The laptop a message was written on: only that laptop recovers a turn it cut off.
ALTER TABLE messages ADD COLUMN origin_machine TEXT NOT NULL DEFAULT '';

-- On Supabase the public API key must not read anything: RLS on, no policies. The server connects as the owner,
-- which RLS doesn't restrict. (Locally this changes nothing.)
DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

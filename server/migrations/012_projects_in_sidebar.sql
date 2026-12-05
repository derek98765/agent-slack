-- Stage 47: every project is a group in the sidebar, in the owner's own order. Existing projects keep their creation order.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS position DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE workspaces w SET position = o.n FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM workspaces) o WHERE o.id = w.id;

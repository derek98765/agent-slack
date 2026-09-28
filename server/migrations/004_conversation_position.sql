-- Stage 37: drag-to-reorder the sidebar. Each channel and DM gets a place in its sidebar section, the same fractional
-- ordering the task board uses. Existing rows keep today's creation order.
ALTER TABLE conversations ADD COLUMN position DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE conversations c SET position = o.n FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM conversations) o WHERE o.id = c.id;

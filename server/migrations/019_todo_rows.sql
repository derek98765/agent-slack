-- Stage 53: a card can stand for a row in its project's TODO.md. `todo_id` is the row's fixed id (null: a card with no
-- row, as every card was before), `todo_order` the row's place in the file when the app last read it.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS todo_id TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS todo_order INTEGER;
CREATE INDEX IF NOT EXISTS tasks_todo ON tasks (workspace_id, todo_id);

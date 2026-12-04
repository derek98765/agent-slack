-- When a task was last moved to Done, for "Tasks finished" on Home; empty while it isn't in Done. updated_at can't say
-- it: edits and archiving change that too. Tasks already in Done take the time of the last "... moved this to Done." note
-- in their channel. Without one the date isn't known, so they count in All time only.
ALTER TABLE tasks ADD COLUMN finished_at TEXT;
UPDATE tasks t SET finished_at = (
  SELECT MAX(m.created_at) FROM messages m
  WHERE m.conversation_id = t.conversation_id AND m.sender = 'system' AND m.text LIKE '% moved this to Done.'
) WHERE t.status = 'done';

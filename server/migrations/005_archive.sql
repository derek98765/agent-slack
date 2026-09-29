-- Stage 39: a work channel and its task card are one object. Archiving hides both (the channel goes read-only, out
-- of the sidebar; the card leaves the board) and unarchiving brings both back, the card to the column it was in.
ALTER TABLE conversations ADD COLUMN archived_at TEXT;
ALTER TABLE tasks ADD COLUMN archived_at TEXT;

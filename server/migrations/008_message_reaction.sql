-- The user's 👍 ('like') or 💩 ('dislike') on a message, or neither. Saved for later features; nothing reads it yet.
ALTER TABLE messages ADD COLUMN reaction TEXT CHECK (reaction IN ('like', 'dislike'));

-- Stage 52: a work channel started from a chat's suggested task keeps where it came from (the chat, the message with the
-- card, the laptop running it) and whether its result was posted there. JSON text, NULL on every other channel.
-- Running it again changes nothing.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS task_origin TEXT;

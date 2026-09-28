-- Slack-style starred channels: a channel can be starred, which pins it to its own sidebar section above Channels.
ALTER TABLE conversations ADD COLUMN starred BOOLEAN NOT NULL DEFAULT false;

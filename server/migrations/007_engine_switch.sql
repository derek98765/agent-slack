-- Switching an agent to another engine without losing its work.

-- What the old engine wrote for the new one, one per agent and conversation (the latest switch). Kept apart from
-- conversation_summaries: that one is shared by every agent in a channel, and this is one agent's own notes.
CREATE TABLE agent_handovers (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, text TEXT NOT NULL,
  from_engine TEXT NOT NULL, to_engine TEXT NOT NULL, up_to_message_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);

-- A switch that waits for a reply or its summary, so a restart carries on with it. It belongs to the laptop whose
-- session writes the summary. `target` is the settings to apply (JSON). `conversation_ids` is a JSON
-- object: each chat it was replying in, and the session scope (the workspace) that reply ran in.
CREATE TABLE engine_switches (
  agent_id TEXT NOT NULL, machine_id TEXT NOT NULL, from_engine TEXT NOT NULL, target TEXT NOT NULL,
  conversation_ids TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (agent_id, machine_id)
);

-- As in 002: on Supabase the public API key must not read anything.
ALTER TABLE agent_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE engine_switches ENABLE ROW LEVEL SECURITY;

-- One successful review per source chat. Proposals bind approval to the exact files shown in the review card.
CREATE TABLE session_reviews (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL UNIQUE,
  machine_id TEXT NOT NULL,
  targets TEXT NOT NULL
);
ALTER TABLE session_reviews ENABLE ROW LEVEL SECURITY;

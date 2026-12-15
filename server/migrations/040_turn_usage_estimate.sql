-- Stage 54: what a turn cost as an estimate (Codex reports tokens, not dollars). A turn whose reply was never shown (a
-- Manager that only answers DONE, a "Summarized up to here" turn) has no message to hold it, so a TODO run's limit
-- missed it. Nullable: every turn recorded before this keeps no estimate, as before.
ALTER TABLE turn_usage ADD COLUMN IF NOT EXISTS estimated_cost_usd DOUBLE PRECISION;

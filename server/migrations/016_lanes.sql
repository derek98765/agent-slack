-- Stage 49: a TODO runs in up to 3 parallel lanes. The original work channel is lane 1; each other lane is a work
-- channel opened from it (lane_of) whose branch starts from the original's branch (base_branch), not from what the
-- project's main folder has checked out. Existing channels have neither, so nothing about them changes. Running it
-- again changes nothing.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS base_branch TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS lane_of TEXT;

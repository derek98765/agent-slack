-- Stage 49: a lane run's progress. The original channel keeps the plan (the TODO's items, the lanes, the merge's
-- progress) in lane_plan; every lane channel, the original included, keeps its own state in lane_state (waiting,
-- running or finished, and each item's result). Both are JSON text, NULL on every channel that isn't part of a run.
-- Running it again changes nothing.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS lane_plan TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS lane_state TEXT;

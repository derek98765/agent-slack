-- Stage 48: Starred holds only channels with no project; a project's threads live on the Projects page. Stars on
-- project threads are cleared. Only the star goes: the threads, their messages, members and order are kept. Running it
-- again changes nothing.
UPDATE conversations SET starred = FALSE
WHERE kind = 'group' AND workspace_id IS NOT NULL AND starred;

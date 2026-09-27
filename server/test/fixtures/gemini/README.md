Gemini CLI 0.61.0 stream-json lines. sign-in-prompt.stdout.txt and no-license.stderr.txt are real captures (the prompt is on stdout, no newline). The .jsonl files and
missing-session.stderr.txt follow the event shapes in the CLI's own source (nonInteractiveCli, StreamJsonFormatter,
SessionError) because the CLI could not sign in yet on 2026-09-27; replace them with real captures once it can.

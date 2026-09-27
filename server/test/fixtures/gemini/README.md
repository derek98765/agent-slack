Gemini CLI 0.61.0 stream-json lines. sign-in-prompt.stdout.txt is a real capture (the prompt is on stdout, no newline). The .jsonl files and
missing-session.stderr.txt follow the event shapes in the CLI's own source (nonInteractiveCli, StreamJsonFormatter,
SessionError) because the CLI could not sign in yet on 2026-09-27; replace them with real captures once it can.

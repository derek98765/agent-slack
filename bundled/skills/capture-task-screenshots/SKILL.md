---
name: capture-task-screenshots
description: Capture, optimize, and share live web app screenshots for one task or QA round. Use for visual progress, before-and-after comparisons, and evidence for a checklist QA report.
---

# Capture task screenshots

Adapted from [MengTo's workflow-progress-screenshots](https://github.com/MengTo/Skills/tree/main/agent-skills/workflow/workflow-progress-screenshots).

Capture the first working version and each meaningful visual revision. For an interaction, capture the starting state, the key moment, and the result with the same framing. For a visual bug, show the bug and the fix when both are available.

Follow `browser-screenshot`. Use the Codex Chrome extension in Codex and Claude for Chrome in Claude. Use its iframe method at every width, desktop included, and never resize the window. If the required Chrome connection is unavailable, report which captures are blocked.

Inspect each image before sharing it. Hand off each screenshot with its absolute file path and a caption identifying the state, viewport, and what changed. Label staged states. Report absent or blocked evidence.

## Optimize and share

Use the `optimize-assets` image method on the explicit screenshot files. Keep the original pixel dimensions and preserve the source PNG. Run this skill's helper from its directory for each file:

```bash
python3 scripts/convert.py /absolute/capture.png /absolute/capture.webp
```

The helper uses `cwebp` and prints the output path and both file sizes. If it fails, report the conversion issue and keep the capture for retry.

For `qa-reviewer`, use the browser capture tool's scratch files and return their paths and captions with the verdict. The orchestrator runs the conversion helper and shares one captioned WebP batch per meaningful round. When building a checklist report, hand those same WebP paths to `qa-report`.

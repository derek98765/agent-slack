# Design sources

This is an original Open Design skill, informed by these public approaches:

- https://github.com/alchaincyf/huashu-art-motion — representative-frame-first art direction, motion within a scene, deterministic procedural drawing, and separating aesthetic judgment from technical signals.
- https://github.com/LottieFiles/motion-design-skill — emotional intent, timing versus spacing, easing, and primary/secondary/ambient choreography.
- https://github.com/LobzyJay/motion-design-with-claude-and-codex — restraint, specific motion decisions, and preserving the user's working tool.

No upstream engine, character assets, sample film, or style-card library is
vendored. Heuristics remain defaults, not universal aesthetic laws.

In opstack this skill is `direct-motion-video`, adapted from Open Design's `motion-design` (Apache-2.0, see `LICENSE`):
its production steps now use the hyperframes and hyperframes-cli skills instead of Open Design's host.

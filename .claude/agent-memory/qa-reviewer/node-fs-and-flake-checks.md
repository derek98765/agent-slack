---
name: node-fs-and-flake-checks
description: Node 23 rmSync leaves broken symlinks; how to tell whether a commit causes a server test flake (A/B worktree loops)
metadata:
  type: reference
---

Checked on 2026-12-15 (Node v23.11.0):

- `fs.rmSync(path)` on a **broken** symlink does nothing and doesn't throw, with or without `force` or `recursive`.
  A working symlink is removed (its target is kept). `unlinkSync` removes both. When reviewing link code, ask whether
  the path can be a broken link.
- **Is a flake caused by commit X?** Make a detached worktree of X^ under the scratchpad, symlink `node_modules` (root
  and per package) from the main repo, then loop `npx vitest run --root <tree>/server test/<file>` the same number of
  times on both, alternating. Also run the full suite on both. Remove the worktree after.
  A worktree of an older commit also lacks later fixes, so ignore those tests' known failures there.
See [[worktree-test-commands]].

---
name: known-failures-and-base-checks
description: Why stage53 "tells our own link to an old data folder" fails on Node 23.11, and how to prove a failure is pre-existing in a base worktree
metadata:
  type: reference
---

Found on 2026-12-15 (lane 2 QA, branch develop-3rd):

- `stage53` "where the file is > tells our own link to an old data folder…" fails with ENOENT on base 02180c1 too. Cause: on
  Node v23.11 `fs.rmSync(path)` on a dangling symlink returns without error and leaves the link, so `linkTodo` in
  `server/src/todoFiles.ts` then hits EEXIST (logged as "TODO.md of Demo Shop: EEXIST"). Repro: `ln -s /gone x; node -e
  "require('fs').rmSync('x')"` and the link is still there. `unlinkSync` would remove it. Re-check on a newer Node.
- Base check without `git stash`: `git worktree add --detach <scratch>/base <sha>`, symlink `node_modules` and
  `server/node_modules` from the branch worktree, copy the branch's new test files in, run vitest with `--root`. Remove the
  symlinks before `git worktree remove --force`.
- `.jsonl.zst` Codex logs: `zstd -dc` reads them read-only; the largest (111 MB, 152 MiB unpacked) took ~2 s to parse.

See [[worktree-test-commands]] and [[codex-and-real-lane-runs]].

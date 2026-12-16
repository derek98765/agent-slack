# Bundled skills

The skills the Design Engineer, QA Reviewer, Visual Designer and Video Animator templates use, so they work for someone
without opstack or `~/.claude/skills`. The first three come from opstack's agent files; Video Animator's skill list is
in `shared/src/templates.ts`.

- A template agent stores each skill as `~/.claude/skills/<name>`. On a laptop that has that skill, the agent uses it;
  otherwise it uses the copy in `skills/<name>` here (server/src/skills.ts, `resolveSkillDir`).
- In these copies, `~/.claude/skills/…` and `~/.claude/references/…` are written `<bundle>/skills/…` and
  `<bundle>/references/…`. `<bundle>` is this folder; the app tells each agent where it is on that laptop.
- `skills/` and `references/` are made by `npm run bundle-opstack` from opstack (opstack's `sync.sh` runs it). Don't
  edit them here: change the skill in opstack, run the script, and commit what it changed. This README,
  `LICENSES.md`, `licenses/` and `.gitignore` are kept by hand.
- Third-party content and its licences: `LICENSES.md`.

# First chat: work question Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the first chat, Oscar asks what the user works on (pick-any card), suggests a team for those answers
(marking agents whose provider isn't connected), then ends the guided chat with an open message instead of the task
card. Adds the Ppt Designer and Bug Fixer templates and gives the 3D Artist Neville's portrait.

**Architecture:** All first-run wording and parsing stays in `shared/src/firstChat.ts`, used by the server
(`server/src/firstRun.ts`) and the demo backend (`web/src/demo/backend.ts`) alike. The step machine becomes
`name → work → team → done`. The team actually offered is read back from Oscar's last offer message with
`firstChatRoster`, so no new storage is needed. Provider readiness comes from the existing `setupProviders()`.

**Tech Stack:** TypeScript, Hono server, React web app, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-first-chat-work-question-design.md` (read it with this plan).

**Branch:** work in a worktree on a new branch `first-chat-work` from `develop`. Another session is building
`dm-task-choices` in `../agent-slack-dm-task-choices`; it touches `taskOffers.ts`, `turns.ts` and the DM prompt, not
these files. Don't edit those.

## Global Constraints

- First run makes no model call anywhere.
- Every user-facing string below is copied verbatim from the spec; use the curly apostrophe `’` as the existing copy does.
- Work options, in order: "Build websites or apps", "Make presentation slides", "Generate images and videos", "I’ll decide later".
- Teams: build → Design Engineer, Visual Designer, Bug Fixer, QA Reviewer; slides → Ppt Designer, 2D Artist; media → 2D Artist, Video Animator. Combined: options' order, each agent once.
- Only 2D Artist has `needsEngine: 'codex'`; every other starter keeps taking Oscar's provider and model at creation.
- Never use `confirm()`, `alert()` or `prompt()`; follow `DESIGN.md`, and update it in the same change (Task 6).
- Old transcripts keep rendering: `firstChatRoster` and `isFirstChatTaskPrompt` keep reading every older wording.

## Review Focus

- An install saved at step `task` (from before this change) opens as finished: no card, no stuck guided styling. Test in Task 3.
- A typed "add all" when 2D Artist is unavailable adds only the available agents, and the closing message names the left-out one. Test in Task 3.
- The work card and team card don't reappear or duplicate after a reload mid-step (the card is found from the message text, as today). Test in Task 4.
- A stale or repeated `work` answer (double click, two tabs) posts nothing the second time. Test in Task 3.
- The team demo (`/team-demo.html`) still shows Design Engineer, Visual Designer and QA Reviewer after the pool grows. Test in Task 5.

---

### Task 1: Templates

**Files:**
- Modify: `shared/src/templates.ts`, `server/scripts/bundle-opstack.ts:28`
- Regenerated: `shared/src/opstackTemplates.ts`, `bundled/skills/**`
- Test: `server/test/stage30.test.ts`

**Interfaces:**
- Produces: `AgentTemplate.needsEngine?: AgentEngine`; template ids `ppt-designer`, `bug-fixer`.

- [ ] **Step 1: Update the test.** In `stage30.test.ts`, change the id list to
  `['design-engineer', 'qa-reviewer', 'visual-designer', 'bug-fixer', '2d-artist', '3d-artist', 'video-animator', 'ppt-designer']`
  and the unique-name count to 8. Add:
  ```ts
  const byId = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!;
  expect(byId('3d-artist').portrait).toBe('neville-yiu.webp');
  expect(byId('ppt-designer')).toMatchObject({ name: 'Ppt Designer', category: 'Creative', portrait: 'van-chow.webp', skills: ['~/.claude/skills/standard-ppt-slides', '~/.claude/skills/editorial-ppt-slides'] });
  expect(byId('bug-fixer')).toMatchObject({ name: 'Bug Fixer', category: 'Build', portrait: 'chris-wong.webp', model: 'sonnet' });
  expect(byId('bug-fixer').skills.length).toBeGreaterThan(0);
  expect(BUILT_IN_TEMPLATES.filter((t) => t.needsEngine).map((t) => [t.id, t.needsEngine])).toEqual([['2d-artist', 'codex']]);
  ```
- [ ] **Step 2: Run** `npm test --workspace=server -- stage30` → FAIL.
- [ ] **Step 3: opstack is already pulled** (aee86f3). Don't pull or switch GitHub accounts.
- [ ] **Step 4: Bundle.** Do Step 5's `templates.ts` edits first (the bundler copies the skills `templates.ts` names), then: Add `'bug-fixer'` to `TEMPLATES` in `bundle-opstack.ts` (and its type union in the
  generated file follows), run `npm run bundle-opstack`. Check the diff: only `bug-fixer` added and its skills copied;
  if the other three templates' text changed because opstack moved on, keep it (that is what bundling is for) and
  mention it in the commit message.
- [ ] **Step 5: Edit `templates.ts`.** Add `needsEngine?: AgentEngine` to `AgentTemplate` with a one-line comment
  ("The provider this template can't work without; first run creates it there and marks it unavailable until that
  provider is connected."). Set `needsEngine: 'codex'` on `2d-artist`. 3D Artist portrait → `neville-yiu.webp`.
  Add Bug Fixer after Design Engineer in the Build group: avatar 🐞, description
  `Bug fixer: fixes clear bugs and small tasks with an obvious solution, including visual and mobile layout fixes`,
  `...OPSTACK_TEMPLATES['bug-fixer'], model: 'sonnet'`. Add Ppt Designer last in Creative: avatar 📊, description
  `Presentation designer: turns ideas, notes and outlines into clear HTML slide decks`, persona from the spec's six
  bullets ("Ppt Designer template"), written in the second person like the 2D Artist's, with
  skills `['~/.claude/skills/standard-ppt-slides', '~/.claude/skills/editorial-ppt-slides']`.
- [ ] **Step 6: Run** `npm test --workspace=server -- stage30 skills` and `npm test --workspace=web -- stage30 portraits` → PASS.
- [ ] **Step 7: Commit** `Add the Ppt Designer and Bug Fixer templates`.

### Task 2: First-chat wording and parsing (shared)

**Files:**
- Modify: `shared/src/firstChat.ts`
- Test: `server/test/firstRun.test.ts` (the shared parsing tests live here)

**Interfaces:**
- Consumes: template ids from Task 1.
- Produces (all exported from `shared`):
  - `type WorkChoice = 'build' | 'slides' | 'media' | 'later'`
  - `WORK_OPTIONS: readonly { id: WorkChoice; label: string }[]` (labels from Global Constraints)
  - `STARTER_AGENTS` — now 7 entries, in this order: Design Engineer, Visual Designer, Bug Fixer, QA Reviewer, Ppt Designer, 2D Artist, Video Animator, overviews verbatim from the spec.
  - `workTeam(choices: WorkChoice[]): string[]` — agent names, rule from Global Constraints; `[]` for `['later']`.
  - `firstChatWorkPrompt(name?: string): string` — `Nice to meet you, {name}! What do you mostly work on?` or `No problem. What do you mostly work on?`
  - `isFirstChatWorkPrompt(text: string): boolean`
  - `FIRST_CHAT_WORK_TITLE = 'What do you mostly work on?'`
  - `firstChatWorkReply(choices: WorkChoice[]): string` — `I’ll decide later.` for later; otherwise "I " + labels lower-cased from their verb, joined with `, ` and a final ` and `, ending `.` (e.g. `I build websites or apps and make presentation slides.`).
  - `setupWorkAnswer(text: string): WorkChoice[] | undefined` — whole answers only: websites/apps/website/app/build → build; slides/presentations → slides; images/videos/images and videos → media; combinations joined by `and`, `,`, `&`; `all` → build, slides, media; `later`/`skip`/`not sure`/`I’ll decide later` → `['later']`; anything else undefined.
  - `firstChatTeamOffer(names: string[]): string` — `Here are the agents I’d suggest for your work.\n\n{roster lines}\n\n{FIRST_CHAT_TEAM_TITLE}` (no greeting: the greeting moved to the work prompt).
  - `firstChatClosing(added: boolean, leftOut: string[]): string` — the spec's three wordings; left-out sentence: `{A and B} need Codex: connect it and add them from the templates.` (`needs` for one name).
  - `FIRST_CHAT_NAME_SKIP_REPLY = 'I’ll share my name later.'`
  - `firstChatStarterSelection(names: unknown, offered?: string[])` — validates against `offered` when given, else the pool.
  - `setupTeamAnswer(text: string, offered: string[])` — "all"/"add them"/count phrases mean `offered`; names must be in `offered`.
  - Remove `firstChatTaskPrompt`; keep `isFirstChatTaskPrompt` (old wordings, including the two current ones, become legacy constants).
  - Remove `isSetupChatAnswer`.

- [ ] **Step 1: Write the failing tests** in `firstRun.test.ts`, replacing the "reads only whole, clear typed answers" test:
  ```ts
  it('maps work answers to teams', () => {
    expect(workTeam(['build'])).toEqual(['Design Engineer', 'Visual Designer', 'Bug Fixer', 'QA Reviewer']);
    expect(workTeam(['slides'])).toEqual(['Ppt Designer', '2D Artist']);
    expect(workTeam(['media'])).toEqual(['2D Artist', 'Video Animator']);
    expect(workTeam(['slides', 'media'])).toEqual(['Ppt Designer', '2D Artist', 'Video Animator']);
    expect(workTeam(['later'])).toEqual([]);
    expect(firstChatWorkReply(['build', 'slides'])).toBe('I build websites or apps and make presentation slides.');
    expect(firstChatWorkReply(['later'])).toBe('I’ll decide later.');
  });
  it('reads only whole, clear typed work answers', () => {
    expect(setupWorkAnswer('slides')).toEqual(['slides']);
    expect(setupWorkAnswer('Slides and videos')).toEqual(['slides', 'media']);
    expect(setupWorkAnswer('websites, slides')).toEqual(['build', 'slides']);
    expect(setupWorkAnswer('all')).toEqual(['build', 'slides', 'media']);
    for (const t of ['later', 'skip', 'not sure', 'I’ll decide later.']) expect(setupWorkAnswer(t), t).toEqual(['later']);
    for (const t of ['hi', 'what can you do?', 'I make slides for my boss every week', 'help']) expect(setupWorkAnswer(t), t).toBeUndefined();
  });
  it('reads typed team answers against the offered agents', () => {
    const offered = ['Ppt Designer', '2D Artist'];
    expect(setupTeamAnswer('add all', offered)).toEqual(offered);
    expect(setupTeamAnswer('add the ppt designer', offered)).toEqual(['Ppt Designer']);
    expect(setupTeamAnswer('QA Reviewer', offered)).toBeUndefined();
    expect(setupTeamAnswer('skip', offered)).toEqual([]);
  });
  it('round-trips the new team offer and still reads old ones', () => {
    const roster = firstChatRoster(firstChatTeamOffer(['Ppt Designer', '2D Artist']))!;
    expect(roster.suggested).toBe(true);
    expect(roster.agents.map((a) => a.name)).toEqual(['Ppt Designer', '2D Artist']);
    // keep the existing assertions for the 3- and 4-agent intros and the legacy intro
    expect(isFirstChatWorkPrompt(firstChatWorkPrompt('Avery'))).toBe(true);
    expect(isFirstChatTaskPrompt('Great! Ready to start working anytime.\n\nJust let me know what task you would like to begin with.')).toBe(true);
    expect(firstChatClosing(true, ['2D Artist'])).toMatch(/2D Artist needs Codex/);
  });
  ```
- [ ] **Step 2: Run** `npm test --workspace=server -- firstRun` → FAIL (missing exports).
- [ ] **Step 3: Implement** the interfaces above in `firstChat.ts`. `firstChatRoster` accepts the new intro alongside
  `STARTER_TEAM_INTRO` and `LEGACY_STARTER_TEAM_INTROS` (move the old 3-agent intro into that list).
- [ ] **Step 4: Run** `npm test --workspace=server -- firstRun` → the new tests PASS (server flow tests fail until Task 3).
- [ ] **Step 5: Commit** `Add the first chat's work question wording and parsing`.

### Task 3: Server flow

**Files:**
- Modify: `shared/src/index.ts:1036` (SetupState), `server/src/firstRun.ts`, `server/src/seed.ts` (`createStarterAgents`), `server/src/app.ts` (~985–995, 1165–1211, 1255–1272), `server/src/orchestrator.ts:101-109` (`setupCardContext`)
- Test: `server/test/firstRun.test.ts`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces:
  - `SetupState.guidedStep: 'name' | 'work' | 'team' | null`
  - `POST /api/setup/advance` steps: `name` (skip name), `work` with `{ work: WorkChoice[] }`, `team` with `{ starterNames }`, `dismiss-team`. `finish-task` is gone (answer 400 "Unknown setup step.").
  - `POST /api/setup/starter-agent` → 409 `{ error: 'Connect Codex first.' }` for an unavailable agent.
  - `addFirstRunRoutes(..., opts.providerReady?: (engine: AgentEngine) => Promise<boolean>)`, default reads `setupProviders()` and checks `state === 'ready'`.
  - `postFirstChatWork(db, bus, conversationId, chief, text)` for typed work answers (like `postFirstChatTeam`).

- [ ] **Step 1: Write the failing tests** (update the existing flow tests to the new steps; add):
  - name answered → Oscar's reply is `firstChatWorkPrompt('Avery')`, state `guidedStep: 'work'`.
  - name skipped → user line `I’ll share my name later.`, Oscar `firstChatWorkPrompt()`.
  - `advance work ['slides']` → user line `I make presentation slides.`, Oscar `firstChatTeamOffer(['Ppt Designer','2D Artist'])`, step `team`; a second identical call returns 200 and inserts no messages.
  - `advance work ['later']` → user `I’ll decide later.`, Oscar `firstChatClosing(false, [])`, step `null`, no agents created.
  - `advance team` with a name not on the offer → 400.
  - with `providerReady` returning false for codex: `advance team ['Ppt Designer','2D Artist']` → 409 `Connect Codex first.`; typed "add all" via `postFirstChatWork`/`postFirstChatTeam` adds only Ppt Designer and Oscar's closing is `firstChatClosing(true, ['2D Artist'])`.
  - with codex ready: 2D Artist is created with `engine: 'codex'` while Oscar is claude; Ppt Designer gets Oscar's engine and model.
  - a db with `guided_setup_step = 'task'` → `GET /api/setup` gives `guidedStep: null` with `starterWorkspaceId`.
  - typed `slides and videos` during `work` → same result as the card.
- [ ] **Step 2: Run** `npm test --workspace=server -- firstRun` → FAIL.
- [ ] **Step 3: Implement.**
  - `firstRunState`: read `work`; map saved `task` to `null` (treat as done).
  - Name paths (`postFirstChatName`, advance `name`) post `firstChatWorkPrompt(...)` and set `work`.
  - New `resolveWork(db, bus, chief, dmId, choices, said)`: in one tx, only if step is `work`: insert the user's `said`, then either the team offer (`team`) or, for `['later']`, the closing (`done`). Emit with `typingMs: FIRST_CHAT_REPLY_TYPING_MS` and `setup.changed`.
  - `offeredNames(db, dmId)`: the names of the last Manager message in the DM for which `firstChatRoster(text)?.suggested`; used by advance `team`, typed team answers and `starter-agent`.
  - `resolveTeamOffer`: split `names` into available/left-out with `providerReady` and each template's `needsEngine`; card path refuses with 409 if any picked agent is unavailable; typed path adds the available ones. Then post `firstChatClosing(added.length > 0, leftOut)` and set `done`.
  - `createStarterAgents`: for a starter whose template has `needsEngine`, create it with that engine and the template's model; others unchanged.
  - `app.ts`: in the Manager DM, try `postFirstChatWork` before `postFirstChatTeam`; delete the `isSetupChatAnswer` / `named` `finishFirstChatTask` calls and the two task-card ones (~1259, ~1271) and the one at ~992; delete `finishFirstChatTask`.
  - `setupCardContext`: `name` unchanged; `work`: "The app is showing a card asking what the user mostly works on (Build websites or apps, Make presentation slides, Generate images and videos, I’ll decide later). It is still waiting. Answer the user’s message; don’t suggest a team in plain text or create agents yourself."; `team`: name the offered agents (pass them in from `runDirect`, read with the same `offeredNames`) and keep "don’t create these agents yourself"; `task` line removed.
- [ ] **Step 4: Run** `npm test --workspace=server` → PASS (all server tests; note any that failed before this branch).
- [ ] **Step 5: Commit** `Ask about the user's work before suggesting a team`.

### Task 4: Web cards

**Files:**
- Modify: `web/src/api.ts:249-251`, `web/src/components/GuidedSetup.tsx`, `web/src/components/MessagePane.tsx:170-175,352-366`, `web/src/components/MessageRow.tsx:202-203,283`, `web/src/theme.css` (only if a new class is needed)
- Test: `web/test/firstChat.test.ts`

**Interfaces:**
- Consumes: Task 2 exports; Task 3 routes.
- Produces: `api.advanceSetup(step: 'name' | 'work' | 'team' | 'dismiss-team', extra?: { starterNames?: string[]; work?: WorkChoice[] })`; `WorkCard({ conversationId })` exported from `GuidedSetup.tsx`.

- [ ] **Step 1: Write the failing tests** in `firstChat.test.ts` (render `MessagePane` with the demo backend as the existing test does):
  - at step `work`, exactly one `What do you mostly work on?` card renders under Oscar's work prompt, with four rows in the spec's order and Continue disabled; re-rendering (as after a reload) still renders one.
  - at step `team` after `['slides']`, the team card lists Ppt Designer and 2D Artist; with providers reporting codex `not-installed`, the 2D Artist row has `Needs Codex`, its checkbox is disabled, and `Connect Codex` shows; Add reads `Add 1 agent`.
  - at step `null` after the team answer, no guided card renders and Oscar's last message is the closing text.
  - update the existing "shows Oscar typing" test: the skip-name reply is `I’ll share my name later.` and Oscar's typed reply is the work prompt.
- [ ] **Step 2: Run** `npm test --workspace=web -- firstChat` → FAIL.
- [ ] **Step 3: Implement.**
  - `WorkCard`: the `.qc` look with `OptionRow multi` rows from `WORK_OPTIONS` (↑↓, 1–4 keys as the old task card did), title `FIRST_CHAT_WORK_TITLE`, primary Continue; `later` is exclusive both ways; Continue calls `advanceSetup('work', { work })` and focuses the composer.
  - `MessagePane`: `workPromptId` = first Oscar message with `isFirstChatWorkPrompt` while `guidedStep === 'work'`; render `<div className="guided-row"><WorkCard …/></div>` after it (same `Fragment` pattern as the old task card). Remove `taskPromptId` and the task card.
  - Answered work prompts need no compact card: the user's own message already says what was picked. *(Spec says "collapses to a compact line": the user's reply line is that line; don't add a second.)*
  - `StarterTeamCard`: read `api.setupProviders()` on mount; for agents whose template `needsEngine` isn't `ready`, show a muted `Needs Codex` pill (existing `.pill` style), untick and disable the checkbox, and under the list a `.hint-box` with `Connect Codex to add {names}.` and a `Connect Codex` button calling `api.connectSetupProvider('codex')` then `api.setupProviders(true)`; when it turns ready, tick the row. The compact card's per-agent Add button is disabled with `Needs Codex` the same way. If every offered agent is unavailable, Add is disabled.
  - `GuidedSetup`: delete the `task` branch and `TASK_OPTIONS`; `step` prop becomes `'name'`.
- [ ] **Step 4: Run** `npm test --workspace=web -- firstChat stage48` → PASS.
- [ ] **Step 5: Check it live.** Start the dev server from the worktree (API 3001 is taken by the main folder's server if running: use the worktree's own ports, don't kill anything), open `/demo.html?step=guided` in Chrome in a labelled tab, walk name → work (slides) → team → closing, and the `later` path; check the cards at 1440 and 390 wide with an iframe (never resize the window). Close the tab after.
- [ ] **Step 6: Commit** `Show the work card and mark agents that need Codex`.

### Task 5: Demo backends

**Files:**
- Modify: `web/src/demo/backend.ts`, `web/src/demo/teamBackend.ts:56-58`
- Test: `web/test/firstChat.test.ts`, `web/test/stage48.test.ts` (team demo) or the team demo's existing test

**Interfaces:**
- Consumes: Task 2 exports; the routes' shapes from Task 3.

- [ ] **Step 1: Write the failing tests:**
  - demo backend: `advance work ['media']` posts `I generate images and videos.` then the offer for 2D Artist and Video Animator; `GET /api/setup/providers` reports codex `not-installed`; `POST /api/setup/providers/codex/connect` then a fresh providers read reports `ready` after 1500 ms of fake time; `advance work ['later']` ends setup with the closing message; `finish-task` answers 400.
  - team demo: its three starters are named Design Engineer, Visual Designer, QA Reviewer.
- [ ] **Step 2: Run** `npm test --workspace=web -- firstChat stage48` → FAIL.
- [ ] **Step 3: Implement.** Mirror Task 3's steps and messages in `backend.ts` (`guided: 'name' | 'work' | 'team' | null`), including `providerReady` with a demo `codexReady` flag flipped 1500 ms after connect, and drop every task-step branch. In `teamBackend.ts`, pick the three starters by name from `STARTER_AGENTS`, not by position.
- [ ] **Step 4: Run** `npm test --workspace=web` → PASS (the two `firstChat` failures noted in TODO.md should now be fixed; any other failure that also fails on `develop` is reported, not fixed).
- [ ] **Step 5: Commit** `Walk the demo through the work question`.

### Task 6: DESIGN.md

**Files:**
- Modify: `DESIGN.md:337`

- [ ] **Step 1:** Rewrite the first-run paragraph: My Workspace and #general as now; the name card; the work card (title, four rows, pick-any with "I’ll decide later" exclusive, Continue, typed answers); the option-to-team mapping and seven-agent pool; the team card's `Needs Codex` pill, disabled row and `Connect Codex` hint box; the closing message and that no card follows; old `task` installs open finished. Remove the four-agent and "Select an option" text.
- [ ] **Step 2: Run** `npm test` (all workspaces) → same pass/fail as after Task 5.
- [ ] **Step 3: Commit** `Describe the first chat's work question in DESIGN.md`.

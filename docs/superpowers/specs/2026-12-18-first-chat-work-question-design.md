# First chat: ask about the user's work before suggesting a team

Date: 2026-12-18. Status: approved by the owner.

## Why

Today the first chat's step 2 suggests the same three agents (Design Engineer, Visual Designer, QA Reviewer) to
everyone. People who don't build software get a team that doesn't fit them. Oscar should first ask what the user works
on, then suggest agents for that work.

The first chat's last step changes too: the "Start a new project / Continue on existing project / Just chatting"
card goes. After the team step Oscar ends the guided chat with an open message, and the user types whatever they want.
Working out a new or existing project from what they type is what the Manager's DM already does (project inference,
`add_workspace`, and the DM task-choices work in `2026-12-18-dm-task-choices-design.md`, being built now). This design
only removes the card and ends the guided flow; it adds no new project behaviour.

## Goals

- After the name step, Oscar asks what the user works on, on a pick-any card:
  1. Build websites or apps → Design Engineer, Visual Designer, Bug Fixer, QA Reviewer
  2. Make presentation slides → Ppt Designer, 2D Artist
  3. Generate images and videos → 2D Artist, Video Animator
  4. I'll decide later → no team suggested
- Options 1–3 combine: the team is their agents in the order above, each once. Option 4 is exclusive.
- A new built-in template, **Ppt Designer**, that makes HTML slides.
- An agent whose provider isn't connected is still suggested, labelled unavailable, with a way to connect it.
- After the team step (or option 4) the guided chat ends with an open message; no task card.
- First run stays fully scripted: no model call anywhere in it. The demo (`/demo.html?step=guided`) does exactly what
  the app does.

## Non-goals

- A free-text "Others" answer, or any AI in first run.
- New project behaviour in the Manager's DM. What exists (and what the DM task-choices work adds) is what the user
  gets after the open message.
- PowerPoint, Keynote or Google Slides output. HTML slides only.
- Changing the team card's look, or how adding agents works, beyond the availability labels.

## Anti-goals

- First run waiting on anything slow or failing. Every step answers at once.
- Suggesting a team to someone who said they'll decide later.

## Approaches

- **Scripted card with fixed options (picked by the owner).** Four fixed options, each mapping to a fixed set of
  templates. Instant, predictable, works the same in the demo.
- A free-text "Others" answered by a real Oscar turn with a `suggest_starter_team` tool (first picked, then dropped by
  the owner): it needed a time limit, a fallback and a new tool, and made first run depend on the model.
- A hidden one-shot model call mapping free text to templates: cheaper, but the AI is invisible and it still needs a
  fallback. Dropped with the free-text answer.

## Decided

### The flow

`guided_setup_step` becomes: `name` → **`work`** → `team` → `done`. The `task` step goes.

1. **Name answered** (card or typed): Oscar replies "Nice to meet you, {name}! What do you mostly work on?" with the
   work card. Step becomes `work`.
2. **Name skipped:** the user's line becomes "I’ll share my name later." and Oscar replies "No problem. What do you
   mostly work on?" with the work card. *(My call: the old "Can you introduce me to the team first?" no longer fits.)*
3. **Work answered with options 1–3:** the user's message is sent (wording below), Oscar's team offer follows after the
   usual typing delay, step becomes `team`.
4. **Work answered with "I'll decide later":** the user's message is sent, Oscar's closing message (skipped wording)
   follows, step becomes `done`.
5. **Team answered** (card or typed, add or skip): the user's line, then Oscar's closing message, step becomes `done`.
   Guided setup is over.

### The work card

- Reuses the question card's pick-any look (`.qc`, `OptionRow` with `multi`: numbered rows, a check when on, ↑↓ and
  1–4 keys), inside the guided row like the other first-run cards.
- Title: "What do you mostly work on?". Rows: "Build websites or apps", "Make presentation slides", "Generate images
  and videos", "I’ll decide later". Ticking "I’ll decide later" clears the others; ticking any other clears it.
- One primary "Continue" button, enabled once a row is ticked. No separate Skip: "I’ll decide later" is the skip.
- **What the user's message says:** the picked labels joined as a sentence: "I build websites or apps.", "I build
  websites or apps and make presentation slides.", "I make presentation slides, and generate images and videos.";
  "I’ll decide later." for option 4. *(Exact joining left to the builder.)*
- **Typed answers** while the card waits count only when whole and unambiguous, as on the team card: "websites",
  "apps", "slides", "images", "videos" and combinations ("slides and videos"), "all", "later" / "skip" / "not sure".
  Anything else is ordinary chat; Oscar's setup note tells him the card is waiting. *(My call: same rule as the other
  first-run cards.)*
- Answered, the card collapses to a compact line listing what was picked, like the other first-run cards.

### The team offer

- The pool of first-run agents (`STARTER_AGENTS` in `shared/src/firstChat.ts`) grows to seven, each with a one-line
  overview for the card:
  - Design Engineer: "Designs and builds screens and flows in code."
  - Visual Designer: "Shapes the visual style and polishes the interface."
  - Bug Fixer: "Fixes bugs and small, clear tasks."
  - QA Reviewer: "Tests changes and reviews code."
  - Ppt Designer: "Turns your ideas into clear HTML slide decks."
  - 2D Artist: "Makes illustrations, icons and images."
  - Video Animator: "Makes motion graphics and short videos."
- The offer lists only the agents the picked options imply. `firstChatStarterSelection`, `setupTeamAnswer`,
  `createStarterAgents` and the compact card's Add buttons work over the pool, but accept only names the offer showed.
- Intro line becomes "Here are the agents I’d suggest for your work." `firstChatRoster` keeps reading every older
  intro, so old transcripts still show their card.
- The Manager's setup note (`setupCardContext`) for `work` says the work card is waiting; for `team` it names the
  agents on the offer, not a fixed list. Both say not to create agents himself.

### Agents whose provider isn't connected

- A template can name the provider it needs: a new optional `needsEngine` field on `AgentTemplate`. Set only on 2D
  Artist (`codex`), which makes images through Codex. *(My call: every other template, Video Animator included, runs on
  any provider and keeps taking Oscar's provider and model at creation, as today.)*
- An agent with `needsEngine` is created on that provider (its template's model), not Oscar's.
- On the team card, such an agent shows whether it is **available** (that provider is ready on this laptop) or
  **unavailable**:
  - Available: the row is as today, ticked by default.
  - Unavailable: a muted "Needs Codex" pill on the row, the row unticked and its checkbox disabled, and under the list a
    `.hint-box` line: "Connect Codex to add 2D Artist." with a "Connect Codex" button. That button uses the same
    connect flow as setup (`connectSetupProvider`: opens Terminal to sign in), then re-checks the providers; once
    ready, the row turns available and ticks itself.
  - The compact card's per-agent Add button after the step: disabled with "Needs Codex" until connected.
- Readiness comes from `GET /api/setup/providers`, read when the card shows and after Connect.
- The server refuses to add an unavailable agent (409 "Connect Codex first."). A typed "add all" adds only the
  available ones, and Oscar's closing message says which were left out and why. *(My call.)*
- If every agent on the offer is unavailable, Add is disabled and only Skip for now and Connect remain.

### Closing message

- Oscar posts (scripted, after the typing delay):
  - Added: "Great, we’re ready to start whenever you are. Tell me what you’d like to get done and I’ll bring in the
    right person, or message any agent directly in the sidebar."
  - Skipped (team skipped or "I'll decide later"): "No problem, you can add agents anytime. Tell me what you’d like to
    get done and I’ll bring in the right person."
  - Some left out for a provider: the added wording plus "{names} need{s} Codex: connect it and add them from the
    templates."
- No card under it. The composer gets focus. Every later message is ordinary Manager chat.
- The task card (`GuidedSetup` step `task`), `finish-task`, the `isSetupChatAnswer` handling and the `task` text in
  `setupCardContext` go. Installs saved at step `task` are treated as `done`. `isFirstChatTaskPrompt` keeps recognising
  the old wordings so old transcripts render those messages as plain text, with no card.
- The per-agent Add buttons on the compact team card after the step keep working for `done`, as today.

### Ppt Designer template

- `shared/src/templates.ts`: id `ppt-designer`, category Creative, name "Ppt Designer", avatar 📊, portrait
  `van-chow.webp`, `t()` defaults, skills `~/.claude/skills/standard-ppt-slides` and
  `~/.claude/skills/editorial-ppt-slides` (from opstack; bundled like Video Animator's). *(Owner, after the opstack
  pull showed these skills exist.)*
- Description: "Presentation designer: turns ideas, notes and outlines into clear HTML slide decks".
- Persona (instructions), short:
  - Uses standard-ppt-slides for everyday work decks (charts, data, speaker notes) and editorial-ppt-slides for a
    striking talk or launch deck.
  - Makes slide decks as one self-contained HTML file (inline CSS and JS, no build step), 16:9, one idea per slide.
  - Asks for the audience, the goal, rough length and any brand colours or logo when they aren't clear.
  - Starts from an outline the user can approve before designing slides.
  - Arrow keys and clicks move between slides; the slide number shows; prints one slide per page so the browser can
    save it as PDF.
  - Keeps text short, large and readable; uses the project's fonts and colours when there are some.
  - Saves to `slides/<name>.html` in the project (or the folder's root when there's no project) and gives the path.

### Other template changes

- **3D Artist:** portrait changes from `chris-wong.webp` to `neville-yiu.webp`. Agents already made from it keep their
  portrait (templates are copies).
- **Bug Fixer** (new): id `bug-fixer`, category Build, name "Bug Fixer", avatar 🐞, portrait `chris-wong.webp`, model
  `sonnet` (as in opstack). Like the other three opstack agents, its instructions, skills, Chrome use and tool limits
  come from opstack's `agents/bug-fixer.md`: add `bug-fixer` to `TEMPLATES` in `server/scripts/bundle-opstack.ts` and
  re-run `npm run bundle-opstack`, which refreshes `shared/src/opstackTemplates.ts` and copies its skills
  (implement-solution, ui-design, responsive-design, browser-screenshot) into `bundled/skills`.
  Description: "Bug fixer: fixes clear bugs and small tasks with an obvious solution, including visual and mobile
  layout fixes". In the first-run "Build websites or apps" team.
- Pull opstack before bundling (this laptop's copy failed to pull: the active GitHub account can't see the repo).

### Demo

- The demo backend follows the same steps, cards and wording as the server, and drops the task step. Codex counts as
  not connected, so 2D Artist shows unavailable; Connect Codex makes it available after a short pretend wait.
  *(My call.)*

### DESIGN.md

- Update the first-run paragraph (line 337): it still describes the four-agent team and the old wording. Describe the
  work card, the option-to-team mapping, the seven-agent pool, unavailable agents, and the closing message.

## Left to the builder

- Where the work card's picks live (stored with the step, or read back from the user's message like the team roster).
- The exact sentence joining for the user's message.
- Tests: shared parsing (`firstChatRoster` with the new intro and old ones, typed work and team answers over the
  pool), server step transitions (each option, combinations, decide later, typed answers, unavailable agents, old
  `task` installs), demo backend steps. The two `firstChat` web tests that fail today should be fixed or updated as part
  of this.

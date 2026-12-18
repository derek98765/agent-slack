# First chat: ask about the user's work before suggesting a team

Date: 2026-12-18. Status: draft for approval.

## Why

Today the first chat's step 2 suggests the same three agents (Design Engineer, Visual Designer, QA Reviewer) to
everyone. People who don't build software get a team that doesn't fit them. Oscar should first ask what the user does
day to day, then suggest agents for that work. It is also the first moment Oscar can show that he thinks: when the
user describes their own work, Oscar answers with the model, not a script.

The first chat's last step changes too: the "Start a new project / Continue on existing project / Just chatting"
card goes. After the team step Oscar ends the guided chat with an open message, and the user types whatever they want.
Working out a new or existing project from what they type is what the Manager's DM already does (project inference,
`add_workspace`, and the DM task-choices work in `2026-12-18-dm-task-choices-design.md`, being built now). This design
only removes the card and ends the guided flow; it adds no new project behaviour.

## Goals

- After the name step, Oscar asks about the user's daily work on a pick-any card:
  1. Build websites or apps
  2. Make presentation slides
  3. Others, with a text field
- The team Oscar suggests depends on the answer:
  - Build websites or apps → Design Engineer, Visual Designer, QA Reviewer.
  - Make presentation slides → 2D Artist, Ppt Designer.
  - Both → all five, in that order, no repeats.
- When Others is ticked **and** has text, Oscar's reply is a real model turn: he says a line or two about the user's
  work and shows the team card with the agents from the templates that fit (including the fixed picks above, if
  those were ticked too).
- A new built-in template, **Ppt Designer**, that makes HTML slides.
- An agent whose provider isn't connected is still suggested, labelled unavailable, with a way to connect it.
- After the team step the guided chat ends with an open message; no task card.
- The demo (`/demo.html?step=guided`) walks through the new step.

## Non-goals

- New project behaviour in the Manager's DM. What exists (and what the DM task-choices work adds) is what the user
  gets after the open message.
- Skills for the Ppt Designer. It is a template with a description and instructions only.
- PowerPoint, Keynote or Google Slides output. HTML slides only.
- Changing the team card's look, or how adding agents works.

## Anti-goals

- Oscar creating agents himself during first run. He only suggests; the user adds them on the card, as today.
- A model turn when the user only ticked the fixed options. Those stay instant and scripted.
- First run getting stuck when the model fails. There is always a scripted fallback.

## Approaches

- **A. A real Oscar turn with a new tool that suggests templates (picked by the owner).** When Others has text, the
  answer goes to Oscar as a normal turn. A new app tool, `suggest_starter_team`, lets him pick templates; the server
  posts the team card from it. The existing `suggest_team` can't be reused: it picks agents that already exist, and in
  first run none do.
- B. A hidden one-shot model call maps the Others text to template ids, and Oscar's reply stays scripted. Faster and
  cheaper, but Oscar says nothing about the user's work, so the AI is invisible.
- C. Scripted suggestion at once, then an AI follow-up adding more agents. No wait, but two team messages for one
  answer is clumsy.

## Decided

### The flow

`guided_setup_step` becomes: `name` → **`work`** → `team` → `done`. The `task` step goes.

1. **Name answered** (card or typed): Oscar replies "Nice to meet you, {name}! What kind of work do you do day to
   day?" with the work card. Step becomes `work`.
2. **Name skipped:** the user's line becomes "I’ll share my name later." and Oscar replies "No problem. What kind of
   work do you do day to day?" with the work card. *(My call: the old "Can you introduce me to the team first?" no
   longer fits.)*
3. **Work answered, fixed options only:** the user's message is sent (see wording below), Oscar's scripted team offer
   follows after the usual typing delay, step becomes `team`.
4. **Work answered with Others text:** the user's message is sent and goes to Oscar as a model turn. Step stays `work`
   until the tool posts the card, then becomes `team`.
5. Team step works as today (card or typed answer). Answering it (add or skip) posts the user's line, then Oscar's
   closing message, and the step becomes `done`. Guided setup is over.

### The work card

- Reuses the question card's pick-any look (`.qc`, `OptionRow` with `multi`, the inline "Something else" field),
  inside the guided row like the other first-run cards.
- Title: "What do you work on day to day?". Kicker: none. Rows: "Build websites or apps", "Make presentation slides",
  then the text field with the placeholder "Others: describe your work". Typing in the field ticks Others.
- Buttons: "Skip" (quiet, left) and primary "Continue" (right), enabled once at least one row is ticked or the field
  has text.
- **Skip** sends "I’ll tell you later." and Oscar shows the Build team (the current default). *(My call: same team as
  today, so skipping behaves as first run does now.)*
- **What the user's message says** (shown in the chat as theirs, and what Oscar reads):
  - "I build websites or apps." / "I make presentation slides." / "I build websites or apps and make presentation
    slides."
  - With Others: the above (if any) plus "Also: {text}", or just "{text}" when only Others was filled.
- **Typed answers** in the composer while the work card waits count as an Others answer (a model turn), except a
  whole "skip" / "later", which acts as Skip. *(My call: anything typed there is the user describing their work.)*
- Answered, the card collapses to a compact line listing what was picked, like the other first-run cards.

### Scripted team offer

- The pool of first-run agents (`STARTER_AGENTS` in `shared/src/firstChat.ts`) grows to five: Design Engineer, Visual
  Designer, QA Reviewer, 2D Artist, Ppt Designer, each with its one-line overview (2D Artist: "Makes illustrations,
  icons and images for your slides."). The offer lists only the picked
  ones; `firstChatStarterSelection`, `setupTeamAnswer`, `createStarterAgents` and the card's Add buttons work over the
  pool, but only accept names that the offer showed.
- Intro line becomes "Here are the agents I’d suggest for your work." `firstChatRoster` keeps reading every older
  intro, so old transcripts still show their card.
- The Manager's setup note (`setupCardContext`) for `team` names the agents on the offer, not a fixed list. For `work`
  it says the work card is waiting and not to suggest a team in plain text.

### Agents whose provider isn't connected

- A template can name the provider it needs: a new optional `needsEngine` field on `AgentTemplate`. Set only on 2D
  Artist (`codex`), which makes images through Codex. *(My call: every other template runs on any provider, and keeps
  taking Oscar's provider and model at creation, as today.)*
- An agent with `needsEngine` is created on that provider (its template's model), not Oscar's.
- On the team card, such an agent shows whether it is **available** (that provider is ready on this laptop) or
  **unavailable**:
  - Available: the row is as today, ticked by default.
  - Unavailable: a muted "Needs Codex" pill on the row, the row unticked and its checkbox disabled, and under the list a
    `.hint-box` line: "Connect Codex to add 2D Artist." with a "Connect Codex" button. That button uses the same
    connect flow as setup (`connectSetupProvider`: opens Terminal to sign in), then re-checks the providers; once
    ready, the row turns available and ticks itself.
  - The same applies on the compact card's per-agent Add button after the step: disabled with "Needs Codex" until
    connected.
- Readiness comes from `GET /api/setup/providers`, read when the card shows and after Connect.
- The server refuses to add an unavailable agent (409 "Connect Codex first."), so a typed "add all" adds only the
  available ones, and Oscar's line says which were left out and why. *(My call.)*
- Oscar's AI turn is told which templates' providers aren't connected, so his text doesn't promise them.

### Closing message

- After the team answer, Oscar posts (scripted, after the typing delay):
  - Added: "Great, we’re ready to start whenever you are. Tell me what you’d like to get done and I’ll bring in the
    right person, or message any agent directly in the sidebar."
  - Skipped: "No problem, you can add agents anytime. Tell me what you’d like to get done and I’ll bring in the right
    person."
- No card under it. The composer gets focus. Every later message is ordinary Manager chat.
- The task card (`GuidedSetup` step `task`), `finish-task`, `isSetupChatAnswer` handling and the `task` text in
  `setupCardContext` go. Old installs saved at step `task` are treated as `done`. Old transcripts keep reading:
  `isFirstChatTaskPrompt` still recognises the old wordings so their messages render as plain text, with no card.
- The `starterWorkspaceId` / per-agent Add buttons after the step keep working for `done`, as today.

### The AI path

- The user's message runs as a normal Manager DM turn. `setupCardContext('work')` for this turn tells Oscar: the user
  just described their work; reply in one or two sentences about it, then call `suggest_starter_team` with the
  smallest set of templates that fits (at most 5), each with a short reason; never list the team in plain text; don't
  create agents.
- **`suggest_starter_team`** (app tool, Manager DM only, only while the step is `work`):
  `{ templates: { id: string; reason: string }[] }`, 1 to 5 entries, ids from `list_templates`. The server checks the
  ids, posts the team offer as an Oscar message right after his reply text (same roster format and card as the
  scripted offer, with his reasons as the role lines), and sets the step to `team`. Called a second time, or after the
  step moved on, it returns an error and posts nothing.
- Any built-in template may be suggested, not only the five in the pool. *(My call: that is the point of asking.)* So
  the pool used to validate and create agents becomes "the templates on this offer", stored with the offer.
- **Fixed options ticked too:** the turn's note lists the agents those imply and tells Oscar to include them.
- **Fallback:** if the turn ends (done, failed, stopped or timed out) and the step is still `work`, the server posts
  the scripted offer for the fixed options ticked, or the Build team if only Others was filled, and moves to `team`.
  Same if the provider isn't ready when the answer arrives (no turn is tried).

### Ppt Designer template

- `shared/src/templates.ts`: id `ppt-designer`, category Creative, name "Ppt Designer", avatar 📊, portrait
  `gwen-ho.webp`, default model settings (`t()` defaults), no skills.
- Description: "Presentation designer: turns ideas, notes and outlines into clear HTML slide decks".
- Persona (instructions), short:
  - Makes slide decks as one self-contained HTML file (inline CSS and JS, no build step), 16:9, one idea per slide.
  - Asks for the audience, the goal, rough length and any brand colours or logo when they aren't clear.
  - Starts from an outline the user can approve before designing slides.
  - Arrow keys and clicks move between slides; the slide number shows; prints one slide per page so the browser can
    save it as PDF.
  - Keeps text short, large and readable; uses the project's fonts and colours when there are some.
  - Saves to `slides/<name>.html` in the project (or the folder's root when there's no project) and gives the path.
- Overview line on the team card: "Turns your ideas into clear HTML slide decks."

### Decided after review (my calls)

- **Time limit:** if no team card has been posted 30 seconds after the user's answer, the scripted offer is posted and
  the step moves to `team`. A tool call after that is refused.
- **Order:** the tool records the pick; the card is posted when Oscar's turn ends, so it always comes after his text.
  The fallback posts from the same place.
- **Ticked options are guaranteed:** the server merges the agents implied by the ticked fixed options into Oscar's
  pick (spec order, scripted overviews as their reasons), even past 5.
- **No agent creation:** `create_agent` is blocked for the Manager while the step is `work`.

### Demo

- The demo backend adds the `work` step, the scripted path and the closing message exactly as the server, and drops
  the task step. In the demo Codex counts as not connected, so 2D Artist shows unavailable; Connect Codex makes it
  available after a short pretend wait. *(My call.)*
- Others in the demo can't call a model: after the typing delay Oscar posts "This is a demo, so I can’t read that
  properly. In the real app I’d suggest agents for it." followed by the scripted offer for the fixed options ticked,
  or the Build team. *(My call.)*

### DESIGN.md

- Update the first-run paragraph (line 337): it still describes the four-agent team and the old wording. Describe the
  work card, the scripted and AI team offers, the five-agent pool, unavailable agents, and the closing message.

## Left to the builder

- Where the work card's state lives (a `work` step in `SetupState` like `name` and `task`).
- The exact text of the turn note for `work`, within what's above.
- How the server notices "turn ended and step still `work`" (likely the orchestrator's turn-end hook for the Manager
  DM).
- Tests: shared parsing (`firstChatRoster` with the new intro and old ones, team answers over the pool), server step
  transitions (scripted, AI with tool call, AI fallback, skip, typed answer), the tool's checks, demo backend steps.
  The two `firstChat` web tests that fail today should be fixed or updated as part of this.

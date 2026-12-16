# <Product> design harness

Build pages that look like the <Product> design team made them, without being
a designer.

## Set it up

**Working in the main repo (`<main repo>`)?** The harness is already there.
Open your agent in the repo and go.

**Building a page somewhere else?** Copy these into your project's top level:

```
your-project/
├── CLAUDE.md          Claude Code only reads it from the top level
├── AGENTS.md          same content, for Codex and other agents
├── DESIGN.md
├── .claude/agents/    the design-reviewer agent
└── design-harness/
```

If your agent's browser can't save screenshots as files, install Playwright once:
`npm i -D playwright && npx playwright install chromium`.

## Use it

Describe the page you want:

> Build a sign-up page for our launch event on March 3rd.

The agent will show you a short brief and a section plan before it builds.
Check them: that's where you steer the page. When it's done, you get
screenshots and a review score.

## What's in here

```
process.md               The steps the agent follows for a new page.
patterns/                How the design team lays out sections, with real sizes.
sample-screens/          Shipped pages, desktop and mobile, with notes on what makes them work.
review/                  The rubric and instructions for the independent design review.
spec/                    Brand rules: copy voice, logo, imagery.
styles-and-components/   Tokens, components and a starter page, for projects outside the main repo.
checks/                  Scripts that catch mistakes, plus a review checklist and a screenshot script.
assets/                  Brand images, with an index of what each folder holds.
```

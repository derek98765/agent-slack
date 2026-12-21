# <Product> design harness — agent rules

These rules override your defaults for any UI work in this project.
`CLAUDE.md` and `AGENTS.md` are mirrors. Change both in the same commit.

**If this file still has `<placeholders>`, the harness isn't set up yet.
Follow [SETUP.md](SETUP.md) first.**

## Where to look

| When you need to… | Read |
|---|---|
| Know the system (always, before UI work) | [DESIGN.md](DESIGN.md) |
| Build, redesign or polish a page or section | [design-harness/process.md](design-harness/process.md) |
| Pick a colour, size, space, radius or shadow | [design-harness/tokens.md](design-harness/tokens.md) |
| Pick a component | [design-harness/components.md](design-harness/components.md) |
| Lay out a section | [design-harness/patterns/](design-harness/patterns/README.md) |
| Set widths, gutters, section spacing | [design-harness/layout.md](design-harness/layout.md) |
| Act on "bigger", "more space", "make it pop"… | [design-harness/intent.md](design-harness/intent.md) |
| Write headlines and copy | [design-harness/spec/voice-and-copy.md](design-harness/spec/voice-and-copy.md) |
| Find an image | [design-harness/assets/](design-harness/assets/README.md) |
| See what good looks like | [design-harness/sample-screens/](design-harness/sample-screens/README.md) |
| Find the project's token and component files | [design-harness/project-map.md](design-harness/project-map.md) |

Read only what the task needs.

## When to follow the full process

Follow every step of [process.md](design-harness/process.md) for a new page, a
new section, a redesign, or any request to make a page or section look better
("polish it", "make it pop", "it looks off"). Only a change to one component,
or a copy edit, may skip to steps 5–6. Not sure? Follow every step.

## Where the tokens and components are

<!-- Keep the rows that apply. Delete the rest. -->

| You are working… | Use |
|---|---|
| In `<main repo>` | Its own tokens `<path>` and components `<path>`. Don't copy them. |
| On a static page outside it | `design-harness/styles-and-components/html/starter.html` |
| On a React app outside it | `design-harness/styles-and-components/react/` |

## Non-negotiables

<!-- 5–10 rules that break most often in this project. Say what to do, not just what not to do. -->

1. **Never hardcode a colour, size, radius or shadow.** Use the tokens in `<tokens file>`.
2. **Reuse components.** Don't build a one-off button, card or input.
3. **One primary action per view.** <Which colour it is, and what the other actions look like.>
4. **Spacing only from the scale:** `<values>`. Round down.
5. **Change sizes by steps.** "Bigger" is the next step on the scale, never a new value.
6. **Never leave a placeholder where an image belongs.** If nothing in `assets/` fits, ask.
7. **Button labels stay on one line.** Stack side-by-side buttons on mobile.
   If a label still doesn't fit at 390px, propose shorter wording.
8. **Inputs are at least 16px on mobile**, so iOS doesn't zoom in.

## Before you say you're done

Run these on the files you changed and fix what they report:

```bash
node design-harness/checks/check-hardcoded.mjs <changed> --tokens <tokens file>
node design-harness/checks/check-spacing.mjs <changed> --tokens <tokens file>
node design-harness/checks/check-button-text.mjs <changed>
node design-harness/checks/check-brand.mjs <changed>
node design-harness/checks/check-doc-refs.mjs <changed> --css <tokens file> [<other css>] --class-pattern '<your class suffix, e.g. -v2$>'
```

`check-brand` catches breaks of DESIGN.md's rules that a token check can't see (the
accent on a headline, all-caps headlines, two primary actions, deprecated tokens, AI-default
indigo). Errors fail; warnings mean "look at this".

Then walk [design-harness/checks/review-checklist.md](design-harness/checks/review-checklist.md).
For anything the full process covers, finish steps 7–9: screenshots saved as
files in `screenshots/`, then the independent review.

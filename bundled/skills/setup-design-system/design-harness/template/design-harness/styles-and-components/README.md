# Styles and components

Copies of the main repo's design system, for pages built **outside** it.
Teammates working inside the main repo use the repo's own files instead.

| File | What it is | Edit here? |
|---|---|---|
| `tokens.css` | The main repo's tokens file, copied as-is | No. Change the main repo and sync. |
| `react/` | The main repo's components, with imports pointed at `react/shims/` | No. Change the main repo and sync. |
| `harness.css` | Styles only the harness needs (e.g. marketing buttons that live in a page file in the main repo) | Yes |
| `html/starter.html` | Setup for a single-file HTML page: font, Tailwind wired to the tokens, an empty page | Yes |
| `style-guide.html` | A snapshot of the main repo's style guide page | No. Re-capture it. |

**Never put harness-owned styles in `tokens.css`.** The next sync overwrites it.

After every sync, run the doc check so the docs don't name anything that's gone:

```bash
node design-harness/checks/check-doc-refs.mjs CLAUDE.md DESIGN.md design-harness \
  --css design-harness/styles-and-components/tokens.css design-harness/styles-and-components/harness.css
```

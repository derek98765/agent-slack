# Token guide

Look up a token by **what you want**, not by what it looks like. If two tokens
seem to fit, take the one whose name matches the role.

## How tokens are named

Two layers. Use only the second one in pages and components.

1. **Scale:** raw values, named by step: `--gray-600`, `--brand-500`, `--space-5`.
   Only the tokens file uses these.
2. **Roles:** named by job: `--text-body`, `--bg-surface`, `--action-primary-bg`.
   They point at a scale step.

Role names follow `--{what}-{role}[-{variant}][-{state}]`:

| Part | Examples |
|---|---|
| what | `text`, `bg`, `border`, `icon`, `action`, `focus`, `elev`, `radius` |
| role | `title`, `body`, `muted`, `page`, `surface`, `primary`, `danger` |
| variant | `strong`, `soft`, `inverse`, `on-brand` |
| state | `hover`, `active`, `selected`, `disabled` |

A new token gets a role name like `--text-danger`, never a name built from
a colour or a hex value. Add it next to its family and give it a line here.

## I want… → use

<!-- Fill in for the project. One row per real decision an agent makes. -->

| I want… | Token |
|---|---|
| Page background | `--bg-page` |
| Card or panel background | `--bg-surface` |
| Headline text | `--text-title` |
| Body text | `--text-body` |
| Secondary text, captions | `--text-muted` |
| Text on a brand-coloured fill | `--text-on-brand` |
| The page's main action | `--action-primary-bg`, `--action-primary-text` |
| Other actions | `--action-secondary-*` |
| Selected item (tab, option) | `--selected-*` |
| Divider, field edge | `--border`, `--border-strong` |
| Error / success / warning | `--danger`, `--success`, `--warning` (+ `-soft` for the fill) |
| Resting card shadow | `--elev-1` |

## Ladders

Each list is ordered smallest to largest. "One step bigger" means the next item.

| Property | Steps |
|---|---|
| Type | `text-body-xs` → `text-body-sm` → `text-body-md` → `text-body-lg` → `text-h4` → `text-h3` → `text-h2` → `text-h1` → `text-display` |
| Spacing | `<the project's scale>` |
| Radius | `--r-sm` → `--r-md` → `--r-lg` → `--r-pill` |
| Elevation | `--elev-1` → `--elev-2` → `--elev-3` |
| Button size | `sm` → `md` → `lg` |

## Naming problems in this project

<!-- Tokens whose names don't say their role. Use the mapping above for them; fix the names upstream when there's time. -->

| Token | Problem | Use it for |
|---|---|---|

## Deprecated tokens

<!-- Old tokens still defined for existing pages. Name them here, or keep them in an
     appendix at the end of the tokens file and set DEPRECATED_AFTER in
     checks/check-brand.mjs, which then warns whenever a page uses one. -->

| Token | Use instead |
|---|---|

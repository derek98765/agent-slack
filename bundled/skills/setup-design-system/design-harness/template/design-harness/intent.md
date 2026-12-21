# Reading the user's request

People describe design changes in loose words. Turn each one into a move on
the design system, never into a new value.

## The rule

- **Move along a ladder** in [tokens.md](tokens.md#ladders). "Bigger" means the
  next step up, not "a few pixels more".
- **One step by default.** "A bit" or "slightly" = one step. "Much" = two steps,
  at most.
- **Say what you did:** "Headline `text-h3` → `text-h2`."
- **At the end of a ladder?** Say so and suggest another way (weight,
  position, space). Don't invent a value.
- **Not sure which element they mean?** Ask, and name the two likeliest.

## Common requests

| They say | Do | Don't |
|---|---|---|
| Bigger / smaller (text) | Type one step up or down | Set a px size |
| Bigger / smaller (button) | Button size one step | Change its padding |
| More space / breathing room | Gap between groups one step up | Change the space inside a group |
| Tighter / more compact | Gap one step down; consider a denser pattern | Go below the smallest step |
| Rounder / sharper | Radius one step | Make a new radius |
| Bolder | The next weight in use (e.g. 700 → 800) | A weight the system doesn't use |
| Darker / lighter (text) | The next text role (`muted` → `body` → `title`) | Pick a hex |
| Make it pop / stand out | Raise hierarchy: size, weight, position or more space around it. Colour last, and only a role colour. | Add a new colour, a glow or a gradient |
| More important / the main thing | Make it the view's primary action, and demote the old one | Have two primaries |
| Cleaner / less busy | Remove things: borders, badges, icons, extra text. Then add space. | Shrink everything |
| Make it more modern / premium / fun | Ask for an example they like. Map it to patterns and tokens. | Restyle from your own taste |
| Like the homepage / like page X | Reuse that page's patterns and components | Copy its values by hand |
| Move it up / down | Change the order. Keep the spacing levels. | Nudge with margins |
| Brand colour here | Only if it's the primary action, selection or status | Use the brand colour as decoration |

## When the request breaks a rule

Do what they asked only if it doesn't break DESIGN.md. If it does, say which
rule and offer the closest version that fits. Example: "Two orange buttons
breaks the one-primary-action rule. I've made the second one secondary. Want
it orange anyway?"

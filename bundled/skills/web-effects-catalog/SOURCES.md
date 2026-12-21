# Source and adaptation

- Upstream: https://github.com/yangxu128/Motion.Lab/tree/fbfda036aadbc1b46547bce8a7a57ec12bf73485
- Commit: `fbfda036aadbc1b46547bce8a7a57ec12bf73485`
- License: MIT; see LICENSE.

## Open Design changes

- The upstream README declares MIT; this checkout has no separate LICENSE file. Preserved the declaration URL and contributor attribution in LICENSE.
- Adapted the workflow from lib/skill.ts; exported all 160 records from data/effects.ts into an index and four category references. IDs, descriptions, parameters and HTML/CSS/JS snippets retain upstream values.
- Split the generated monolithic skill into lazily read files; added host, lifecycle, dependency and accessibility guidance.
- Omitted the Next.js application, preview React components, site assets and public hosting assumptions.

## opstack changes

- Renamed `web-effects-catalog` and made it an extension of `animate-web`: its SKILL.md tells agents to run
  animate-web's gate and rebuild each example by animate-web's rules (easing, duration, reduced motion), and to leave UI
  component motion to animate-web.
- Open Design host notes removed; SKILL.md, the index and the four category files translated to English. Effect ids,
  parameter keys and code are unchanged; only parameter labels, descriptions and six pieces of demo text were translated.
- Open Design's Apache-2.0 licence for its packaging is kept as `LICENSE-open-design`.

# Third-party content in the bundled skills

The skills in `skills/` are copied from opstack by `npm run bundle-opstack`. Most are the owner's own. These parts
come from others:

| What | Source | Licence | Licence file |
|---|---|---|---|
| `skills/taste-skill` (its SKILL.md, references, scripts, library and asset kit) | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT, (c) 2026 Leonxlnx | `skills/taste-skill/LICENSE` |
| taste-skill's photo library, `assets/photos` (413 photos) | Unsplash, Wikimedia Commons, Flickr and others, per photo | Unsplash License 274, CC0 53, CC BY-SA 4.0 39, CC BY 2.0 22, CC BY-SA 3.0 12, CC BY-SA 2.0 6, CC BY 4.0 2, CC BY-SA 3.0 AT 2, CC BY 3.0 1, Public Domain Mark 2 | Author, licence and link per photo in `assets/photos/photos.json` |
| taste-skill's demo and layout photos (`assets/layout/img`, `assets/scenes/_demo`, `assets/moments/_demo`) | As above | Unsplash License, CC0, CC BY 2.0/4.0, CC BY-SA 3.0/4.0 | `credits.json` in each folder |
| taste-skill's icons (`assets/icons`, `assets/ui/icons`) | simple-icons, lucide, vscode-icons, gilbarbara/logos and others | CC0-1.0 491, ISC 432, MIT 35. Brand logos stay their owners' trademarks | `icons-credits.json` in each folder |
| `skills/capture-task-screenshots` | Adapted from [MengTo/Skills](https://github.com/MengTo/Skills) (workflow-progress-screenshots) | MIT, (c) 2026 Meng To | `licenses/MengTo-Skills-LICENSE.txt` |
| `skills/hyperframes`, `skills/hyperframes-cli` | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) at a81aca2, without the automatic usage note and feedback reports | Apache-2.0, HeyGen | `LICENSE` in each folder |
| `skills/ui-design/references/forms.md`, `states.md`, `accessibility.md`; `references/ux-laws.md` | Adapted from Open Design's `craft/form-validation.md`, `craft/state-coverage.md`, `craft/accessibility-baseline.md` and `craft/laws-of-ux.md`, themselves from [referodesign/refero_skill](https://github.com/referodesign/refero_skill) | MIT, (c) 2026 Refero; Apache-2.0, nexu-io | `skills/ui-design/licenses/`, `references/licenses/` |
| `skills/web-effects-catalog` | [yangxu128/Motion.Lab](https://github.com/yangxu128/Motion.Lab) at fbfda03, via Open Design's `motion-lab` skill: renamed, translated to English, scoped as an extension of animate-web | MIT, yangxu128 and Motion.Lab contributors (effects); Apache-2.0, nexu-io (packaging) | `skills/web-effects-catalog/LICENSE`, `LICENSE-open-design` |
| `skills/direct-motion-video` | Adapted from Open Design's `motion-design` ([nexu-io/open-design](https://github.com/nexu-io/open-design) at a23b2a3): renamed, production steps moved onto hyperframes | Apache-2.0, nexu-io | `skills/direct-motion-video/LICENSE` |
| `skills/animate-web`, `skills/animate-native-app`, `skills/polish-animations`, `skills/review-animations` | [emilkowalski/skills](https://github.com/emilkowalski/skills) (`animate`, `animate-expo`, `improve-animations`, `review-animations`), renamed; polish-animations' SKILL.md rewritten | MIT, (c) 2026 Emil Kowalski | `LICENSE` in each folder |

**Origin not recorded (check before sharing Agent Slack):** `polish-ui`, `audit-ai-design-slop` (its catalog draws on
the Impeccable slop catalog, DesignCode and Meng To's skills) and `liquid-glass`. opstack has no licence file or source
for them.

CC BY and CC BY-SA photos need their credit wherever they're shown; taste-skill's `photos.mjs credits` writes the
footer line for a page.

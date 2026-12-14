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

**Origin not recorded (check before sharing Agent Slack):** `animate-web` and `animate-native-app` (they say their
knowledge comes from Emil Kowalski's animation philosophy), `polish-ui`, `polish-animations`, `audit-ai-design-slop`
(its catalog draws on the Impeccable slop catalog, DesignCode and Meng To's skills) and `liquid-glass`. opstack has
no licence file or source for them.

CC BY and CC BY-SA photos need their credit wherever they're shown; taste-skill's `photos.mjs credits` writes the
footer line for a page.

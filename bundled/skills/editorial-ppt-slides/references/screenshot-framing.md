# Screenshot framing rules

Use this to turn the user's product screenshots, web page screenshots, code screenshots and design-file screenshots into image assets that fit the template's ratios. The goal is CleanShot X-style "screenshot centred + background fill + consistent ratio", not having GPT-M 2.0 redraw the screenshot by default.

## Priorities

1. **Programmatic fitting first**: when the screenshot's content, text and UI details must stay faithful, do not redraw it; create a canvas at the target ratio and scale the original screenshot proportionally into it.
2. **GPT-M 2.0 only for restructuring**: use "screenshot redesign / UI scene image" only when the original is too long, too narrow, too messy, or needs a UI scene or a conceptual treatment.
3. **Template slot first**: decide the slide layout and the image slot's ratio first, then decide the screenshot-fitting parameters.

## Ask before starting

In Step 1 of the main workflow, whenever the user might provide screenshots, first clarify:

- Which folder are the screenshots in? Do they include web pages, apps, code, dashboards, design files or old PPT slides?
- Should this batch get **faithful display**, **consistent framing**, a **redesign into UI scene images**, or a mix?
- Which slots will they finally go in: a 21:9 top image, a 16:10 main image, a 4:3 side image, a 1:1 square image, or a multi-image grid?
- Must all text and data be kept? Is there sensitive information to hide, such as account names, avatars or project names?
- Should the composition be centred, top-left, bottom-right, or decided automatically from the slide content?

In Claude Code, use Ask Question / `ask_question` for these clarifications; in Codex, ask in plain conversation and do not call Ask Question.

## Processing pipeline

1. **Match the layout first**: choose the template layout from the content and settle the screenshot slot's size and ratio.
2. **Then choose the treatment**:
   - Must stay faithful: programmatic fitting, no redrawing of the screenshot.
   - Consistent look but unchanged content: programmatic fitting + theme background.
   - Original unusable or a concept needs explaining: only then go to a GPT-M 2.0 screenshot redesign.
3. **Then choose the background**: prefer the built-in background assets; do not improvise a new style for each screenshot.
4. **Finally composite the screenshot**: create a canvas at the target ratio, cover it fully with the background, then scale the screenshot proportionally and place it according to `padding` and `alignment`.

By default, do not crop away any screenshot content. Use cover cropping only when the screenshot has already been regenerated for the target slot, or when the user explicitly allows cropping.

## Semantic parameters

Before processing each screenshot, settle these 7 parameters:

| Parameter | Options | How to decide |
|---|---|---|
| `ratio` | `21:9` / `16:10` / `16:9` / `4:3` / `1:1` | Follow the template's image slot, not the original screenshot's ratio |
| `background` | `plain` / `gradient` / `wallpaper` / `blurred` / `grid` / `paper` | Follow the current deck's style and theme |
| `padding` | `compact` / `standard` / `spacious` | Ordinary screenshots: standard; text-dense or tall screenshots: spacious; small image groups: compact |
| `inset` | `none` / `subtle` / `balanced` | Use balanced when the screenshot needs to lift off the background; Swiss style mostly uses none/subtle |
| `shadow` | `none` / `soft` / `editorial` | Style A may use soft/editorial; Style B defaults to none |
| `corners` | `square` / `small` / `medium` | Style B: square; Style A: small/medium |
| `alignment` | `center` / `top-left` / `top-right` / `bottom-left` / `bottom-right` | Follow the slide's composition; not always centred |

## Style mapping

### Style A · Magazine style

- Background: `paper` / `blurred` / low-saturation `gradient`
- Texture: paper, ink, film grain, warm white, low contrast
- Screenshot: small rounded corners and a light shadow are fine, but it must not look like a SaaS marketing card
- Background assets: prefer the 16:9 crop-safe WebP for the matching theme under `assets/screenshot-backgrounds/style-a/`, cropped to the slot when compositing the screenshot
- Recommended parameters:

```text
ratio:16:10, background:paper, padding:standard, inset:balanced, shadow:editorial, corners:small, alignment:center
```

### Style B · Swiss International

- Background: `plain` / `grid` / `dot-matrix`
- Colour: only the current anchor colour is allowed, as a very small accent; no large bright colour blocks
- Screenshot: square corners, no shadow, no rounding, a few hairlines or a top accent line
- Background assets: prefer the 16:9 crop-safe WebP for the matching theme colour under `assets/screenshot-backgrounds/style-b/`; use only the current accent, do not mix colours
- Recommended parameters:

```text
ratio:21:9, background:grid, padding:standard, inset:subtle, shadow:none, corners:square, alignment:center
```

## Background strength rules

The screenshot background is a "backdrop", not the hero visual.

- If `alignment` is not settled, the background's centre and all four corners must be quiet; do not put eye-catching colour blocks there.
- If the screenshot will sit in the bottom-right corner, the bottom-right corner must have no strong colour block; the same goes for other positions.
- The Swiss-style anchor colour only appears as faint lines, dot grids or very light geometric fields at `5%-8%` of the visual area; do not generate bright blue bars, large colour blocks or neon gradients.
- The background must have no text, logos, icons, people, devices, borders, obvious subject or directional composition.
- The background must be crop-safe: cropped to `21:9`, `16:10`, `4:3` or `1:1`, it must show no sign of "having been cropped".

## Built-in theme background assets

This skill already ships a set of backgrounds pre-generated with GPT-M 2.0. When processing screenshots, **prefer these assets**; do not call GPT-M 2.0 on the fly to regenerate backgrounds. Generate a new background only when the user explicitly asks for a new style, the theme is missing, or the background clearly does not suit the content.

The background image is then reused programmatically for every screenshot. Do not draw the background as a single slide: the background image must contain no headline, footer, border, logo, people or obvious subject.

### Style A · 5 theme backgrounds

| Theme | Built-in asset | Background description |
|---|---|---|
| Monocle Classic | `assets/screenshot-backgrounds/style-a/monocle-classic.webp` | Black, white and grey paper texture, soft shadows, fine grain |
| Indigo Porcelain | `assets/screenshot-backgrounds/style-a/indigo-porcelain.webp` | Low-saturation indigo ink, paper-like gradient, light noise |
| Forest Ink | `assets/screenshot-backgrounds/style-a/forest-ink.webp` | Blurred plant shadows, low-saturation green, paper grain |
| Kraft Paper | `assets/screenshot-backgrounds/style-a/kraft-paper.webp` | Warm paper colour, faint ink shadows, vintage print grain |
| Dune | `assets/screenshot-backgrounds/style-a/dune.webp` | Soft sand/grey gradient, low contrast, quiet white space |

### Style B · 4 theme backgrounds

| Theme colour | Built-in asset | Background description |
|---|---|---|
| IKB Blue | `assets/screenshot-backgrounds/style-b/ikb-dot-gradient.webp` | Dot grid + low-contrast blue gradient; avoids large bright blue blocks |
| Lemon Yellow | `assets/screenshot-backgrounds/style-b/lemon-grid.webp` | Plain grid + sparse dot grid; yellow only as low-opacity thin lines/dots |
| Lemon Green | `assets/screenshot-backgrounds/style-b/lemon-green-dot-shadow.webp` | Dot grid + shadow field; green only as a slight glow |
| Safety Orange | `assets/screenshot-backgrounds/style-b/safety-orange-halftone.webp` | Modular halftone dot grid + dark shadows; orange kept to a small share |

The built-in backgrounds are all 16:9 WebP at around 1920×1080. When compositing programmatically, first cover the target canvas with the background, then crop to screenshot slots such as `21:9` / `16:10` / `4:3` / `1:1`. The background's four corners must be quiet, because the screenshot may be centred, top-left, bottom-right, or cropped to different sizes.

## Choosing by screenshot type

| Source material | Recommended treatment |
|---|---|
| Ordinary web page / app / desktop screenshot | Programmatic fitting to the target ratio |
| Product UI details matter | Programmatic fitting with `fit-contain`; no redrawing |
| Long web page screenshot | Crop the key area, or split it into 2-3 panels of the same size |
| Very narrow / very tall screenshot | First try `spacious + side alignment`; restructure only if it is still too small |
| Code screenshot | Style A: paper-like background; Style B: light grid background; the text must be readable |
| UI scene image for explaining a concept | May be redesigned with GPT-M 2.0 |

## Prompts for generating background images

Use this section only when a new background asset is needed. For routine screenshot framing, do not generate backgrounds on the fly; use the built-in assets above.

### Style A background

```text
16:9 crop-safe screenshot background for an editorial magazine / e-ink PPT system. Warm off-white paper texture, subtle ink wash, fine film grain, low contrast, quiet center and quiet corners, no text, no logo, no objects, no border, no focal subject. Suitable for cropping to 21:9, 16:10, 4:3, or 1:1.
```

### Style B background

```text
16:9 crop-safe screenshot background for a Swiss International Style PPT system. Pure off-white base, ultra-subtle 16-column grid and sparse dot matrix, one accent color only: [theme color], used at very low opacity as thin lines or tiny dots, no large bright color blocks. Quiet center and quiet corners, no text, no logo, no objects, no border, no focal subject. Suitable for cropping to 21:9, 16:10, 4:3, or 1:1.
```

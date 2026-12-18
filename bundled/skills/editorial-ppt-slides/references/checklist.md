# Quality checklist

This checklist comes from the real iterations of the "One-Person Company" talk deck. Every item is a lesson learned from a pitfall, sorted by importance.

Read it all the way through before generating a deck; after generating, self-check item by item.

---

## 🔴 P0 · Mistakes you must never make

### 0-S. Swiss locked mode: content slides must come from the original 22P

**Symptom**: the colours and fonts look Swiss, but the headline drifts to the middle, images are off the grid, and the slide structure has nothing in common with the original 22P.

**Root cause**: during generation, Swiss was treated as a style pack and freely combined into new P23/P24/hand-drawn SVG slides, instead of choosing from the 22 registered layouts of the original reference deck.

**What to do**:
- Read `references/swiss-layout-lock.md` first
- Content slides may only use `S01-S22`; a new cover/closing slide may only use `SWISS-COVER-ASCII` / `SWISS-CLOSING-ASCII`
- Every `<section class="slide">` must have `data-layout="Sxx"`
- After generating, you must run:

```bash
node <SKILL_ROOT>/scripts/validate-swiss-deck.mjs path/to/index.html
```

**The validator blocks**:
- Unregistered layouts / missing `data-layout`
- P23/P24 experimental structures
- Visible text written inside SVG
- S22 images not bound to `s22-hero-21x9`
- S22 photos using `object-position:top center`

### 0-S-2. Swiss top headline defaults to top-left, not centred

**Symptom**: the top headline (in a Chinese deck, the Chinese headline) sits in the middle of the slide, like a home-made poster, no longer like the original deck.

**What to do**:
- Apart from statement/split layouts such as `S03/S09/S10`, the top headline must sit on the original template's top-left content axis.
- Do not put the small heading in the left column and the big headline in a wide right column; that makes the headline look centred.
- If you need two columns of headline + explanation, you must copy the skeleton of the original `S11` or `S17`; do not hand-write `4fr 8fr`.

### 0-S-3. Swiss map slides must use the S08 Map Component

**Symptom**: place/history content only gets a simple SVG map, with no real points, relationship cards or zoom/drag controls, or the mouse wheel triggers deck paging.

**What to do**:
- Use `data-layout="S08"`.
- Read `references/swiss-map-component.md` first.
- The map component on the right must include marker points, connecting lines, place cards, and `+` / `-` / `DRAG` controls.
- Disable scroll zoom and drag pan by default; allow dragging only after the user clicks `DRAG`.
- You must keep a static fallback, so the slide is still readable if the map CDN or tiles fail.

**Check**:
- `grep -n "data-map-ctrl" index.html`
- `grep -n "maplibregl.Map" index.html`
- Test in the browser: `+` zooms in, and `DRAG` toggles to `DRAG ON`

### 0-S-4. Swiss presentation text must never be too small to read + the weight scale must be followed

**Symptom**: the Swiss-style slide structure is fine overall, but captions, explanations, timelines, KPI notes and small card text are unreadable when projected; or 16px small text uses weight 300 and ends up both small and thin.

**What to do (minimum sizes)**:
- Body paragraphs / main explanations ≥ `18px`
- Card descriptions / lists / timeline notes / captions / figure notes ≥ `16px`
- meta / kicker / mono labels / chart labels ≥ `14px`
- When content overflows, first cut the text, split the slide or switch to another Sxx layout; do not force it in with 10/11/12/13px text.

**What to do (weight scale ⭐)**:
Swiss style holds to "the bigger, the thinner; the smaller, the bolder": size and weight must form an inverse scale:
- ≥ 8vw → weight **200** (ExtraLight)
- 4-7.9vw → weight **200-300**
- 1.8-3.9vw → weight **300-400**
- 1-1.7vw / 16-20px → weight **400-500**
- 13-15px → weight **500-600**
- On the same slide, a smaller element's weight must be ≥ a larger element's weight.
- **Small text around 16px must never use weight 300** (too thin to read); the minimum is 400, 500 is recommended.
- For emphasised words inside a cover / IKB reversed-out headline, use `italic + weight 300`, not the accent colour.

**Check**:
- `rg -n "font-size:(10px|11px|12px|13px)|max\\((9|10|11|12|13)px" index.html`
- `rg -n "font-weight:(300)" index.html | rg -v "min\(|h-xl|h-hero|h-statement|num-mega|kpi-thin|name-mega|8vw|9vw|1[1-9]vw|cover-|\.multi"`: checks whether weight 300 has landed on small text
- View in the browser at 100% zoom: bottom notes, captions, timeline labels and card descriptions must still be readable at a glance.

### 0-A. Swiss-style canvas alignment rules (check on every slide · the most common pitfall)

**Symptom**: the chrome-min header and the bottom footer both sit on the 5vw edge line, but the middle area is indented further, so left and right edges don't line up.

**Root cause**: `.canvas-card` already has `padding:5.6vh 5vw 4.4vh`. If the main area adds `padding:5vh 5vw 4vh` again, the horizontal padding becomes `5vw + 5vw = 10vw`, and the main area is indented 5vw more than chrome-min.

**What to do**:
- The main-area layer gets `padding:0`; use only grid `gap` for vertical spacing
- The space between chrome-min and the main area comes from `.chrome-min{margin-bottom:48px}`; **do not** stack `margin-top` / `padding-top` on top of the main area
- Exception for split mode: `.slide.split .canvas-card{padding:0}`, and the two `.half` elements set their own `padding:5.6vh 3.6vw 4.4vh`

```html
<!-- ❌ Wrong: the main area is indented an extra 5vw, so left and right edges don't line up -->
<div class="canvas-card">
  <div class="chrome-min">...</div>
  <div style="flex:1;padding:5vh 5vw 4vh;...">Main content</div>
</div>
<!-- ✅ Right -->
<div class="canvas-card">
  <div class="chrome-min">...</div>
  <div style="flex:1;padding:0;display:grid;grid-template-rows:auto 1fr auto;gap:3vh">Main content</div>
</div>
```

**Self-check command**: `grep "padding:.*5vw" index.html`; if it hits `padding:Xvh 5vw Yvh` on a direct child of canvas-card, it is wrong (.half / decoration layers excepted).

### 0-B. Swiss-style head area: the kicker must sit "above" the headline (not side by side)

**Symptom**: the small heading (`.t-meta` / `.t-cat`) and the headline are squeezed onto the same row, a clump of small text on the left and a clump of big text on the right, and the head loses its hierarchy.

**Root cause**: `grid-template-columns:auto 1fr` squashes two elements that should stack vertically into two side-by-side columns.

**What to do**:
```html
<!-- ❌ Wrong -->
<div data-anim="head" style="display:grid;grid-template-columns:auto 1fr;gap:3vw;align-items:end">
  <div class="t-meta">METHODOLOGY · 03</div>
  <h2 class="h-xl-zh">Why N+1</h2>
</div>
<!-- ✅ Right -->
<div data-anim="head" style="display:flex;flex-direction:column;gap:1.4vh">
  <div class="t-meta">METHODOLOGY · 03</div>
  <h2 class="h-xl-zh">Why N+1</h2>
</div>
```

Exception: when one head row carries both "left: kicker + headline (stacked themselves)" and "right: a small footnote", the outer layer may use `display:grid;grid-template-columns:1fr auto`, but the **inner** layer must still stay a flex column.

### 0-B-2. Swiss-style cover / closing slide default: full-screen IKB + ASCII breathing field + white weight 200 (mandatory)

**Symptom**: the cover uses a `slide light` white background + black text + a huge "01", while the chrome corner label already says `01 / 07`, so two "01"s appear on screen, a visual repeat; the white background is too ordinary and has none of the ceremony of an "opening greeting".

**Root cause**: the old layouts-swiss.md recommended a left ink + right paper spread by default, which in practice easily turned into "white background + big black text + a big number", losing the opening impact of IKB as the signature colour.

**What to do** (must hold for Swiss style):
- **The cover must be `<section class="slide accent">`** (full-screen IKB), not `slide.light` and not `slide.dark`; insert `<canvas class="ascii-bg">` as the **first child** inside `.canvas-card` (the ASCII character breathing field, activated automatically by the IIFE built into the template)
- **Do not add a big number such as "01"**: `.chrome-min` already shows `01 / N`, so a giant "01" on the cover is a tautology; delete it
- **Emphasised words must be italic**: `font-style:italic;font-weight:300`; using `color:var(--accent)` is **forbidden**: IKB blue on IKB blue makes the emphasis invisible to the eye
- **The closing slide must be `slide.split`**, two half-screens: the left half `.half.b-accent` + ASCII canvas (closing the colour loop with the cover), the right half on a white paper background with 3 takeaways; colour **takeaway 03** with `var(--accent)` to complete the colour loop of "open in full IKB ↔ close in half IKB"
- The ASCII canvas already has `mix-blend-mode:screen;opacity:.92` preset in the template's `<style>`; do not touch these values
- Double constraint for the cover/closing headline size: `min(11.6vw,19vh)` ~ `min(8vw,14vh)` (follow the Y ≥ X × 1.6 rule)

**Self-check commands**:
- `grep -c "ascii-bg" index.html`: cover + closing slide should give ≥ 2 hits (one canvas each)
- `grep -E '"slide accent"' index.html | head -1`: the cover should be `slide accent`, not `slide light`
- `grep "color:var(--accent)" index.html`: if a hit line also contains `font-style:italic`, that is a danger sign (blue on blue); change it to italic only, no accent; the only legitimate use of `var(--accent)` is the closing slide's "takeaway 03" (where the background is white)
- By eye: open the page and check the cover for a big number such as "01"; if there is one, delete it

### 0-C. Swiss-style double constraint for large text: in `min(Xvw, Yvh)`, Y ≥ X × 1.6

**Symptom**: opened on a standard 16:9 screen (MacBook 13/14/16, common monitors), the headline is noticeably smaller than expected and the whole slide looks empty or shrunken.

**Root cause**: 1vw : 1vh ≈ 1.78. If you write `min(7vw, 10vh)`, on a 16:9 screen 7vw = 12.46vh, which is capped at 10vh, so the size shrinks by 20%.

**What to do**: quick reference for recommended values
| Use | Recommended |
|---|---|
| h-hero giant-text statement | `min(11.6vw, 19vh)` |
| h-xl section heading | `min(7vw, 12vh)` ~ `min(7.4vw, 13vh)` |
| Large KPI number | `min(8.4vw, 14vh)` |
| Medium number / index number | `min(4.6vw, 8.5vh)` ~ `min(5.6vw, 10vh)` |
| Subheading | `min(7.6vw, 13vh)` |

**Self-check command**: `grep -E "font-size:min\([0-9.]+vw,\s*[0-9.]+vh\)" index.html`; look over every X/Y it hits and raise any with Y/X < 1.6.

### 0-D. Swiss-style image/text mix: square corners, equal heights, evidence only

**Symptom**: images look like ordinary PPT illustrations, with rounded corners, shadows and mixed ratios; several screenshots have different heights, or GPT-M 2.0 images come with their own titles/footers that duplicate the slide chrome.

**Root cause**: in Swiss style, images are not decoration but evidence blocks inside the grid. If you don't choose the original layout and image slot first, you end up forcing arbitrary images into the slide.

**What to do**:
- Choose the layout first: one large image + KPI uses `S22`; several images adapt the original `S15/S16` grid skeleton
- S22 generated images are fixed at `21:9`, with `data-image-slot="s22-hero-21x9"` on the `<img>`
- Photos default to `object-position:center 35%` or `center center`; do not use `top center`, which cuts off faces
- Image containers use only `.frame-img`; **no** `border-radius` / `box-shadow`
- If a UI image / infographic / flowchart is the user's original screenshot or a text-dense image, use `.fit-contain`; if it has been regenerated for the slot, it must fill the container with the matching ratio class, e.g. `.frame-img.r-21x9`; do not shrink it again with a fixed short height
- Images in the same group must share the same slot, ratio and height; do not mix
- For the user's original screenshots, read `references/screenshot-framing.md` first: prefer the built-in theme backgrounds in `assets/screenshot-backgrounds/` + programmatic scaling/padding/alignment; do not redraw screenshot content just to unify ratios
- Screenshot backgrounds must follow the current theme colour and be croppable to `21:9` / `16:10` / `4:3` / `1:1`; the background must have no title, footer, border, logo, people or obvious subject
- GPT-M 2.0 prompts must state: Swiss Style, a single accent, square corners, no gradients/shadows/rounded corners, no headers, footers, titles or corner labels

**Self-check commands**:
- `grep -E "frame-img.*border-radius|box-shadow" index.html`: delete anything it hits
- `grep -n "data-image-slot" index.html`: every local image should declare a slot
- By eye: if an image has its own big title, slide number, footer or corner label, prefer regenerating it; do not try to rescue it by cropping on the slide
- By eye: the background outside a screenshot should be a quiet backdrop, never more eye-catching than the screenshot itself; Swiss-style screenshots must not have rounded corners or drop shadows

### 0-D-2. Swiss-style bottom page-navigation safe area: the lowest point must not touch the nav

**Symptom**: image captions, footnotes, labels under a timeline or bottom KPIs are covered by the small page-navigation squares, or visually sit too close to them.

**Root cause**: `#nav` is fixed at `bottom:2vh`. If the main content is pushed to the bottom with `align-self:end` / `align-items:end` / `margin-top:auto`, its lowest point enters the page-navigation area.

**What to do**:
- Leave at least `3vh` of breathing room between the lowest edge of the main content and the bottom page navigation
- When an image/text slide needs bottom alignment, first limit the image height, then add `.nav-safe-bottom` / `.nav-safe-bottom-tight` to the main container
- When other slides need to sit at the bottom, add `.nav-safe-bottom` or `.nav-safe-bottom-tight` to the main container
- Do not hand-write `bottom:2vh` / `bottom:0` to place explanatory text; it fights the nav for space

**Self-check**:
- Visual: go to the slide and check that the last caption/label line sits clearly above the page navigation
- Code: `grep -E "align-items:end|align-self:end|bottom:0|bottom:2vh|margin-top:auto" index.html`; for each hit, confirm it has a nav safe zone

---

### 0-E. Swiss template fidelity guard: the original deck is the golden source

**Symptom**: the generated slides look Swiss, but their actual weights, spacing, timelines and card density don't match the original reference deck; the more you iterate, the further they drift from the reference.

**Root cause**: new image layouts or experimental structures were written as global style changes, or base classes of the original were changed by accident, e.g. the weight of `.h-hero` / `.h-xl`, the column width of `.tl-node`, or the spacing of `.duo-compare`.

**What to do**:
- The original reference file `/Users/guohao/Documents/op7418的仓库/项目/Thin-Harness-Fat-Skills/ppt/index.html` is the golden source for the Swiss theme, but go by **how the real slides use it**, not only by unused CSS helpers
- The original slides use `font-weight:200` for most big headlines and `300` for emphasised words/numbers; `.h-hero` / `.h-xl` / `.h-hero-zh` / `.h-xl-zh` must keep light weights in this template; do not restore them to 800/900
- Apart from the new cover/closing ASCII mechanism, the S22 image slot fix, the horizontal timeline label centring fix, and correcting the headline helpers to their actual light weights, do not change the original base CSS/JS recipes
- New image capabilities must be bound to the original S22/S15/S16 slots; do not invent new content-slide structures
- If you need to change `assets/template-swiss.html`, compare against the original reference first; the only acceptable differences are the ASCII classes, the S22 image positioning classes, the light-weight headline helpers, and known animation fixes

**Self-check commands**:
- Run `compare-swiss-base.mjs` in this test's directory and confirm the output shows `missing in template: 0`
- Compare by eye with the same kind of slide in the original deck: headline weight, chrome-min position, timeline dot/label and card density must match

### 0-F. Visual + code double check: don't only read the HTML

**Symptom**: the class names in the code look right, but the actual slide is crowded, the image/text relationship is wrong, too many optional components are piled on, or the layout doesn't suit the content.

**What to do**:
- Open the original reference deck, the current template or generated page, and the test deck at the same time, and compare them visually side by side first
- Wait for the entrance animations to settle before taking screenshots or judging; do not mistake a mid-animation state for missing content
- First open the web page and look at each slide visually: headline weight, head spacing, body text density, image alignment, nav safe area
- Then go back to the code and check the structure: does the slide use the right layout, are all required components there, are optional components overused
- When comparing with the original deck, go by what is actually on screen; raw CSS helpers can only assist and cannot replace visual judgement
- Work out where the problem comes from: wrong layout choice / missing required component / overused optional component / spacing and safe-area problem
- General-purpose layouts (S03/S08/S11/S19) can be used often; data-only layouts (S06/S07/S20/S21/S22) must have real data or case studies; structure-only layouts (S14/S15/S17) must have a loop, a matrix or a hierarchy
---

### 0. Class-name check that must pass before generating (most important)

**Symptom**: the skeletons from layouts.md are pasted straight into a new HTML file, and all the styling is lost: headlines become sans-serif, big-numbers slides show text as small as body text, multi-step pipelines collapse into a blob, and images pile up at the bottom of the browser.

**Root cause**: if the current template's `<style>` has no definitions for these classes, the browser falls back to default styles.

**What to do**:
- **Before generating the deck, you must first `Read` the template for the current style**: Style A reads `assets/template.html`, Style B reads `assets/template-swiss.html`; confirm every class used in the layouts is defined
- The classes most often missed: `h-hero / h-xl / h-sub / h-md / lead / meta-row / stat-card / stat-label / stat-nb / stat-unit / stat-note / pipeline-section / pipeline-label / pipeline / step / step-nb / step-title / step-desc / grid-2-7-5 / grid-2-6-6 / grid-2-8-4 / grid-3-3 / frame / img-cap / callout-src`
- If a class really is missing, **add it to the template's `<style>`**; do not rewrite it inline on every slide
- After generating, open the browser; if you see "the headline is sans-serif" or "the pipeline steps are squeezed onto one line", it is almost 100% this problem

### 1. Do not use emoji as icons

**Symptom**: using emoji (🎯 💡 ✅) in a Chinese-style magazine look instantly ruins the tone.

**What to do**: use the Lucide icon library, loaded from the CDN:

```html
<script src="https://unpkg.com/lucide@latest/dist/umd/lucide.min.js"></script>
...
<i data-lucide="target" class="ico-md"></i>
...
<script>lucide.createIcons();</script>
```

Common icon names: `target / palette / search-check / compass / share-2 / crown / check-circle / x-circle / plus / arrow-right / grid-2x2 / network`

### 2. Images may only be cropped at the bottom; never crop the left, right or top

**Symptom**: when images are sized with `aspect-ratio`, the grid stacks or cuts off key information (such as the title bar at the top of a screenshot) when the parent container runs short of space.

**What to do**: image containers use a **fixed height + overflow hidden**, and images use `object-fit:cover + object-position:top`:

```html
<figure class="frame-img" style="height:26vh">
  <img src="screenshot.png">
</figure>
```

In the CSS, `.frame-img img` already has `object-position:top` preset, so only the bottom is cropped.

**Never write it like this** (it overflows the container in a grid):

```html
<!-- Bad example -->
<figure class="frame-img" style="aspect-ratio: 16/9">...</figure>
```

**Exception**: a single hero visual (not inside a grid) may use `aspect-ratio + max-height`, because the parent container keeps it in check.

### 2b. Light slides with a dark WebGL = a grey haze (the theme switch didn't take effect)

**Symptom**: every light slide's background looks covered in a grey film; even hero light slides look grey.

**Root cause**: the JS switches the opacity of the two canvases based on the slide's theme. If the whole deck opens on hero dark and nothing can switch the bg to light, body never gets the `light-bg` class, and `canvas#bg-dark` stays on top.

**What to do**:
- The template's `go()` function now infers the theme from `classList` (`light` / `dark`), so **every slide must explicitly carry the `light` or `dark` class**. Do not leave it out, and never use any other custom theme name
- Hero slides use `hero light` / `hero dark`; content slides use `light` / `dark`. Writing just `hero` without a theme is broken
- A deck must have at least one **non-hero light slide**, so body gets the chance to add `light-bg`

### 2b-2. The whole deck is light, with no rhythm

**Symptom**: apart from the `hero dark` cover, every slide defaults to `light`: visually flat, no room to breathe, a sea of white.

**Root cause**: the skeletons in layouts.md all default to `light`; if you just paste skeletons without adjusting the theme, everything ends up light.

**What to do**:
- **Before generating, draw up a "theme rhythm table"**: for each slide write which of `hero dark` / `hero light` / `light` / `dark` it is, agree on it, then write the code
- **Hard rules**: 3 or more slides in a row with the same theme = not allowed; decks of 8 or more slides must have ≥1 `hero dark` + ≥1 `hero light`; the deck must not consist only of `light` content slides: it must have `dark` content slides
- **Choose the theme by layout** (see "Theme rhythm planning" at the top of layouts.md for details):
  - Text-left/image-right (Layout 4), Big Quote (Layout 8), image/text mix (Layout 10) → **alternate `light` / `dark`**
  - Big-numbers slides, Image Grid, Pipeline, comparison slides → `light` (screenshots/numbers/processes need a light background)
  - Cover, question slide → `hero dark`
  - Act dividers → alternate `hero dark` and `hero light`
- **Self-check after generating**: `grep 'class="slide' index.html`, and confirm by eye that the rhythm alternates

### 2c. chrome and kicker must not say the same thing

**Symptom**: the top-left `.chrome` says "Design First · 设计先行" (the same phrase in Chinese), and the same slide's `.kicker` says "Phase 01 · 设计阶段" ("design phase" in Chinese): synonymous translations that reek of AI.

**What to do**:
- **chrome = magazine running header / navigation label**: may be the same across several slides (e.g. "Act II · Workflow", "Data · Result", "lukew.com · 2026.04")
- **kicker = a lead-in line unique to this slide**: short, with a hook, a "small prefix" to the headline (e.g. "BUT", "What one person did.", "The Question")
- One describes the section, the other describes this slide: never translations of each other

### 3. Headline size must not exceed the screen width / character count

**Symptom**: a Chinese headline is set too large (e.g. 13vw), so each line fits only 1 character, and the forced wrapping looks terrible.

**What to do**:
- `h-hero` (largest): 10vw, **and for a Chinese headline, length ≤ 5 characters**
- `h-xl` (second largest): 6vw-7vw
- Break long headlines by hand with `<br>`; do not rely on automatic wrapping
- Add `white-space:nowrap` when needed

**Example**: `我不是程序员。` ("I'm not a programmer.", 6 characters) uses `h-xl` 7.2vw + nowrap, fitting on one line.

### 4. Font roles: serif for headlines, sans-serif for body text

**What to do**:
- Headlines, key quotes, large numbers → **serif** (Noto Serif SC + Playfair Display + Source Serif)
- Body text, descriptions, pipeline step names → **sans-serif** (Noto Sans SC + Inter)
- Metadata, code, labels → **monospace** (IBM Plex Mono + JetBrains Mono)

All fonts are loaded from the Google Fonts CDN, already set up in the template.

### 4b. Do not push images to the bottom with `align-self:end`

**Symptom**: in a text-left/image-right layout, `align-self:end` is added to the `<figure>` to bottom-align the right-column image with the left-column callout. Result:
- If the parent container isn't a grid (e.g. the class isn't defined), `align-self` has no effect at all, and the image drops to the bottom of the document flow, hidden by the browser's bottom bar
- Even in a grid, the image sticks to the bottom of its cell and, on low-resolution screens, is still covered by `.foot` and the `#nav` dots

**What to do**:
- An image/text mix **must use `.frame.grid-2-7-5`** (or `.grid-2-6-6`/`.grid-2-8-4`)
- The right-column `<figure class="frame-img r-16x10">` or `<figure class="frame-img r-4x3">` simply sits at the top naturally
- To make the left-column callout look "bottom-aligned", give the **left column** a flex column + `justify-content:space-between`; leave the right column alone
- If the image is level with the top of the headline but the body text starts below the headline, add `margin-top:7vh` to `9vh` to the image so it aligns with the body content area

### 4c. Do not use an original image's odd ratio

**Symptom**: a ratio copied from the original image, such as `aspect-ratio: 2592/1798`, produces strange gaps or overflow on different screens.

**What to do**: whatever the original ratio, the placeholder always uses a standard ratio: **16/10 / 4/3 / 3/2 / 1/1 / 16/9**. Images automatically get `object-fit:cover + object-position:top`; the top is never cropped, and losing a little at the bottom does no harm.

### 5. Do not add thick borders / shadows to images

**Symptom**: a heavy shadow or black frame added for a "premium feel" instantly turns it into a corporate PPT.

**What to do**: at most 1-4px of subtle rounding + **very faint grain** (already in the template). Do not add `box-shadow`, and do not add `border` (except a very faint 1px grey).

---

## 🟡 P1 · Layout rhythm

### 6. Alternate hero and non-hero slides

**Recommended rhythm** (25-30 slides):
```
Hero Cover → Act Divider (hero) → 3-4 pages non-hero → Act Divider (hero)
→ 4-5 pages non-hero → Hero Question → ... → Hero Close
```

More than 2 hero slides in a row tires people; more than 4 non-hero slides in a row kills the rhythm.

### 7. Alternate big-numbers slides and dense slides

Alternate big-numbers slides (big numbers / hero question) with dense slides (pipeline / image grid), so the audience's eyes don't tire.

### 8. Use the English/Chinese form of each term consistently

**Symptom**: one moment it's "Skills", the next "技能" (Chinese for "skills"), then "薄承载厚技能" (a Chinese rendering of "thin harness, fat skills"): inconsistent across the deck.

**What to do**:
- Prefer the **English word** for terms (Skills / Harness / Pipeline / Workflow); these are familiar in the field
- **Don't force a translation**; forced translations only sound stiff
- Each term has exactly 1 form throughout the deck

### 9. Slide numbers in the bottom chrome must be consistent

Use the format `XX / total slides` (e.g. `05 / 27`). **Do not add a dynamic slide number in the top-right corner** (it duplicates `.chrome`).

### 9b. Animation system: every slide needs data-anim markers

**Symptom**: after generating, the browser shows content just "popping" in on each slide change, with no sense of rhythm: the magazine style is held up by layout alone and lacks the ceremony of hierarchy unfolding.

**Root cause**: no element has `data-anim` at all, so the Motion One script finds nothing to play and the whole slide appears statically.

**What to do**:
- On all content slides, **add `data-anim` at least to the leaf elements: kicker / headline / lead / callout / stat-card / figure**
- **Hero slides** (opening / act divider / question / ending): add it to every core block (kicker + headline + lead + meta-row)
- **Slides that need no special recipe**: write nothing; the default cascade looks good
- **The 4 kinds of slide that need a special recipe**: you must add the matching `data-animate` to the `<section>`
  - Big quote → `data-animate="quote"` + one `<span data-anim="line" style="display:block">` per line
  - Before/After comparison → `data-animate="directional"` + `data-anim="left"` on the left column + `data-anim="right"` on the right column
  - Pipeline → `data-animate="pipeline"` + `data-anim="step"` on each step
  - Hero slides (use the hero recipe automatically, but elements still need `data-anim`)

**Self-check**: after generating, `grep -c 'data-anim' index.html` should give dozens of hits or more. If it's single digits, markers are definitely missing.

### 9c. Pipeline slides must have data-animate="pipeline"

**Symptom**: the pipeline slide fades in all at once, losing the "explain it step by step" rhythm, yet when moving on you can only page forward, with no way back to the previous step.

**What to do**: the `<section>` of Layout 6 must have `data-animate="pipeline"`. While presenting, → / Space / scrolling down **lights up the steps one by one**; only after all are lit does → move to the next slide. This rhythm is deliberate, not a bug.

---

## 🟢 P2 · Visual polish

### 10. Overlay opacity over the WebGL background

**dark hero**: overlay 12-15% (WebGL clearly shows through)
**light hero**: overlay 16-20% (WebGL faintly visible, not competing with the text)
**Ordinary light/dark slides**: overlay 92-95% (almost opaque)

If a slide has very little text (hero question), the overlay can be thinner; if the body text is dense, the overlay must be thicker to keep it readable.

### 11. The light hero shader must not have a strong centre point

**Symptom**: Spiral Vortex and radial ripples are too conspicuous on the light theme, like a Windows 98 screensaver.

**What to do**: light hero uses a centreless flow driven by FBM domain warping, keeps the base colour silver/paper (close to #F0F0F0 / #FBF8F3), and keeps the rainbow tint subtle (below 0.05).

### 12. Dark hero allows more visual impact

Dark hero can use shaders with a central structure, such as Holographic Dispersion (titanium dispersion), because a black background can hold more visual information.

### 13. Text-left/image-right alignment

- The left column's text group uses `justify-content:space-between`: headline at the top, quote box at the bottom
- The right-column image keeps its natural top alignment; do not add `align-self:end`
- The right-column image usually aligns with the body content area, not with the top of the headline; when needed add `margin-top:7vh` to `9vh`
- The grid as a whole uses `align-items:start` (not `center` / `end`)

### 13b. Spacing between headline and body text

- A two-part layout with a headline at the top + a long article/quote/chart below must have clear spacing in between; `margin-top:6vh` to `8vh` is recommended
- A slide with a centred headline must be horizontally centred as a whole; do not just place a left-aligned text block in the centre
- On complex content slides, the headline sets the tone and the content below is justified to both edges with grid / rowline; do not squash headline, small heading and body text into a clump

### 13c. Do not stretch UI scene images into huge strips

- If a single UI screenshot turns into a long strip at full width, prefer splitting it into 2-3 partial panels
- When laying out several panels, each `.frame-img` uses the same fixed height class, e.g. `.h-16` / `.h-18` / `.h-22`; do not force them into one ultra-wide container
- Images in the same group must have the same visual size; do not mix different heights, scales or margin densities
- If full width really is needed, you must generate a landscape image with a long enough ratio and state "ultra-wide horizontal strip" explicitly in the prompt

### 13d. Generated images must not carry their own slide elements

- Images generated by GPT-M 2.0 are only embedded assets; they must not carry their own header, footer, title, slide number, corner label, byline or decorative border
- Flowcharts/infographics keep only the core graphic and the necessary short labels; the deck itself handles the headline, footer and chrome
- If a generated image already has these elements, prefer regenerating it; do not layer another chrome on top in the deck, which causes clutter

### 13e. Swiss image/text mixes must not use just one form

- A 7-8 slide Swiss test deck uses at least 6 different S-numbered layouts
- With 2-3 images, use at least two ways of carrying images: S22 hero visual / S15 matrix / S16 brief / S08 comparison image/text / S19 four-card evidence
- When text-left/image-right or text-right/image-left needs bottom alignment, first limit the image height and the main safe area; do not push the whole block near the page navigation
- Containers for white-background infographics must be white with no outline; do not wrap a white image in a grey frame

### 13f. Swiss Chinese headlines must step down in size

- For Chinese headlines: a 2-line headline starts at `min(5.8vw,10.2vh)` by default; do not reuse the English slides' `6.8vw-7vw`
- When any line has 9-12 Chinese characters, drop to `min(5.2vw,9.2vh)`
- Prefer rewriting a 3-line headline; never squeeze out the image/text content below just to keep the headline big

### 14. Subtle rounded corners on images

Style A may have slight rounding. Style B Swiss must have square corners: neither `.frame-img` nor the image itself gets rounded corners, shadows or a consumer-app card feel.
---

## 🔵 P3 · Operational details

### 15. Use relative image paths

Put images in the `images/` folder and use relative paths `images/xxx.png` in the HTML; do not use absolute paths.

### 16. Slide numbers are hard-coded in `.chrome`

The JS computes the total slide count dynamically and extends the bottom paging dots, but the `XX / N` in `.chrome` is hard-coded. When adding/removing slides, update N by hand.

### 17. Keep the paging navigation

The template supports by default: ← → / mouse wheel / touch swipe / bottom dots / Home·End. Do not delete the navigation logic in the JS.

### 18. Do not hard-set `height:100vh`; use `min-height:80vh`

`100vh` makes content exactly fill the screen, but the browser toolbar and tab bar eat part of the height, so the content overflows. `min-height:80vh + align-content:center` is more robust.

---

## 🧪 Final self-check list

After generating the deck, go through this list item by item (tick each one):

```
Pre-flight (before generating)
  □ Read the <style> of template.html and confirmed every class needed exists
  □ Decided which Layout (1-10) each slide uses
  □ Drew up the "theme rhythm table": each slide is clearly hero dark / hero light / light / dark
  □ The rhythm table meets the hard rules: no 3 slides in a row with the same theme / ≥1 hero dark + ≥1 hero light (8+ slides) / at least 1 dark content slide
  □ `<title>` changed to the real deck title (grep "[REQUIRED]" should find nothing)
  □ Swiss style: the cover is `slide accent` full-screen IKB + `<canvas class="ascii-bg">` (not a `slide light` white background)
  □ Swiss style: the closing slide is `slide split` + left `b-accent` + ASCII canvas / right paper with 3 takeaways, takeaway 03 uses var(--accent)
  □ Swiss style: `grep -c "ascii-bg" index.html` ≥ 2 (one each for cover + closing slide)
  □ Swiss style: the cover has no big number such as "01" (chrome already shows 01/N; don't repeat it)
  □ Swiss style: emphasised words on an IKB background use `font-style:italic`; `color:var(--accent)` is forbidden (blue on blue)

Content
  □ The slide count per act is well proportioned (not top-heavy)
  □ No emoji used as icons
  □ Terms such as Skills / Harness are used consistently
  □ Each slide has a clear three-level hierarchy: kicker + headline + body text

Layout
  □ No headline wraps to 1 character per line
  □ Image grids use height:Nvh, not aspect-ratio
  □ Images are cropped only at the bottom; top, left and right are whole
  □ Serif/sans-serif font roles follow the template
  □ Pipeline groups are clearly separated from each other

Visuals
  □ Hero and non-hero slides alternate
  □ The WebGL background is visible on hero slides
  □ Images have subtle rounded corners
  □ No heavy shadows or borders

Interaction
  □ ← → paging works
  □ The number of bottom dots matches the total slide count
  □ The slide numbers in chrome match the actual slide numbers
  □ The ESC key opens the index view (if kept)
  □ The B key toggles static/low-power mode, and the bottom-right hint switches between `B static` / `B animated`

Animation
  □ `assets/motion.min.js` exists (local fallback)
  □ In low-power mode the WebGL/ASCII canvas no longer runs a RAF loop, and the current slide's content is still fully visible
  □ On slide change, content fades in piece by piece instead of "popping" in all at once
  □ The big-quote slide's `<section>` has `data-animate="quote"`, with `<span data-anim="line">` on each line
  □ The Before/After comparison slide's `<section>` has `data-animate="directional"`, with the left/right columns marked left/right
  □ The pipeline slide's `<section>` has `data-animate="pipeline"`, with data-anim="step" on each step
  □ `grep -c 'data-anim' index.html` count ≥ slide count × 3 (an average of 3+ markers per slide)
```

Only when every box is ticked is the deck up to standard.

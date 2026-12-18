# Layouts · Style B Swiss International

22 original registered layouts · strict modular grid · each layout gives its use, skeleton, key class names and its own animation.

> ⚠️ These layouts are **not interchangeable** with Style A (Magazine × E-ink). Some class names are the same but mean different things (e.g. `h-hero` is serif in Style A, and ultra-thin 200 sans-serif in Style B). A deck can use only one set.

---

## Swiss locked mode (read this first)

This theme's golden source is:

`/Users/guohao/Documents/op7418的仓库/项目/Thin-Harness-Fat-Skills/ppt/index.html`

When generating content slides, do not treat Swiss as a "style kit you can combine freely". By default you may only use the `S01-S22` registered in `references/swiss-layout-lock.md`. Every slide must have `data-layout="Sxx"` on its `<section>`.

**Key constraints**:

- The top headline (in a Chinese deck, the Chinese headline) is left-aligned by default and sits on the top-left content axis; do not put the headline in the middle of the slide.
- Do not improvise content structures outside the original 22-slide layouts. P23/P24 at the end of this document belong to the historical experimental area and are disabled by default.
- For one large image use `S22 Image Hero`; for several images adapt the original matrix/brief skeleton of `S15/S16` into image cells.
- Slides about places, routes, where people lived or city relationships use `S08 + Swiss Map Component`; this is still an extension of S08's right-hand slot, not a new content slide. Read `swiss-map-component.md` first.
- SVG only draws geometry and holds no visible text. Labels go in HTML.
- After generating, run `node scripts/validate-swiss-deck.mjs index.html`.

---

## Design language baseline

**Colour** (`--accent` is set by the theme; see `themes-swiss.md`)
- `--paper` paper-white background #ffffff (main background)
- `--ink` black ink text #0a0a0a (main text / Ink reversed blocks)
- `--accent` single anchor colour (IKB blue by default / yellow / green / orange: four sets)
- `--text-primary / secondary / helper` three levels of grey-scale text
- `--border-subtle` 1px hairline #e0e0e0

**Typography**
- Fonts: `var(--sans)` Inter / Helvetica Neue + `var(--mono)` JetBrains Mono
- Weights: **200 (ExtraLight) large text** / **300 (Light) body text** / **600 (SemiBold) t-cat small headings**
- Headlines follow how the original deck's real slides use them: main headline `font-weight:200`, emphasised words/numbers `font-weight:300`; do not make Swiss headlines bold just because the old CSS helpers once had leftover 800/900
- Tighten large sizes: `letter-spacing:-.04em` / `line-height:.9`
- Mono numbers: `font-feature-settings:"tnum","ss01"`

**Chinese headline size tiers**
For Chinese headlines: square Chinese characters carry more visual area than English, so you cannot reuse the English slides' `6.8vw-7vw` directly. Before generating, step the size down by the Chinese headline's length:

| Chinese headline shape | Recommended size |
|---|---|
| 1 line, ≤ 8 Chinese characters | `min(6.4vw,11.2vh)` |
| 2 lines, each ≤ 8 Chinese characters | `min(5.8vw,10.2vh)` |
| 2 lines, either line 9-12 Chinese characters | `min(5.2vw,9.2vh)` |
| 3 lines or longer | Rewrite the headline; only if that truly isn't possible use `min(4.6vw,8.2vh)` |

Rule: shorten a Chinese headline first, reduce its size second; do not let the headline crowd the image/text area below. English or number-based hero text can be larger; Chinese methodology slides must be more restrained.

**Minimum presentation sizes and weight scale**
Swiss style is not a web explainer page: when projected, there must be no 10-12px annotation text. Default minimums:

| Text type | Minimum size |
|---|---|
| Body paragraphs / main explanations | `18px` |
| Card descriptions / lists / timeline notes / captions / figure notes | `16px` |
| meta / kicker / mono labels / chart labels | `14px` |

When there is too much content, first cut the copy, split the slide or switch to another Sxx layout; never solve crowding by shrinking small text. Figure notes, timeline notes, KPI notes and bottom notes in particular must hold to these minimums.

**Size and weight scale (the core of Swiss style)** — "the bigger, the thinner; the smaller, the bolder" is not a loose description:

| Size range | Recommended weight | Typical use |
|---|---|---|
| ≥ 8vw | 200 (ExtraLight) | Cover headlines, giant KPIs, h-statement |
| 4-7.9vw | 200-300 | Section headings (h-xl/h-xl-zh), large numbers |
| 1.8-3.9vw | 300-400 | Medium headings, takeaway headings (≈1.8vw), medium numbers |
| 1-1.7vw / 16-20px | 400-500 | Body paragraphs, card descriptions, explanatory text |
| 13-15px (small text) | 500-600 | meta, kicker, corner labels, chart labels, caption emphasis |

**Hard rules:**
- On the same slide, a smaller element's weight must be ≥ a larger element's weight (16px body text at 300 with a 1.8vw heading at 500 is not allowed)
- Small text around 16px must not use weight 300 (too thin to read); the minimum is 400, 500 is recommended
- For emphasised words inside a cover / IKB reversed-out headline, use `italic + weight 300`, not the accent colour (blue on blue is invisible)

**Grid** (adapted from the IBM Carbon 2x Grid)
- 16-column grid: `grid-template-columns:repeat(16,1fr)` + `gap:16px`
- Spacing tokens: `--sp-3` 8 / `--sp-4` 12 / `--sp-5` 16 / `--sp-6` 24 / `--sp-7` 32 / `--sp-8` 40 / `--sp-9` 48 / `--sp-10` 64 / `--sp-11` 80 / `--sp-12` 96 / `--sp-13` 160

**Canvas**
- `.canvas-card`: `100vw × 100vh`, square corners with no rounding, padding `5.6vh 5vw 4.4vh`
- `body{background:var(--paper)}` — no WebGL background
- The `B static` shortcut in the bottom-right corner must be kept. Low-power mode uses `body.low-power`, stops the WebGL/ASCII canvas RAF and the Motion entrance animations, and keeps the user's choice across reloads via `localStorage`.

---

### P0 alignment rules (check every generated slide against these 4 first; breaking one = the whole slide is scrapped)

**1. Do not stack horizontal padding twice** ⚠️ the most common pitfall
`.canvas-card` already has `padding:5.6vh 5vw 4.4vh`.
chrome-min (the page header), the main content and the bottom footnote are all children of canvas-card and **share the same 5vw edge line**.
If you add `padding:5vh 5vw 4vh` again on the main-content layer, the horizontal padding becomes `5vw + 5vw = 10vw`; the main content is indented one extra step compared with chrome-min, and the left and right edges no longer line up.

```html
<!-- ❌ Wrong: the main content is indented an extra 5vw -->
<div class="canvas-card">
  <div class="chrome-min">...</div>
  <div style="flex:1;padding:5vh 5vw 4vh;...">Main content</div>
</div>

<!-- ✅ Right: main content padding is 0; only grid gap controls vertical spacing -->
<div class="canvas-card">
  <div class="chrome-min">...</div>
  <div style="flex:1;padding:0;display:grid;grid-template-rows:auto 1fr auto;gap:3vh">Main content</div>
</div>
```

Exception: `.slide.split .canvas-card{padding:0}` is already overridden in CSS; in split mode the two `.half` elements control their own padding (usually `5.6vh 3.6vw 4.4vh`), which does not conflict with this rule.

**2. The kicker must sit "above" the headline, not squeezed beside it**
The small heading (`.t-meta` / `.t-cat`) is subordinate to the headline, so the layout must be **stacked vertically**.

```html
<!-- ❌ Wrong: auto 1fr squeezes the kicker and headline into two side-by-side columns -->
<div data-anim="head" style="display:grid;grid-template-columns:auto 1fr;gap:3vw;align-items:end">
  <div class="t-meta">METHODOLOGY · 03</div>
  <h2 class="h-xl-zh">Why N+1</h2>
</div>

<!-- ✅ Right: flex column stacks them vertically -->
<div data-anim="head" style="display:flex;flex-direction:column;gap:1.4vh">
  <div class="t-meta">METHODOLOGY · 03</div>
  <h2 class="h-xl-zh">Why N+1</h2>
</div>
```

**3. In the double constraint `min(Xvw, Yvh)`, Y ≥ X × 1.6**
On a standard 16:9 screen 1vw : 1vh ≈ 1.78. If Y is too strict (e.g. `min(7vw, 10vh)`), the large text gets capped at 10vh by the height limit instead of being driven by 7vw, and everything looks smaller.
Values from experience:

| Use | Recommended |
|---|---|
| h-hero giant-text manifesto | `min(11.6vw, 19vh)` |
| h-xl section heading | `min(7vw, 12vh)` ~ `min(7.4vw, 13vh)` |
| Large KPI number | `min(8.4vw, 14vh)` |
| Medium number / index number | `min(4.6vw, 8.5vh)` ~ `min(5.6vw, 10vh)` |

**4. Space canvas-card's children with grid `gap`, not by piling up margin/padding**
`.canvas-card` defaults to `display:flex;flex-direction:column`, and chrome-min has its own `margin-bottom:48px` (`--sp-9`).
For the rows in the main area (head / content / footnote), the **first choice** is `display:grid;grid-template-rows:...;gap:Nvh`, the **second choice** is flex column + gap, and **never** add `margin-top` / `padding-top` inside each child block to adjust spacing (it overlaps or fights with chrome-min's margin-bottom).

**5. Bottom page-navigation safe area: the lowest point of the main content must not touch the nav**
The bottom page-navigation dots are fixed at `bottom:2vh` and visually take up the area below about `93vh`. The lowest point of main content, image captions, chart notes and timeline labels must stop above the safe area.

- The template provides `--nav-safe-bottom:8vh`; you can use `.nav-safe-bottom` / `.nav-safe-bottom-tight`
- When P23 uses `.swiss-img-split.align-image-bottom`, the template automatically adds a safe area at the bottom so image captions are not covered by the page navigation
- If you hand-write `align-items:end` / `margin-top:auto` / `position:absolute;bottom:...` for a slide, you must check by eye whether the lowest point crosses into the nav
- Visual self-check: open the page at that slide and confirm there is at least `3vh` of breathing room between the lowest edge of the content and the page-navigation dots

---

**Card fill rules (must follow)**
| Type | Class | Role | Use |
|---|---|---|---|
| Ink black background | `.card-ink` | Reversal / manifesto | Hero blocks, half of a closing slide |
| Accent blue fill | `.card-accent` | The single focus | Highlight one item in a group |
| Grey background | `.card-fill` | Default neutral | Several cards side by side, stat cards |
| Outlined | `.card-outlined` | Anchor (not a card) | Hairline dividing frame |

❌ Never mix them (blue background + blue outline, grey background + outline, etc.)

**Minimal decoration principles**
- 1px hairline dividers (`hr-hairline` / `border-bottom`)
- 8×8 / 12×12 small square-cornered blocks instead of round dots
- Dot grid `dot-mat` / outlined circles `ring-mat` / crosses `cross-mat` (SVG mask)

**Image principles (Swiss + GPT-M 2.0)**
- An image is an "evidence block" in the grid, not a decorative background; it must have a clear function: a case study, real-life evidence, a UI screenshot, a system diagram, a conceptual infographic
- Every image container keeps square corners, no shadow, no rounding; by default **no outer frame on images**: let the caption or the slide grid carry the hierarchy
- White-background infographics / flowcharts / UI images: the container background must be `var(--paper)`; do not wrap a white image in grey, and do not add a `.swiss-keyline` outline
- Only when the image's own edge cannot be told apart from the slide, use `.swiss-lined` to add one top accent line; do not put a frame around every image
- Documentary photos use `object-fit:cover`, cropping only the bottom/edges; original screenshots or text-dense images use `.fit-contain` so text is not cropped
- If an infographic, flowchart or UI scene image was regenerated for an S15/S16 slot, it must use `.frame-img.r-21x9` / `.frame-img.r-16x10` to fill the slot; do not also add `.fit-contain`, or it becomes a small image floating in a white box
- Preferred Swiss-style image ratios: S22 top banner `21:9`; S15/S16 multi-image cells all `21:9` or all `16:10`
- When generating 2-3 images, you must first bind them to original layout slots: one large image = S22; several images = adapted S15/S16 grid; do not use the unregistered P23/P24
- The subject of an S22 photo must sit in the central safe area; the HTML uses `object-position:center 35%` or `center center`, not `top center`, which cuts off faces
- GPT-M 2.0 generated images must follow the single accent colour, the Helvetica/Inter feel, the 12/16-column grid, square corners and flat colour, and no gradients/shadows/rounded corners
- Generated images keep only the core image itself; do not draw page headers, footers, titles, slide numbers, corner labels, borders or bylines into the image

**Layout-variety hard rules**
The Swiss theme has 22 registered layouts. When generating, actively show off the layout system; do not turn all content into `head + grid-reveal + card`:

- A 7-8 slide deck uses at least **6 different S-numbered layouts**
- Do not use the same main structure on 3 slides in a row (e.g. three S19 / plain-card slides in a row)
- If it is "测试模板" (test the template) or "我想看看效果" (I want to see how it looks), you must cover: a cover, a closing slide, at least 1 comparison/timeline (S08/S11/S02), at least 1 structure diagram (S14/S17/S15), at least 1 image layout (S22 or S15/S16 image cells)
- An image slide does not mean inventing a new slide. One image uses S22; several images adapt the original S15/S16 grid skeleton
- Before writing each slide's code, list `slide number → data-layout → why it was chosen → image slot`; after generating, check with the validator

**Animation principles (one meaningful recipe per slide)**
- Not a uniform fade-up, but **tied to the meaning of the graphic**: numbers scale in with a bounce, bars grow with scaleY, SVG rings draw in with stroke-dashoffset, timeline nodes light up in sequence
- Easing: `EASE_PROD` `cubic-bezier(.2,0,.38,.9)` for productive (120-240ms), `EASE_ENTRY` `cubic-bezier(0,0,.3,1)` for expressive (400-700ms)
- The playSlide entry must reveal every `[data-anim]` container to opacity:1, and the recipe then overrides with motion `{opacity:[0,1]}`

---

## Visual + code double check (must do after generating)

Do not look only at the HTML/CSS. The Swiss template's fidelity must be judged from both the **browser visuals** and the **code structure**:

1. Open three pages side by side: the original reference deck, the current `template-swiss.html` or generated page, and the test deck you are changing. The original reference path is `/Users/guohao/Documents/op7418的仓库/项目/Thin-Harness-Fat-Skills/ppt/index.html`.
2. Before taking screenshots, wait for the entrance animations to settle (about 1-2 seconds). Do not mistake a mid-animation state for "missing content" or "empty layout".
3. Look at the visuals first: headline weight, distance from the head area, where images sit, the bottom safe area, and whether captions are covered by the nav.
4. Compare against the same kind of layout in the original reference deck, not only the CSS helpers; the real slide structure and the visual result are what count.
5. Then go back to the code and check whether the slide uses components that do not belong to its layout, e.g. stuffing P24's three-image evidence wall into P23, or using the P7 chart for a concept list with no real numbers.
6. If the visuals don't match, first work out whether the **layout choice is wrong**, a **required component is missing**, an **optional component is overused**, or it is a **spacing/safe-area problem**; do not force a fix by tweaking `margin`.
7. When changing the template, new capabilities must be isolated in new classes; do not change the global base classes because one slide has a problem.

### Visual anchors of the original deck (check these first when comparing)

| Visual anchor | What the original deck actually does | Rule when generating |
|---|---|---|
| Headline weight | The real slides mostly use `font-weight:200/300`; even though the raw CSS helpers contain 700/800/900, do not take those as the visual standard | Keep headlines light; the bigger the size, the thinner |
| White space | Slides often fill only the top half or the middle, leaving the bottom for the nav and a little footnote | Do not push content to the bottom just to "fill the slide" |
| Dividers | 1px hairlines only at section boundaries, evidence walls and card hierarchy | Do not add a line to every content block |
| Headline and content | There is clear air between the headline area and the body/chart | On complex slides use grid `gap`; do not let content hug the headline |
| Timeline | The axis sits in the lower middle, but labels never touch the bottom nav | A horizontal timeline must check both the upper and lower labels and the nav safe area |
| Image slides | An image is an evidence block: either the S22 hero visual, or placed in the original S15/S16 grid | Do not use unregistered image/text structures |

### Required / optional / omittable components

| Component | Rule |
|---|---|
| `.canvas-card` / `.chrome-min` | Required on basic slides; on split slides the left and right halves each have their own chrome-min |
| `t-meta` / `t-cat` kicker | Required in the head area, but can be omitted inside content cards; must sit above the headline |
| Headline | Required on section/argument slides; list-style small-card slides can use a smaller headline, but must not lack a slide-level information anchor |
| `lead` description | Optional; if the headline already explains enough it can be omitted, but never put a long body paragraph right against the headline |
| Image caption | Required for S15/S16 multi-image cells; optional for an S22 large image, because the image is already the hero visual and has KPIs/description below |
| Hairline / border-bottom | Optional; only to build hierarchy, never piled up as decoration |
| KPI / numbers | Use only when there is real data; do not invent values to explain a concept |
| `footnote` / bottom note | Optional; if used, it must stay out of the nav safe area |
| `S08 + Swiss Map Component` | Only for places/routes/relationships between where people lived; the map on the right must have dots, connecting lines, cards and `+` / `-` / `DRAG` controls; see `swiss-map-component.md` |

### General-purpose / special-purpose layouts

| Type | Layouts | Limits of use |
|---|---|---|
| General-purpose | S01, S03, S08, S09, S10, S11, S19 | Work in most narrative decks, but must still fit the shape of the content |
| Conditionally general-purpose | S04, S05, S13, S16 | Depends on whether the item count matches exactly: 3/4/6 items |
| Data-only | S02, S06, S07, S18, S20, S21, S22 | Must have real dates, values, metrics or case-study data |
| Structure-only | S14, S15, S17 | Must have a loop, matrix, or layered/ecosystem relationship; not for ordinary paragraphs |

---

## The 22 registered layouts

### P1 · Cover · cover slide

**Use**: opening the deck / theme manifesto.
**Content type it fits**: cover / first slide of a section / theme manifesto. **Pure text structure** (main headline + subheading + metadata); carries no data.

**Default recommendation: full-screen IKB + ASCII breathing field** ⭐
- `<section class="slide accent">` full-screen IKB, **not** a light white background
- Insert `<canvas class="ascii-bg" aria-hidden="true">` first inside `.canvas-card`; the IIFE at the bottom of the template automatically drives a sin/cos 2D-noise breathing field
- Main headline reversed-out at weight 200; slight emphasis uses italic (`font-style:italic;font-weight:300`) rather than IKB blue (the background is already blue, and blue on blue is invisible)
- **Do not** add a big "01" number as well: chrome-min already shows 01/NN
- Together with the IKB half-screen of P9 Closing, it forms an "all-IKB opening ↔ half-IKB closing" colour loop

**Key classes**: `.slide.accent` `.ascii-bg` + `min(11.6vw,19vh)` double-constraint large text
**Animation recipe**: `hero` — the ASCII character field keeps breathing; text enters with a fade-up sequence

**Example code (default IKB variant)**:
```html
<section class="slide accent" data-animate="hero">
  <div class="canvas-card">
    <canvas class="ascii-bg" aria-hidden="true"></canvas>
    <div class="chrome-min">
      <div class="l">[REQUIRED] Deck title · Issue/Field Note number</div>
      <div class="r">SS · 26.05.10 · 01 / NN</div>
    </div>
    <div style="flex:1;padding:0;display:grid;grid-template-rows:auto 1fr auto;gap:2.6vh">
      <div data-anim="kicker" class="t-meta" style="color:rgba(255,255,255,.78);letter-spacing:.22em">[REQUIRED] Section name in English / Section En</div>
      <h1 data-anim="title" style="align-self:center;font-family:var(--sans),var(--sans-zh);font-weight:200;font-size:min(11.6vw,19vh);line-height:.94;letter-spacing:-.025em;color:#fff">[REQUIRED] Main headline<br/>(you can wrap a word in <span style="font-style:italic;font-weight:300">italic</span> for slight emphasis)</h1>
      <div data-anim="bottom" style="display:grid;grid-template-rows:auto auto;gap:1.6vh;border-top:1px solid rgba(255,255,255,.22);padding-top:2vh">
        <div data-anim="lead" class="lead" style="max-width:52ch;color:rgba(255,255,255,.86);font-weight:300">[REQUIRED] A 1-2 line subheading / lead-in that sets the tone for the whole talk.</div>
        <div style="display:flex;justify-content:space-between;align-items:end">
          <div class="t-meta" style="color:rgba(255,255,255,.6)">[OPTIONAL] Author · Date · Source</div>
          <div class="t-meta" style="color:rgba(255,255,255,.6)">→ swipe / arrow keys</div>
        </div>
      </div>
    </div>
  </div>
</section>
```

**Classic variant (ink left + paper right, facing pages)** — use only when full IKB does not suit the content's character:
```html
<section class="slide" data-animate="cover-reveal">
  <div class="canvas-card cover-split">
    <div class="cover-ink">
      <span class="t-cat">Volume 18 · 2026</span>
      <h1 class="h-hero">Thin Harness,<br>Fat Skills.</h1>
      <span class="t-meta">— Kevin · 2026-05</span>
    </div>
    <div class="cover-paper">
      <p class="lead">A thin harness, heavy skills.</p>
      <ul class="meta-list">
        <li>22 PAGES</li><li>SWISS · IKB</li><li>MP-75</li>
      </ul>
    </div>
  </div>
</section>
```

---

### P2 · Vertical Timeline · vertical timeline

**Use**: comparing evolution, change across eras, version iterations (2-5 time nodes).
**Content type it fits**: **evolution over time with quantified data**. Every node must have the trio of "year + quantified value (e.g. 1× / 4× multiples / a number with a unit) + description". If you only have node names and no data, use the P11 horizontal timeline instead.
**Skeleton**: left axis column with 12px dots + a 1px dashed axis / node info on the right (year + large data figure + small heading + description).
**Key classes**: `.timeline-v` `.tl-node` `.tl-axis` (fixed 12px column width; absolutely positioned dot to prevent misalignment) `.kpi-row-4`
**Animation recipe**: `timeline-vertical` — nodes light up top to bottom in time order (the dot pops, then expands → text slides in horizontally)
**Grid rule**: axis column = fixed 12px; the dot uses `position:absolute;left:50%;transform:translateX(-50%)` to line up with the dashed line
**Example code**:
```html
<section class="slide" data-animate="timeline-vertical">
  <div class="canvas-card">
    <header class="chrome-min">...</header>
    <div class="timeline-v">
      <div class="tl-node">
        <div class="tl-axis"><span class="dot"></span></div>
        <div class="tl-body">
          <span class="yr">2023</span>
          <span class="multi">1<small>×</small></span>
          <p class="desc">Prompt Engineering Era</p>
        </div>
      </div>
      <!-- Repeat N tl-nodes; the axis column runs through them -->
    </div>
  </div>
</section>
```

---

### P3 · Statement · minimal statement

**Use**: central argument, start of a section, slogan. One sentence per slide + simple decoration.
**Content type it fits**: **purely qualitative claim / slogan / section change**. Compress it to one sentence of 8-12 words; it **carries no data or lists at all**. If it needs supporting data, use P18 Why Now; if it is a cover, use P1.
**Skeleton**: left 1/3 empty + giant-text statement in the middle (8-10vw, weight 200) + small footnote bottom-right + hairline at the bottom.
**Key classes**: `.h-statement` (9.6vw, letter-spacing:-.05em) `.stmt-anchor`
**Animation recipe**: `statement-rise` — the large text rises word by word, staggered (180ms delay per word) + footnote fades in
**Example code**:
```html
<section class="slide" data-animate="statement-rise">
  <div class="canvas-card">
    <header class="chrome-min">...</header>
    <h1 class="h-statement">
      <span>Build it</span> <span>once.</span><br>
      <span>It runs</span> <span>forever.</span>
    </h1>
    <span class="stmt-anchor">— Statement 03</span>
  </div>
</section>
```

---

### P4 · Six Cells · six-cell definitions

**Use**: defining 6 parallel concepts, listing 6 features side by side.
**Content type it fits**: **6 equal concepts / a list of features** (the count must be 6; fewer → P5, more → P15/P16). Each cell carries only "icon + number + short title + one-line description" and **no data / paragraphs that need expanding**.
**Skeleton**: 2×3 grid / each cell has a lucide icon on top + number + short title + one-line description / cells separated by hairlines.
**Key classes**: `.cell-6` `.cell-icon-row` `.cell-num`
**Animation recipe**: `six-cells` — the 6 cells light up in Z order (L→R, T→B, 90ms delay per cell)
**Note**: **do not draw your own SVG icons**; use `<i data-lucide="bookmark"></i>` to pull in lucide online.
**Example code**:
```html
<div class="cell-6">
  <div class="cell">
    <i data-lucide="square-stack"></i>
    <span class="cell-num">01</span>
    <h4>Skill File</h4>
    <p>Plain markdown; write it by hand, rewrite it freely</p>
  </div>
  <!-- 5 more -->
</div>
```

---

### P5 · Three Sub-cards · three sub-cards

**Use**: three-step processes, three-way comparisons (small differences).
**Content type it fits**: **3 equal concepts / steps** (the count must be 3). Uniform structure, **no strong data differences** (if the data is comparable, use P6 KPI Tower instead). Each card holds a little more than P4 (number + title + 1-2 lines of description).
**Skeleton**: headline + description + top hairline on the left / 3 sub-cards stacked horizontally on the right.
**Key classes**: `.sub-card-stack` `.sub-card` (`.card-fill` grey background, square corners)
**Animation recipe**: `sub-stack` — the main headline enters first → the 3 cards slide in from the right in a staircase (140ms delay per card)
**Example code**:
```html
<div class="grid-2-9">
  <div class="lead-col">
    <span class="t-cat">Three Forces</span>
    <h2 class="h-xl">Boiled down to three facts</h2>
  </div>
  <div class="sub-card-stack">
    <article class="card-fill sub-card">
      <span class="big-num">01</span>
      <h4>Skill File</h4>
      <p>...</p>
    </article>
    <!-- 2 more -->
  </div>
</div>
```

---

### P6 · KPI Tower · KPI bars of unequal height

**Use**: showing the differences between 4 data points through visual height.
**Content type it fits**: **4 comparable quantified data points** (must have real values; the bar height is set by the data). Typical examples: cost, capacity, counts, efficiency metrics. **Never** use it for a concept list with no data (that is P4/P5's job).
**Skeleton**: 4 equal columns, each with an IKB-blue rectangle of different height at the bottom (height set by the data) + icon on top + giant number in the middle + label at the bottom.
**Key classes**: `.kpi-tower-row` `.bar-tower` (min-height:6vh, max:36vh) `.tower-cap`
**Animation recipe**: `tower-grow` — labels enter first → numbers scale in with a bounce → towers grow with scaleY from 0 (transform-origin:bottom)
**Example code**:
```html
<div class="kpi-tower-row">
  <div class="tower-col">
    <i data-lucide="layers"></i>
    <span class="num-mega">90K</span>
    <span class="lbl">Skills</span>
    <div class="bar-tower" style="--h:36vh"></div>
  </div>
  <!-- 3 more, each with a different h -->
</div>
```

---

### P7 · H-Bar Chart · horizontal bar chart

**Use**: ranking comparisons / share comparisons across several items (5-10 items).
**Content type it fits**: **5-10 comparable quantified data points** (must have real percentages / scores / values; the bar width is set by the data). Typical examples: benchmark rankings, market share, survey percentages. ⚠️ **Strictly forbidden for concept lists with no quantified data** (that is P4/P5/P15): invented numbers get spotted.
**Skeleton**: headline at the top / empty middle / bar list in the lower half (each row: text label + 1px blue bar 0→target width + number at the end).
**Key classes**: `.h-bar-chart` `.bar-row` `.bar-fill` (scaleX animation)
**Animation recipe**: `hbar-grow` — the headline enters first → each row's width goes 0→target in turn (transform-origin:left) + the end number counts up
**Example code**:
```html
<div class="h-bar-chart">
  <div class="bar-row">
    <span class="bar-lbl">Anthropic Advisor</span>
    <span class="bar-fill" style="--w:84%"></span>
    <span class="bar-num">84</span>
  </div>
  <!-- N more -->
</div>
```

---

### P8 · Duo Compare · two-track comparison

**Use**: Before/After, A vs B, old vs new.
**Content type it fits**: **a binary comparison** (must be exactly 2 items). Both sides share the same structure (t-cat label + large headline + paragraph / list explanation). Typical examples: old/new workflow, traditional/AI, customer view/team view.
**Skeleton**: two half-screens split by a vertical 1px long line in the middle / each with a t-cat on top + large headline + explanation below.
**Key classes**: `.duo-compare` `.duo-half` `.vrule` (opens with scaleY)
**Animation recipe**: `duo-mirror` — the centre vrule scales Y 0→1 first → the left and right headlines and text enter as mirror images
**Example code**:
```html
<div class="duo-compare">
  <div class="duo-half">
    <span class="t-cat">Before</span>
    <h2>Hand it to the model</h2>
  </div>
  <span class="vrule"></span>
  <div class="duo-half">
    <span class="t-cat">After</span>
    <h2>Hand it to code</h2>
  </div>
</div>
```

---

### P9 · Closing Manifesto · closing manifesto

**Use**: the deck's closing slide.
**Content type it fits**: **closing the deck** (only one per deck). Fixed structure: a short manifesto line on the left + 3 takeaways on the right (number + title + one-line explanation). **Cannot be used mid-deck** (it would duplicate the P1 cover).

**Default recommendation: IKB+ASCII on the left / paper takeaways on the right** ⭐
- Use `<section class="slide split">` + left half `.half.b-accent` + ASCII canvas + right half with takeaways on white
- Together with the all-IKB P1 cover it forms an "all-IKB opening ↔ half-IKB closing" colour loop
- On the right, takeaway 03 is emphasised with `var(--accent)`, carrying IKB blue from the left half into the right half to stitch the colours together
- Headline reversed-out at weight 200; emphasised words use italic (the background is already blue; do not mark them blue with `var(--accent)` again)

**Key classes**: `.slide.split` `.half.b-accent` `.ascii-bg` (the IIFE starts it automatically)
**Animation recipe**: `split-statement` — the left ink/IKB headline rises character by character → the three takeaways on the white right half follow

**Example code (default IKB variant)**:
```html
<section class="slide split" data-animate="split-statement">
  <div class="canvas-card">
    <div class="split-half">
      <!-- Left half · IKB + ASCII breathing field -->
      <div class="half b-accent" style="padding:5.6vh 3.6vw 4.4vh;justify-content:space-between;position:relative;overflow:hidden">
        <canvas class="ascii-bg" aria-hidden="true"></canvas>
        <div class="chrome-min" style="margin-bottom:0;position:relative;z-index:1">
          <div class="l">NN / NN</div>
          <div class="r">CLOSING</div>
        </div>
        <div data-anim="manifesto" style="display:flex;flex-direction:column;gap:2vh;position:relative;z-index:1">
          <div class="t-meta" style="color:rgba(255,255,255,.78);letter-spacing:.22em;margin-bottom:1.6vh">MANIFESTO</div>
          <h2 style="font-family:var(--sans),var(--sans-zh);font-size:min(8vw,14vh);line-height:.94;letter-spacing:-.025em;font-weight:200;color:#fff">[REQUIRED] Build a model.<br/>Run <span style="font-style:italic;font-weight:300">forever</span>.</h2>
          <div style="font-family:var(--sans),var(--sans-zh);font-size:max(13px,1vw);line-height:1.6;color:rgba(255,255,255,.82);font-weight:300;max-width:36ch;margin-top:1.4vh">[REQUIRED] A one-line footnote, in Chinese and/or English, that grounds the message.</div>
        </div>
        <div data-anim="signature" style="display:flex;justify-content:space-between;align-items:end;border-top:1px solid rgba(255,255,255,.22);padding-top:2vh;position:relative;z-index:1">
          <div class="t-meta" style="color:rgba(255,255,255,.62)">[OPTIONAL] Author · Title</div>
          <div class="t-meta" style="color:rgba(255,255,255,.62)">YY.MM.DD</div>
        </div>
      </div>
      <!-- Right half · takeaways on white; item 03 is emphasised in IKB blue to close the colour loop between opening and closing -->
      <div class="half" style="padding:5.6vh 3.6vw 4.4vh;justify-content:space-between">
        <div class="chrome-min"><div class="l">TAKEAWAYS</div><div class="r">03 RULES</div></div>
        <div data-anim="rules">...</div>
        <div class="t-meta" style="color:var(--text-helper);text-align:right">→ The end · END OF FIELD NOTE</div>
      </div>
    </div>
  </div>
</section>
```

**Classic variant (`.closing-split` ink double half-screen)** — when the cover did not use full-screen IKB, switch to the classic ink closing:
```html
<div class="closing-split">
  <div class="cl-ink">
    <p class="line-mega">Build it<br>once.</p>
    <p class="line-mega">It runs<br>forever.</p>
  </div>
  <div class="cl-paper">
    <ul class="takeaway-list">
      <li><span class="num">01</span><h4>Skill</h4><p>...</p></li>
      <!-- 2 more -->
    </ul>
  </div>
</div>
```

---

### P10 · Dot Matrix Statement · dot-matrix statement

**Use**: a second statement slide / section change / a visual breather slide.
**Content type it fits**: **slogan / metaphor / section change** (same as P3, plus geometric dot-matrix decoration). Used to **avoid two P3 slides in a row** in one deck; usually a visual palate-cleanser before a "concept definition".
**Skeleton**: 7vw giant three-line statement in the middle / 36vw dot matrix in the top-right corner + outlined ring matrix in the bottom-left corner.
**Key classes**: `.dot-mat` (SVG mask solid dots) `.ring-mat` (outlined circles) `.cross-mat` (× grid)
**Animation recipe**: `matrix-statement` — text enters line by line → the dot-matrix mask-position sweeps from left to right
**Example code**:
```html
<div class="canvas-card">
  <span class="ring-mat" style="left:5vw;bottom:5vh;width:18vw;height:18vw"></span>
  <h1 class="h-statement">Build a thin harness.<br>Write fat skills.<br>Codify everything.</h1>
  <span class="dot-mat" style="right:0;top:0;width:36vw;height:36vw"></span>
</div>
```

---

### P11 · Horizontal Timeline · horizontal timeline

**Use**: multi-step processes (4-7 steps), progression over time.
**Content type it fits**: **a 4-7 step linear process** (each step has just a name; no data / description to expand). If each step needs expanding, use P5; if there is quantified data, use P2. **Never** use it for a cycle (that is P14).
**Skeleton**: headline at the top / a 1px hairline across the middle + N evenly spaced nodes (8×8 square-cornered block + mono number above + step name below).
**Key classes**: `.timeline-h` `.tl-h-node` `.tl-h-axis`
**Animation recipe**: `timeline-walk` — nodes light up one after another along the axis from left to right (220ms per node)
**Alignment note**: the horizontal timeline labels' CSS relies on `translateX(-50%)` for centring. If the animation moves them up or down, you must write the full `transform: translate(-50%, y)` sequence, not just `y`, or the labels will drift off their dots after the animation ends.
**Example code**:
```html
<div class="timeline-h">
  <span class="tl-h-axis"></span>
  <div class="tl-h-node">
    <span class="num">01</span>
    <span class="dot"></span>
    <span class="lbl">Investigate</span>
  </div>
  <!-- 4-6 more -->
</div>
```

---

### P12 · Manifesto + Ink Banner · manifesto + full-width ink banner

**Use**: interim conclusion, end-of-section slide, slogan + a strong visual close.
**Content type it fits**: **closing a section / an interim manifesto** (used mid-deck, not at the end; P9 is the deck's ending). Carries a three-part structure of "claim + short explanation + full-width ink manifesto", with no data.
**Skeleton**: top half: t-cat on the left + 4-line large-text manifesto + short explanation on the right / bottom half: full-width ink banner (no left, right or bottom margins) + reversed-out short line + lucide icon matrix.
**Key classes**: `.manifesto-top` `.ink-banner-full` (`margin:0 -5vw -4.4vh` cancels the parent's padding)
**Animation recipe**: `manifesto` — the three parts of large text rise staggered → the bottom ink banner spreads out with scaleX 0→1 → reversed-out text fades in
**Note**: the small Skill File text **is top-aligned to the baseline of the large text on the right** (`align-items:flex-start;padding-top:1.2vw`)

---

### P13 · Three Forces Cards · three-forces card brief

**Use**: showing 3 equal concepts (each = giant number + title + two-column description).
**Content type it fits**: **going deeper on 3 equal concepts** (count = 3; holds more text than P5). Each card is fairly rich (giant index number + title + two-column paragraph description). 01/02/03 are index anchors, not real data. Typical examples: three rebuttals, three forces, three claims.
**Skeleton**: 5/16 ink hero block on the left (t-cat + 4-line headline + dot-matrix decoration) / three horizontal cards stacked in the right 11/16.
**Key classes**: `.three-forces` `.hero-ink-col` `.force-card` (`.card-fill`) `.force-num` (9.2vw IKB blue)
**Animation recipe**: `three-forces` — the left hero slides in sideways → the 3 cards on the right slide in from the right in a staircase → the giant blue numbers pop in on their own
**Note**: **the 3 cards must share one style** (all `.card-fill` grey; do not mix outlined/blue backgrounds); to highlight one, switch it to `.card-accent`; blue background + outline is **forbidden**.

---

### P14 · Loop Diagram · loop diagram

**Use**: self-learning loops, automation processes (3-5 step cycles).
**Content type it fits**: **a cycle / closed-loop process** (the end returns to the start, 3-5 steps). E.g. self-learning loops, CI/CD, feedback loops, agent loops. **Not for linear processes** (that is P11).
**Skeleton**: 4 numbered steps on the left (top-aligned) / SVG concentric rings on the right / giant LOOP text in the centre / nodes all uniform grey square-cornered blocks (no round dots in alternating colours).
**Key classes**: `.loop-diagram` `.loop-steps` `.loop-svg`
**Animation recipe**: `loop-form` — the left steps appear in vertical sequence → the right SVG rings draw in with stroke-dashoffset → nodes light up in sequence
**Note**: left and right are **centred as a whole** (top-aligned + equal height)

---

### P15 · Image Matrix + Hero Stat · matrix + big-number footnote

**Use**: showing many items of the same kind (8-12 skills / team members / case-study icons), closed off by one total figure at the bottom.
**Content type it fits**: **8-12 small items of the same type + one summary metric**. Each item carries only a short title (nothing expanded); the giant number at the bottom is the "summary value" (total project count / total traffic / total users). **With too few items use P4 (6 items)**.
**Skeleton**: headline at the top (leave 9vh of spacing) / 4×3 matrix of cards in the middle (each card a fixed 12vh tall) / giant number + label at the bottom (margin-top:auto pushes it to the bottom).
**Key classes**: `.matrix-fill` (grid-template-columns:repeat(4,1fr)) `.matrix-cell` (`.card-fill` grey background, **no outline**) `.hero-stat-bottom`
**Animation recipe**: `matrix-fill` — the 12 cells fade in as a random checkerboard (random delay per cell) → the giant number at the bottom counts up
**Note**: limit the card height (so large numbers don't overflow); **every card uses `.card-fill` grey**, and only a highlighted item switches to `.card-accent` on its own

---

### P16 · Multi-card Brief · mini-card brief

**Use**: 6 small cards side by side (news briefs, a collection of tips, a feature overview).
**Content type it fits**: **6 light news items / tips / footnotes** (count = 6; each item has short main text + a small footnote). More fragmented than P4, suited to news-brief content. **Only one card may be highlighted in accent blue** (the single-focus rule).
**Skeleton**: headline at the top (leave 9vh) / 3×2 mini-cards below (each card: main text top-left + small text bottom-right + empty space in between).
**Key classes**: `.brief-grid` `.brief-card` (`.card-fill` grey background) `.brief-card.is-accent` (the single blue-background highlight)
**Animation recipe**: `field-notes` — the 6 cards light up in Z order (L→R, T→B, staggered by 90ms)
**Note**: in-card layout is **main text top-left + small text bottom-right**, with the middle left empty (so the content doesn't scatter); **only one accent-blue card is allowed**

---

### P17 · System Diagram · concentric system diagram

**Use**: layered architecture (core→middle→outer), ecosystem maps.
**Content type it fits**: **a strict three-layer nested relationship** (core / middle layer / outer ring). Typical examples: tech-stack layers, ecosystem tiers, spheres of influence. **Not for anything other than three layers** (flat → P4, unclear hierarchy → P5).
**Skeleton**: headline + three paragraphs of explanation on the left half / SVG three concentric circles + labels with leader lines on the right half.
**Key classes**: `.system-diagram` `.sys-svg` `.sys-label`
**Animation recipe**: `system-diagram` — the concentric circles scale in from outside to inside → labels appear in sequence

---

### P18 · Why Now · three-column progression + giant number

**Use**: three arguments + supporting data for each (why now).
**Content type it fits**: **3 arguments + one quantified data point per argument**. Each argument = t-cat label + one-sentence title + paragraph + one giant number at the bottom (a percentage/year/multiple). The last column is emphasised in IKB blue to mark the "key supporting argument".
**Skeleton**: headline at the top / 3 columns in the middle (each: t-cat + title + description) / an 8.4vw giant number at the bottom of each column (01 / 02 / 03; the last column emphasised in IKB blue).
**Key classes**: `.why-now-grid` `.why-col` `.why-num-bottom` (8.4vw, weight 200)
**Animation recipe**: `why-now` — the three columns progress vertically → the giant numbers at the bottom count up
**Note**: the giant numbers share one size; only colour (IKB blue) highlights the last column; **do not** use bold

---

### P19 · Four Cards · four equal-column cards

**Use**: 4 functions/features side by side (equal weight).
**Content type it fits**: **4 equally weighted features / modules** (count = 4; fully uniform structure). Each item = t-meta number + large title + a paragraph of description. No data dimension; purely qualitative. More evenly balanced than P5 (three steps), and more purely textual than P6 (data heights).
**Skeleton**: an 80px short IKB-blue hairline at the top + large two-line headline / 4 equal-column cards below (each card: t-meta at the top "— 01 / SLASH" + large title + paragraph description).
**Key classes**: `.four-cards` `.fc-col`
**Animation recipe**: `four-cards` — the blue line at the top grows in width 0→100% → the 4 columns push up from below (staggered by 110ms per column)
**Note**: **do not** use 9px round decorative dots (they break the square-cornered language); use `.t-meta` text instead

---

### P20 · Stacked KPI Ledger · vertical KPI ledger

**Use**: 4-6 rows of core data shown as a ledger (each row = number + label + icon).
**Content type it fits**: **a ledger of 4-6 core data points** (each row must have a real value + label + icon). The vertical ledger form suits financial data, KPI dashboards and key-metric lists. It holds more data than P6 KPI Tower but is less visual (no bar-height comparison).
**Skeleton**: a hairline between rows / giant number on the left (height-limited with `min(13vw,16vh)` to prevent overflow) / label in the middle / lucide icon on the right.
**Key classes**: `.stacked-ledger` `.ledger-row` (border-bottom:1px solid var(--border-subtle)) `.ledger-num`
**Animation recipe**: `stacked-ledger` — each row's number rises → the label slides in from the left → the icon pops (staggered by 180ms per row)
**Note**: **the size must be height-limited** (`font-size:min(13vw, 16vh)`), or on a standard 16:9 screen the bottom row gets pushed off

---

### P21 · Tech Spec Sheet · spec sheet

**Use**: showing product specs, benchmark data, performance baselines (several KPIs + decorative vertical lines as visualisation).
**Content type it fits**: **product specs / benchmarks / performance baselines** (must have real multi-dimensional data: 3 KPIs + 9 vertical lines = 12+ data points). Typical examples: model scores, API performance, load-test results. It is the layout with the highest data density in the deck.
**Skeleton**: 4-line headline on the left / 3 KPIs in the middle (top hairline + number + unit) / 9 vertical lines of varying height bottom-right / giant number at the bottom + Yearly goal + three tags + MP-XX in the bottom-right corner + slide number.
**Key classes**: `.tech-spec` `.spec-title-col` `.spec-kpi-grid` `.spec-bars` (`.bar-vert`, bounces up with scaleY, transform-origin:bottom)
**Animation recipe**: `tech-spec` — the hero area fades in → the headline enters → the KPI top lines draw in one by one → the giant number at the bottom pops → the vertical lines bounce up from the bottom with scaleY (staggered by 50ms)
**Note**: the bar matrix at the bottom right must be **bottom-aligned** and **must not cross the right margin**

---

### P22 · Image Hero · image/text cover

**Use**: showcasing a case study, product image + data to back it up, a section cover with an image.
**Content type it fits**: **case-study showcase / product launch / section cover with an image** (must have a real image asset + 3 core data points). Typical examples: product screenshot + key metrics, case-study image + ROI, user-feedback image + repurchase rate. **Do not use it without a real image source** (a grey placeholder ruins the visuals).
**Skeleton**: top 60% of the screen a full-bleed image + a white headline block overlaid top-left (top:11vh, leaving plenty of buffer) / bottom 40% a long description + three-column KPI ($ / 127× / 100%).
**Key classes**: `.image-hero` `.hero-img-wrap` (60vh) `.hero-overlay-block` `.hero-stats`
**Animation recipe**: `image-hero` — the image slowly zooms out (scale 1.05→1) → the white block pushes open with scaleX 0→1 → the top lines of the three KPIs draw in one after another
**Note**:
- For images prefer local files `images/{slide number}-{meaning}.png` (GPT-M 2.0 or source material from the user); do not link out to unsplash by default
- Do not let the content below the image hug the image's bottom edge; use `.image-hero-body` to give the bottom half a consistent top buffer
- The three KPI large numbers must be height-limited (`min(4.6vw, 7.6vh)`), and the small text uses `margin-top:auto` to anchor to the bottom of the column so it doesn't spill onto the nav dots
- Keep the column heights equal (do not give the grid `align-items:start`; let the columns stretch to the same height)

**Example code**:
```html
<section class="slide light" data-animate="image-hero">
  <div class="canvas-card" style="padding:0;display:flex;flex-direction:column;overflow:hidden">
    <div data-anim="img" style="position:relative;flex:0 0 60%;overflow:hidden;background:var(--grey-1)">
      <img src="images/22-product-scene.png" alt="[REQUIRED] Image description" loading="eager"
           style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 30%">
      <div class="chrome-min" style="position:absolute;top:0;left:0;right:0;color:rgba(255,255,255,.9);padding:5.6vh 5vw 0">
        <div class="l">Section · Case / Visual Evidence</div>
        <div class="r">22 / NN</div>
      </div>
      <div data-anim="title-block" style="position:absolute;left:5vw;top:11vh;background:var(--paper);padding:3.2vh 3.2vw;max-width:40vw">
        <div style="font-family:var(--sans),var(--sans-zh);font-weight:200;font-size:min(5.2vw,9vh);line-height:1;letter-spacing:-.035em;color:var(--text-primary)">
          [REQUIRED] Image<br>Evidence
        </div>
      </div>
    </div>
    <div data-anim="kpi" class="image-hero-body">
      <div style="max-width:48ch;font-family:var(--sans),var(--sans-zh);font-size:max(15px,1.3vw);line-height:1.55;font-weight:300;color:var(--text-primary);letter-spacing:-.005em">
        [REQUIRED] 1-2 lines on why this image matters; do not repeat the headline.
      </div>
      <div class="image-hero-stats" style="gap:4vw">
        <div style="display:flex;flex-direction:column;gap:.6vh"><div style="height:1px;background:var(--ink)"></div><div class="t-meta">Metric 01</div><div style="font-family:var(--sans);font-weight:200;font-size:min(4.6vw,7.6vh);line-height:.95;letter-spacing:-.04em">12×</div><div style="height:1px;background:var(--border-subtle);margin-top:auto"></div><p class="body-sm">[REQUIRED] What the metric means</p></div>
        <div style="display:flex;flex-direction:column;gap:.6vh"><div style="height:1px;background:var(--ink)"></div><div class="t-meta">Metric 02</div><div style="font-family:var(--sans);font-weight:200;font-size:min(4.6vw,7.6vh);line-height:.95;letter-spacing:-.04em">3.4h</div><div style="height:1px;background:var(--border-subtle);margin-top:auto"></div><p class="body-sm">[REQUIRED] What the metric means</p></div>
        <div style="display:flex;flex-direction:column;gap:.6vh"><div style="height:1px;background:var(--ink)"></div><div class="t-meta">Metric 03</div><div style="font-family:var(--sans);font-weight:200;font-size:min(4.6vw,7.6vh);line-height:.95;letter-spacing:-.04em;color:var(--accent)">100%</div><div style="height:1px;background:var(--border-subtle);margin-top:auto"></div><p class="body-sm">[REQUIRED] What the metric means</p></div>
      </div>
    </div>
  </div>
</section>
```

---

## Historical experimental area (disabled by default)

P23/P24 below are experimental layouts added early on to explore image/text mixes. They are not part of the original 22-slide layouts; do not use them for real decks by default. Unless the user explicitly says "我要实验新图文版式" (I want to try a new experimental image/text layout), use the S22 or S15/S16 image slots.

### P23 · Swiss Image Split · text-left/image-right / text-right/image-left (experimental, disabled by default)

**Use**: pairing one argument with a documentary photo, infographic, UI scene image or system diagram.
**Content type it fits**: **one core argument + one core image**. Suits "headline on the left + image evidence on the right" or "image on the left, explanation on the right". If the image is the star of the slide and needs KPIs, use P22; if there are several images, use P24.
**Skeleton**: head stacked vertically inside `.canvas-card` / main area `.swiss-img-split` in two columns (5:7, or reversed 7:5) / `.swiss-img-caption` below the image.
**Key classes**: `.swiss-img-split` `.swiss-img-copy` `.frame-img.r-16x10.fit-contain|cover` `.swiss-img-caption`
**Animation recipe**: `grid-reveal` — the head enters first, then the image and text blocks appear staggered
**Note**:
- The image usually lines up with the first line of body text, not with the top of the headline; you can add `padding-top:1vh` to `3vh` on the image column
- If you want the left content block to line up with the bottom of the right image, use `.swiss-img-split.align-image-bottom`; do not force it down with extra blank lines
- `.align-image-bottom` already has the bottom nav safe zone built in; do not push the image or caption further toward the bottom of the slide
- Avoid pointless dividers in the left content block; unless you need a sense of section, do not insert an extra `.rule`
- Infographics/UI images must use `.fit-contain`; documentary photos default to cover
- The right-hand image is wide, so the headline must not exceed 3 lines, and body text stays at 2-3 short paragraphs or 3 bullets

```html
<section class="slide light" data-animate="grid-reveal">
  <div class="canvas-card">
    <div class="chrome-min">
      <div class="l">Section · Visual Argument</div>
      <div class="r">23 / NN</div>
    </div>
    <div style="flex:1;padding:0;display:grid;grid-template-rows:auto 1fr;gap:5vh">
      <div data-anim="head" style="display:flex;flex-direction:column;gap:1.4vh">
        <div class="t-meta">Evidence · GPT-M 2.0</div>
        <h2 style="font-family:var(--sans),var(--sans-zh);font-weight:200;font-size:min(7vw,12vh);line-height:.96;letter-spacing:-.035em">[REQUIRED] One core argument</h2>
      </div>
      <div class="swiss-img-split align-image-bottom" data-anim="up">
        <div class="swiss-img-copy">
          <div class="t-cat" style="color:var(--accent)">Why it matters</div>
          <p class="lead" style="font-weight:300;max-width:36ch">[REQUIRED] 2-3 lines explaining how the image relates to the argument.</p>
          <div class="body" style="font-weight:300;color:var(--text-secondary)">[REQUIRED] 2-3 short bullets or one paragraph; keep it left-aligned with plenty of white space.</div>
        </div>
        <figure class="tile">
          <div class="frame-img r-16x10 fit-contain">
            <img src="images/23-visual-evidence.png" alt="[REQUIRED] Image description">
          </div>
          <figcaption class="swiss-img-caption"><strong>[REQUIRED] Image title</strong><span>16:10 · fit-contain</span></figcaption>
        </figure>
      </div>
    </div>
  </div>
</section>
```

---

### P24 · Swiss Evidence Grid · multi-image evidence wall (experimental, disabled by default)

**Use**: three images/screenshots/charts of the same type side by side, showing a chain of evidence or comparing several cases.
**Content type it fits**: **2-3 images of the same kind**. Suits redrawn UI screenshots, a three-part flowchart, three real-life case photos, three small data charts. Mixing different types breaks the order of Swiss style.
**Skeleton**: head stacked vertically / `.swiss-img-grid` three columns / every tile uses the same `.h-22` or `.h-26`.
**Key classes**: `.swiss-img-grid` `.frame-img.h-22|h-26` `.fit-contain` `.swiss-img-caption`
**Animation recipe**: `grid-reveal`
**Note**:
- Images in the same group must share the same ratio, height and margin density; do not mix one 16:9, one 4:3 and one long strip screenshot
- There must be a clear buffer between the headline area and the image area; the template's `.swiss-img-grid` has top spacing by default, so add `.tight` only when the outer grid already provides enough gap
- UI/infographics all use `.fit-contain`; photos all use cover
- If the user's original screenshots have messy ratios, first do a CleanShot X-style programmatic fit following `screenshot-framing.md`; only when they are too long, too narrow or the information needs restructuring should you use GPT-M 2.0 to regenerate a "screenshot redesign" at one shared ratio

```html
<section class="slide light" data-animate="grid-reveal">
  <div class="canvas-card">
    <div class="chrome-min">
      <div class="l">Section · Evidence Grid</div>
      <div class="r">24 / NN</div>
    </div>
    <div style="flex:1;padding:0;display:grid;grid-template-rows:auto 1fr;gap:6vh">
      <div data-anim="head" style="display:flex;flex-direction:column;gap:1.4vh">
        <div class="t-meta">Three visual proofs</div>
        <h2 style="font-family:var(--sans),var(--sans-zh);font-weight:200;font-size:min(6.6vw,11.6vh);line-height:.96;letter-spacing:-.035em">[REQUIRED] Three pieces of evidence, one conclusion</h2>
      </div>
      <div class="swiss-img-grid" data-anim="up">
        <figure class="tile"><div class="frame-img h-26 fit-contain"><img src="images/24-proof-a.png" alt="[REQUIRED]"></div><figcaption class="swiss-img-caption"><strong>01</strong><span>[REQUIRED] Evidence A</span></figcaption></figure>
        <figure class="tile"><div class="frame-img h-26 fit-contain"><img src="images/24-proof-b.png" alt="[REQUIRED]"></div><figcaption class="swiss-img-caption"><strong>02</strong><span>[REQUIRED] Evidence B</span></figcaption></figure>
        <figure class="tile"><div class="frame-img h-26 fit-contain swiss-lined"><img src="images/24-proof-c.png" alt="[REQUIRED]"></div><figcaption class="swiss-img-caption"><strong>03</strong><span>[REQUIRED] Key evidence</span></figcaption></figure>
      </div>
    </div>
  </div>
</section>
```

---

## Layout index (decision table for the LLM)

| Content intent | Recommended layout |
|---|---|
| Deck opening cover | P1 Cover |
| Comparing evolution / timeline (vertical) | P2 Vertical Timeline |
| One slogan / start of a section | P3 Statement / P10 Dot Matrix |
| Defining 6 concepts | P4 Six Cells |
| Three-step process (light) | P5 Three Sub-cards |
| 4 data points compared by visual height | P6 KPI Tower |
| Ranking 5-10 items | P7 H-Bar Chart |
| Before/After / two-track comparison | P8 Duo Compare |
| Closing the whole deck | P9 Closing Manifesto |
| Multi-step process (horizontal, 4-7 steps) | P11 Horizontal Timeline |
| Interim conclusion + full-width ink banner | P12 Manifesto + Banner |
| Going deeper on 3 equal concepts | P13 Three Forces Cards |
| Closed-loop process / self-learning cycle | P14 Loop Diagram |
| 8-12 item matrix + total figure | P15 Image Matrix |
| 6 small news-brief cards | P16 Multi-card Brief |
| Layered architecture / concentric system | P17 System Diagram |
| Three arguments + supporting data | P18 Why Now |
| 4 equally weighted features | P19 Four Cards |
| 4-6 rows of ledger-style KPIs | P20 Stacked Ledger |
| Product specs / benchmark | P21 Tech Spec |
| Case-study image + data to back it up | P22 Image Hero |
| Places / routes / relationships between where people lived | S08 + Swiss Map Component |
| One image explaining an argument / image/text mix | P23 Swiss Image Split |
| 2-3 images/screenshots/charts as a chain of evidence | P24 Swiss Evidence Grid |

---

## P0 principle for choosing layouts: the content data type must match the layout

> This is **the easiest place to go wrong** when writing a deck. The "shape" of content a layout carries is fixed: you must look at the content first and then choose the layout; **never pick a layout first and then invent content to force into it**.

| Content type | Must use | Strictly forbidden |
|---|---|---|
| Real quantified data (percentages/values) | P6 KPI Tower / P7 H-Bar / P20 Ledger / P21 Tech Spec | P3 / P4 / P10 / P13 (no-data layouts) |
| No data, purely qualitative claims | P3 / P10 Statement / P12 / P13 / P19 | ⚠️ **P7 H-Bar / P6 KPI Tower** (invented data gets spotted) |
| 4 equal items | P19 Four Cards / P6 (if there is data) | Do not pad it to 6 to use P4 |
| 6 equal items | P4 Six Cells / P16 Brief | Do not squeeze it to 4 to use P19 |
| 3 equal items | P5 Sub-cards / P13 Three Forces | |
| Before/After | P8 Duo Compare (must be exactly 2 items) | |
| Places/routes/city relationships | S08 + Swiss Map Component | A plain S04/S16 card list |
| Closed-loop structure | P14 Loop Diagram | P11 horizontal process (linear ≠ loop) |
| Three nested layers | P17 System Diagram | |
| Evolution over time (with data) | P2 Vertical Timeline | |
| Multi-step process (no data) | P11 Horizontal Timeline | |
| 8-12 items of the same kind | P15 Image Matrix | |
| Closing the deck | P9 Closing (only once per deck) | |
| 1 core image + one explanation | P23 Swiss Image Split | P22 (unless the image is the star and there are KPIs) |
| 2-3 images of the same kind | P24 Evidence Grid | P4/P16 (text cards, not image evidence) |

**Cautionary example**: using P7 H-Bar Chart to show **a concept list with no comparable percentages**, such as "smart completion / real-time collaboration / autonomous agents", and inventing numbers like 96/88/78 → **untrustworthy data, misused layout**. Content like this should use P2 (if there is a time dimension) or P3 Statement (if it is a claim).

---

## Common mistakes (P0 checks)

1. ❌ Adding `border-radius` to cards → ✅ must be square-cornered
2. ❌ Adding an outline on top of `.card-accent` → ✅ card fill types are mutually exclusive
3. ❌ Drawing your own SVG icons → ✅ use the online `lucide` library, angular style
4. ❌ Aligning timeline dots to the dashed line with grid `justify-self` → ✅ axis column fixed at 12px + dot absolutely positioned
5. ❌ Large text with no height limit (`13vw`) → ✅ always use the `min(Xvw, Yvh)` double constraint
6. ❌ ESC index thumbnails can't show animated content → ✅ add a visibility override CSS for cloned slides
7. ❌ Every slide uses the same fade-up recipe → ✅ one meaningful recipe per slide, tied to the graphic
8. ❌ Headline-to-card spacing < 5vh → ✅ section-level headings at least 9vh
9. ❌ 9px round decorative dots → ✅ 8×8 small square-cornered blocks / mono `t-meta` text
10. ❌ Decorative elements crossing the slide margins → ✅ strictly inside the grid, never touching the edge

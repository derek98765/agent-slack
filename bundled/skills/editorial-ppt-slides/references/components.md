# Component Reference · Components

This is the component manual for the `editorial-ppt-slides` skill. template.html already defines every style; this file only covers "what each component looks like and how to use it".

## Contents

- [Basic Slide Shell](#basic-slide-shell)
- [Typography](#typography)
- [Chrome & Foot](#chrome--foot)
- [Callout (quote box)](#callout-quote-box)
- [Stat (number grid)](#stat-number-grid)
- [Platform Card](#platform-card)
- [Rowline (table row)](#rowline-table-row)
- [Pillar Card](#pillar-card)
- [Tag & Kicker](#tag--kicker)
- [Figure (image frame)](#figure-image-frame)
- [Icons](#icons)
- [Ghost (giant background text)](#ghost-giant-background-text)
- [Highlight (marker pen)](#highlight-marker-pen)
- [Motion Animation System](#motion-animation-system)

---

## Basic Slide Shell

Every slide is a `<section class="slide ...">`. It must include a `data-theme` attribute (`light` or `dark`); the JS switches the background based on this attribute when the slide changes.

```html
<section class="slide light" data-theme="light">   <!-- Light slide -->
<section class="slide dark" data-theme="dark">     <!-- Dark slide -->
<section class="slide light hero" data-theme="light">  <!-- Hero slide: light + thin overlay lets the WebGL show through -->
<section class="slide dark hero" data-theme="dark">    <!-- Hero slide: dark + thin overlay -->
```

**Using light vs dark: alternate them**, switching theme every 2-3 slides; avoid more than 3 slides in a row of the same colour. When the slide changes, the WebGL background automatically cross-fades between the two shaders.

**Using the hero class**: add it only to visually led slides (cover, punchline slides, section transitions, ending). With `hero` the overlay drops to 12-16% and much of the WebGL background shows through, so do not put much text on hero slides.

---

## Typography

Font roles are the most important rule in this template; mixing them is strictly forbidden.

| Class | Use | Font |
|---|---|---|
| `.display` | Extra-large English (hero slides) | Playfair Display 700, 11vw |
| `.display-zh` | Extra-large Chinese headline | Noto Serif SC 700, 7.8vw |
| `.h1-zh` | Slide main headline | Noto Serif SC 700, 4.6vw |
| `.h2-zh` | Subheading | Noto Serif SC 600, 3.2vw |
| `.h3-zh` | Pipeline step heading | Noto Serif SC 500, 1.9vw |
| `.lead` | Lead paragraph (larger than body) | Noto Serif SC 400, 1.9vw |
| `.body-zh` | **Body text / descriptions (sans-serif)** | Noto Sans SC 400, 1.22vw |
| `.body-serif` | Body text (serif) | Noto Serif SC 400, 1.3vw |
| `.kicker` | Section cue (above the headline) | IBM Plex Mono, 12px uppercase |
| `.meta` | Metadata labels | IBM Plex Mono, 0.88vw uppercase |
| `.big-num` | Giant numbers | Playfair Display 800, 10vw |
| `.mid-num` | Medium numbers | Playfair Display 700, 5.5vw |

**Core rules**:
- **Serif** (`serif-zh` / `serif-en`): headlines, key punchlines, numbers; for "visual accents"
- **Sans-serif** (`sans-zh`): body descriptions, long reading passages; for "information density"
- **Monospace** (`mono`): the English labels in kicker, meta and foot; for "decorative rhythm"

**Emphasis techniques**:
- `<em class="en">English word</em>`: renders the English word in Playfair Display italic (looks great)
- `<em style="opacity:.65">phrase</em>`: fades out the second half of a headline to create rhythm

---

## Chrome & Foot

The metadata strips at the top and bottom of each slide. Almost every slide should have them.

```html
<div class="chrome">
  <div class="left">
    <span>Act One · Hard Data</span>
    <span class="sep"></span>
    <span>Act I</span>
  </div>
  <div class="right"><span>02 / 27</span></div>
</div>

<!-- ... slide body ... -->

<div class="foot">
  <div class="title">Project · CodePilot　|　github.com/codepilot</div>
  <div>Act I · Dev Numbers</div>
</div>
```

**Rules**:
- `chrome.right` always holds the slide number `NN / TOTAL` (TOTAL is the total number of slides)
- `foot.title` is the description in the deck's language (Chinese in a Chinese deck); `foot.right` is the English act marker
- Together, chrome and foot form the magazine-feel "running head and footer"

---

## Callout (quote box)

Shows a punchline / key point / someone else's quote.

```html
<div class="callout" style="max-width:80vw">
  <div class="q-big">"Three years ago, this<br>would have taken a ten-person team a year."</div>
  <span class="cite">— One observer's verdict</span>
</div>
```

Variants:
- Without a cite: just remove the `<span class="cite">`
- With an English punchline: `<em class="en">"Thin Harness, Fat Skills."</em>`
- On a hero slide: add `style="position:relative;z-index:2"` to the outer element (so the background overlay does not cover it)

---

## Stat (number grid)

Shows data metrics; usually paired with `.grid-6` / `.grid-4`.

```html
<div class="grid-6">
  <div class="stat">
    <span class="m">Duration</span>
    <span class="n">64<em style="font-size:.4em;opacity:.5;font-style:normal"> days</em></span>
    <span class="l">From zero to now</span>
  </div>
  <!-- ... more stats ... -->
</div>
```

Three-part structure: `.m` small monospace label → `.n` giant number → `.l` description. The unit after the number goes in an `<em>` shrunk to 0.4em at opacity 0.5.

**Common layout containers**:
- `.grid-6`: 3×2 grid (most common, 6 stats)
- `.grid-4`: 2×2 grid (4 stats)
- `.grid-3`: a single row split in 3 (3 stats / pillars)

---

## Platform Card

Shows a social platform / channel + follower count.

```html
<div class="plat">
  <div class="sub">Weibo</div>
  <div class="name">微博</div>
  <div class="nb">289K</div>
</div>
```

Optional fourth line (extra note):
```html
<div class="body-zh" style="font-size:max(11px,.8vw);opacity:.5;margin-top:.6vh">
  Includes Xiaolvshu cross-posts
</div>
```

**"Also On" variant** (additional platforms):
```html
<div class="plat" style="border-top-style:dashed;opacity:.72">
  <div class="sub">Also On</div>
  <div class="body-zh" style="font-weight:600;margin-top:.8vh">
    Bilibili　·　Zhihu
  </div>
</div>
```

---

## Rowline (table row)

List-style content, one item per row.

```html
<div class="rowline">
  <div class="k">CLAUDE.md</div>
  <div class="v">How you should work — behaviour rules + work preferences + things not to do</div>
  <div class="m">EMPLOYEE · HANDBOOK</div>
</div>
```

Three-column structure: `.k` serif keyword · `.v` body description · `.m` monospace label (right-aligned). The first and last rowline automatically get top and bottom borders.

**Variant: 2 columns**: `style="grid-template-columns:1fr 3fr"` drops the `.m` column.

---

## Pillar Card

A three-pillar structure, often used on "concepts side by side" slides.

```html
<div class="grid-3">
  <div class="pillar">
    <div class="ic">01</div>
    <div class="t">Three-layer<br>doc system</div>
    <div class="d">CLAUDE.md<br>+ project knowledge base<br>+ guardrail files</div>
  </div>
  <!-- ... more pillars ... -->
</div>
```

**Pillar with an icon (for slides that need emphasis)**:
```html
<div class="pillar" style="padding:4vh 2vw;border:1px solid currentColor;border-color:rgba(10,10,11,.2)">
  <div class="ic"><i data-lucide="compass" class="ico-lg"></i></div>
  <div class="t">Judgement</div>
  <div class="d">The authority on decisions and direction.<br>Trade-offs, taste, sense of direction.</div>
</div>
```

`.ic` can be an index (`01 / 02 / 03` or `A. / B. / C.`) or a Lucide icon.

---

## Tag & Kicker

**Kicker** is the small cue text above a headline (monospace, all caps, small size):
```html
<div class="kicker">The last 64 days · Dev</div>
<div class="h1-zh">One person. What got done.</div>
```

**Tag** is a standalone label capsule (with a border):
```html
<div style="display:flex;gap:1.6vw;flex-wrap:wrap">
  <div class="tag">Up at 10 a.m.</div>
  <div class="tag">Gym on Tue / Thu afternoons</div>
  <div class="tag">Evenings: still TV · games</div>
</div>
```

---

## Figure (image frame)

**This is the component in this template where pitfalls are most common. Follow the rules below without fail**.

### Basic structure

```html
<figure class="tile">
  <div class="frame-img" style="height:26vh">
    <img src="images/xxx.png" alt="description">
  </div>
  <figcaption class="frame-cap">
    <span class="pf">Twitter · X</span>
    <span class="nb">137K</span>
  </figcaption>
</figure>
```

### Key constraints (hard-won lessons; do not break them)

1. **Image grids must use a fixed height with `height:Nvh`**, never `aspect-ratio`.
   - Why: aspect-ratio inside a grid easily overflows the parent container, so the images pile up.
   - Recommended sizes: `.h-16` (small panels) / `.h-18` (compact strips) / `.h-22` (standard grid) / `.h-26` (featured) / `.h-28` (large image).
   - A single main image can use the template's ratio classes: `.r-16x9` / `.r-16x10` / `.r-4x3` / `.r-3x2` / `.r-3x4` / `.r-1x1`.
   - Images in the same group must use one shared height class; do not mix one at `25vh` with another at `21vh`.

2. **`object-position:top center` (already set in the CSS)**: only the bottom may be cropped.
   - Cropping the left, right or top is strictly forbidden: that is the area carrying the image's core identity.

3. **For several images in a grid, use an inline grid instead of `grid-3`**:
   ```html
   <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1vh 1.2vw">
     <figure class="tile">...</figure>
     <figure class="tile">...</figure>
     <figure class="tile">...</figure>
   </div>
   ```

4. **Align images with the rest of the layout**: use the grid structures `.grid-2-7-5` / `.grid-2-6-6` / `.grid-2-8-4`, which align to the top naturally. Do not give images `align-self:end`.

5. **Infographics / screenshot redesigns**: also add `.fit-contain` to the `.frame-img`, so text and labels inside the image are not cropped.

6. **When the user's original screenshot has the wrong ratio**: prefer CleanShot X-style programmatic fitting as described in `screenshot-framing.md`; only when the screenshot is too long, too narrow, or its information needs restructuring should you regenerate it as a "screenshot redesign / UI scene image".

### Frame Caption variants

```html
<!-- Standard: figure name on the left, number on the right -->
<figcaption class="frame-cap">
  <span class="pf">Twitter · X</span>
  <span class="nb">137K</span>
</figcaption>

<!-- With an index number -->
<figcaption class="frame-cap">
  <span class="idx">01</span>
  <span class="pf">AI polish</span>
  <span>Polish</span>
</figcaption>
```

### Image placeholder (placeholder during the design stage)

When an image is not ready yet, hold its place with a dashed box:
```html
<div class="img-slot r-4x3">  <!-- r-4x3 / r-16x9(default) / r-3x2 / r-1x1 -->
  <span class="plus">+</span>
  <span class="label">GitHub screenshot goes here</span>
</div>
```

---

## Icons

**Emoji are strictly forbidden**. Use Lucide via CDN (template.html already loads it).

```html
<i data-lucide="compass" class="ico-lg"></i>     <!-- Large icon (for pillars) -->
<i data-lucide="target" class="ico-md"></i>      <!-- Medium icon (for list items) -->
<i data-lucide="check-circle" class="ico-sm"></i>  <!-- Small icon (for inline use) -->
```

**Common Lucide icon names** (grouped by meaning):

- Judgement: `compass`, `target`, `crosshair`, `search-check`
- Relationships: `share-2`, `users`, `network`, `link`, `handshake`
- Brand: `crown`, `gem`, `award`, `star`, `badge-check`
- Process: `workflow`, `route`, `arrow-right-left`, `repeat`
- Data: `grid-2x2`, `bar-chart-3`, `trending-up`, `activity`
- Aesthetics: `palette`, `brush`, `eye`, `sparkles`
- Right / wrong: `check-circle`, `x-circle`, `check`, `x`
- Direction: `arrow-right`, `arrow-up-right`, `corner-down-right`

**Icon + text inline**:
```html
<div class="h3-zh" style="display:flex;align-items:center;gap:.8em">
  <i data-lucide="target" class="ico-md"></i>
  Judgement — what is worth writing
</div>
```

---

## Ghost (giant background text)

Used as "decorative background text" at very low opacity, to build the magazine feel.

```html
<div class="ghost" style="right:-6vw;top:-8vh">BUT</div>
<div class="ghost" style="left:-8vw;bottom:-18vh;font-style:italic">Harness</div>
```

- Size 34vw, opacity 0.06
- Common positions: `right:-6vw;top:-8vh` (spilling off the top right) / `left:-8vw;bottom:-18vh` (spilling off the bottom left)
- Content: English words or numbers (section numbers 01/02/03, keywords BUT/NOW/HERE)

**Note**: on a slide that uses ghost, give the other content `position:relative;z-index:2` so it is not pushed underneath.

---

## Highlight (marker pen)

A "highlighter pen" effect for inline phrases:

```html
<span class="hi">not</span>
<span class="hi">a one-off burst</span>
```

It draws a semi-transparent highlight bar under the text. Dark themes use a light bar, light themes a dark bar (already handled in the CSS).

**When to use**: only on the 1-3 key words; do not use it over large areas.

---

## Motion Animation System

The whole deck has slide entrance animations on by default, powered by Motion One (the vanilla version of Framer Motion, about 4KB).

### How it loads

The module script at the bottom of `assets/template.html` first tries the **local** `assets/motion.min.js`; if that fails it falls back to the **jsdelivr CDN**; if both fail it forces every element with `data-anim` to `opacity:1`, so content is always readable and the presentation does not depend on the network.

```js
// Core loader in the template (no changes needed)
let motion;
try { motion = await import('./assets/motion.min.js'); }
catch(e1) {
  try { motion = await import('https://cdn.jsdelivr.net/npm/motion@11.11.17/+esm'); }
  catch(e2) {
    document.querySelectorAll('[data-anim]').forEach(el=>{el.style.opacity='1';el.style.transform='none'});
  }
}
```

### Driven by data attributes

You only need to add two kinds of attribute in the HTML:

```html
<!-- 1. Choose a recipe on the section (optional; defaults to cascade, or hero automatically) -->
<section class="slide light" data-animate="quote">

<!-- 2. Add data-anim to elements that need an entrance (optional values: left/right/line/step/divider) -->
<h1 class="h-xl" data-anim>Headline</h1>
<div class="stat-card" data-anim>...</div>
<div data-anim="left">Left column content</div>
<span data-anim="line" style="display:block">First line of the quote</span>
```

### The 5 recipes at a glance

| recipe | How it is triggered | Behaviour | Typical layout |
|---|---|---|---|
| `cascade` (default) | This is the value when no `data-animate` is added | Every `data-anim` fades in with a stagger, 75ms/step | Layout 3 / 4 / 5 / 10 |
| `hero` | `.hero` slides use it automatically | Slow stagger, more ceremonial, 160ms/step | Layout 1 / 2 / 7 |
| `quote` | `data-animate="quote"` | Other elements appear first, then `data-anim="line"` lines are revealed one by one at 550ms intervals | Layout 8 |
| `directional` | `data-animate="directional"` | `data-anim="left"` slides in from the left → divider → `data-anim="right"` slides in from the right | Layout 9 |
| `pipeline` | `data-animate="pipeline"` | When the slide comes up, steps stay at 15% opacity; →/Space/scroll lights them up one by one, and only the last step lets the deck move on | Layout 6 |

### Decision tree for choosing a slide's recipe

1. **Is it a `.hero` slide?** → no `data-animate` needed; it uses `hero` automatically
2. **Is it a big-quote punchline slide?** → `data-animate="quote"`, each line as `<span data-anim="line" style="display:block">`
3. **Is it a left/right Before/After comparison?** → `data-animate="directional"`, left column `data-anim="left"`, right column `data-anim="right"`
4. **Is it a step-by-step pipeline walkthrough?** → `data-animate="pipeline"`, each step `data-anim="step"`
5. **Every other content slide** → add nothing; it uses `cascade` automatically

### Which elements should get `data-anim`?

- ✅ Every block with its own meaning: kicker / h1 / h-xl / lead / callout / stat-card / figure / tag / rowline
- ✅ Each column in a multi-column structure, so they fade in column by column rather than all at once
- ❌ Do not add it to containers (`.grid-6` / `.frame`); only to leaf elements
- ❌ Do not add it to every `<li>`; adding it at the `<ul>` level is usually enough
- ❌ If a slide should have no animation at all (e.g. a transition slide), just add no `data-anim` anywhere on it; Motion One only acts on marked elements

### Common questions

- **An image flashes before it appears?** This is expected: the animation triggers midway through the slide change (at 450ms)
- **A Pipeline slide is stuck and won't move on?** That's correct: press → to light up the steps one by one; once all are lit, press → again to change slides
- **Content doesn't show even when static?** Check that motion.min.js is in `assets/`, or look for errors in the browser console

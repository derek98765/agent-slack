# Slide Layout Library (Layouts)

This document collects the 10 most-used slide layout skeletons. Each one is a complete, paste-ready `<section class="slide ...">...</section>` code block: just replace the copy and images.

---

## ⚠️ Read before generating (Pre-flight)

### A. Class names must come from template.html

Every class layouts.md uses (`h-hero` / `h-xl` / `h-sub` / `h-md` / `lead` / `meta-row` / `stat-card` / `stat-label` / `stat-nb` / `stat-unit` / `stat-note` / `pipeline-section` / `pipeline-label` / `pipeline` / `step` / `step-nb` / `step-title` / `step-desc` / `grid-2-7-5` / `grid-2-6-6` / `grid-2-8-4` / `grid-3-3` / `grid-6` / `grid-3` / `grid-4` / `frame` / `frame-img` / `img-cap` / `callout` / `callout-src` / `kicker`) is predefined in the `<style>` block of `assets/template.html`.

**Do not invent new class names**. If you must customise something, write it inline with `style="..."`. Before generating, if you are unsure whether a class exists, grep template.html to confirm.

### B. Image ratio rules (very important)

**Always use standard ratios**, never an original image's odd ratio such as `aspect-ratio: 2592/1798`:

| Situation | Recommended ratio | How to write it |
|------|---------|------|
| Text-left/image-right main image | 16:10 or 4:3 | `.frame-img.r-16x10` or `.frame-img.r-4x3` |
| Image grid (comparing several images) | One shared size | `.frame-img.h-22` / `.frame-img.h-26`; no aspect-ratio |
| Group of small panels | One shared size | `.frame-img.h-16` / `.frame-img.h-18`; the same group must share one height |
| Small image left + text right | 1:1 or 3:2 | `.frame-img.r-1x1` or `.frame-img.r-3x2` |
| Full-screen hero visual | 16:9 | `.frame-img.r-16x9` |
| Infographic / screenshot redesign | 16:9 or 16:10 | `.frame-img.r-16x9.fit-contain` or `.frame-img.r-16x10.fit-contain` |
| Small inline illustration in an image/text mix | 3:2 or 3:4 | `.frame-img.r-3x2` or `.frame-img.r-3x4` |

Images must be wrapped in `<figure class="frame-img">`. By default photos get `object-fit:cover + object-position:top center`, so only the bottom is cropped, never the top, left or right. Infographics and screenshot redesigns must add `.fit-contain` so no text or labels get cropped.

### B2. Vertical alignment of images and content

Images should line up with the body-text area, not stick to the top of the headline by default. This matters most on text-left/image-right and image/text mix slides:

- If the left column is kicker + headline + body text + callout, the right-column image usually starts at the height of the body text; you can give the image `style="margin-top:7vh"` to `9vh`
- If the image is an infographic or UI scene image, prefer aligning it with the first line of body text or the explanatory text; do not make it flush with the top of an extra-large headline
- If a screenshot / UI scene image turns into a very long strip on a landscape slide, do not stretch it to full width; switch to an extra-wide landscape asset, or split it into 2-3 partial panels laid out together
- Multi-image panels must use one shared height class; do not mix `h-16` / `h-22` or hand-write different `height` values

### B3. Spacing between headline and body text

- Two-part slides (headline at the top + long body text / quote / chart below) must leave clear space between the headline and the content; `margin-top:6vh` to `8vh` is recommended
- Slides with a centred headline must centre the main headline horizontally on the slide, using `.center` or `text-align:center; margin-inline:auto`
- Complex content slides (headline + small heading + detailed content) must separate the headline from the content below into layers; the content below uses a grid or rowline aligned to both left and right edges, not everything stacked on one central axis

### C. Image positioning rules (keep images from piling up at the very bottom of the slide, hidden by the browser toolbar)

**Wrong** (pitfalls already hit; do not repeat them):
- Using `align-self:end` in a non-grid container: `align-self` does nothing outside flex/grid, so the image drops to the end of the document flow and piles up at the bottom
- Using `position:absolute + bottom:0` to "pin" an image to the bottom: it gets covered by the bottom `.foot` and the `#nav` dots
- Giving a single image only `height:N vh` with no `max-height`: on low-resolution screens it overflows the viewport

**Right**:
- Image/text mixes **must use the grid structure of `.frame.grid-2-7-5`** (or `.grid-2-6-6` / `.grid-2-8-4`)
- The grid container defaults to `align-items:start` (already set in the template), so images naturally sit at the top of their cell
- If you need "the image's bottom aligned with the left column's callout": **make the left column a flex column + `justify-content:space-between`** (so the callout sits at the bottom of the left column by itself), and **just leave the right-column figure at align-items:start**; do not add `align-self:end`
- Adding an inline `style="padding-top:6vh"` to every grid parent container is recommended, to give the headline area room to breathe

### D. Theme colours and theme rhythm

- Choose the theme colours from the 5 presets in `references/themes.md`; custom hex values are not allowed
- Theme rhythm (which of light / dark / hero light / hero dark each slide uses) has hard rules in the "Theme rhythm planning" section below; you must read it before generating
- Decide both before choosing layouts, to avoid rework

### E. Animation system (on by default · powered by Motion One)

**Core mechanism**: the module script at the bottom of template.html triggers entrance animations when the slide changes. Every element with `data-anim` starts invisible; when its slide comes up, Motion One fades them in one by one.

**Animation strategy**: add `data-animate="<recipe>"` to the `<section>` to choose the animation style; add `data-anim` to every element that needs an entrance animation (optionally with a value such as `left` / `right` / `line` / `step`).

| recipe | Usage | Good for layouts |
|---|---|---|
| Default (cascade) | Add nothing; elements cascade in automatically | Most content slides (Layout 3 / 4 / 5 / 10) |
| `hero` | Turns on automatically for `.hero` slides; slower, more ceremonial pace | Layout 1 / 2 / 7 (all hero slides) |
| `quote` | Reveals one line at a time, slow pace (550ms stagger) | Layout 8 Big Quote |
| `directional` | Left slides in → divider → right slides in; for comparisons | Layout 9 Before/After |
| `pipeline` | Advanced by hand: press →/Space to light up one step at a time | Layout 6 Pipeline |

**Fallback**: if motion.min.js fails to load both locally and from the CDN, the script forces every `data-anim` element to `opacity:1`, so content is always readable.

**Slides that need no animation**: if a slide should skip animation entirely, just add no `data-anim` at all; Motion One only acts on marked elements.

---

## 0. Basic structure (the same for every slide)

```html
<section class="slide [light|dark|hero light|hero dark]">
  <div class="chrome">
    <div>Context label · Sub-label</div>
    <div>ACT · Slide number / Total slides</div>
  </div>
  <!-- Main content -->
  <div class="foot">
    <div>Slide description · Page Description</div>
    <div>— · —</div>
  </div>
</section>
```

- Non-hero slides should get the `light` or `dark` theme; hero slides get `hero light` or `hero dark` (these take part in the WebGL theme interpolation)
- `chrome` and `foot` are optional but recommended: the metadata in the four corners
- **Hero slides are for section covers / openings / closings / transitions**; non-hero slides are for the body of the talk

### ⚠️ Do not write the same sentence in chrome and kicker

This is the most common content-duplication problem. The two belong to completely different dimensions of meaning:

| Position | Role | Nature of the content | Examples |
|------|------|---------|------|
| `.chrome` top left | **Magazine running head / navigation metadata** | A stable "column name" or "section category"; may be the same across several slides | "Act II · Workflow" / "Data · Result" / "lukew.com · 2026.04" |
| `.chrome` top right | **Slide number + act number** | Fixed format | "Act II · 15 / 25" |
| `.kicker` | **A lead-in line unique to this slide** | A "small prefix" to the headline, like the one line above a magazine headline; should differ on every slide | "BUT" / "One person. What got done." / "Phase 01 · Design phase" |

**Counter-example** (pitfall already hit): chrome says "Design First · Design leads" and the kicker says "Phase 01 · Design phase": the meaning repeats, and readers immediately feel it was AI-generated.

**Right**: chrome is a **column label** (stable, reusable across slides); kicker is **this slide's hook** (short, dramatic). The two complement each other; they are not translations of each other.

### ⚠️ Theme rhythm planning (must read · must do before generating)

**Core mechanism**: every slide's `<section>` must carry one of `light` / `dark` / `hero light` / `hero dark`. The JS infers the theme from the class and decides whether body gets `light-bg`, which switches which of the two WebGL canvases (dark / light) is in front. No theme, or a custom name = the fallback goes wrong.

#### Default theme by layout

| Layout | Default theme | Reason |
|---|---|---|
| 1. Hero Cover | `hero dark` | A ceremonial opening; a dark background hits hard |
| 2. Act Divider | `hero dark` and `hero light` **must alternate** | Breathing rhythm |
| 3. Big Numbers Grid (data) | `light` | Numbers need a paper-white background; when several acts fire in a row you can occasionally insert `dark` |
| 4. Quote + Image (text left, image right) | **Alternate `light` / `dark`** | The main driver of content-slide rhythm |
| 5. Image Grid | `light` | Screenshots need a light background |
| 6. Pipeline | `light` | Flowcharts need clarity |
| 7. Question slide | `hero dark` | Strong visual impact by default |
| 8. Big Quote | **Prefer `dark`**, occasionally `light` | A punchline gets its ceremony from a dark background |
| 9. Comparison slide | `light` | Two columns need clarity |
| 10. Image/text mix | **Alternate `light` / `dark`** | Rhythm |

#### Rhythm hard rules (grep self-check after generating)

- ❌ **Forbidden**: 3 or more slides in a row with the same theme (this includes stacked light and stacked dark)
- ❌ **Forbidden**: a deck of 8 or more slides without at least 1 `hero dark` + 1 `hero light`
- ❌ **Forbidden**: a whole deck with only `light` content slides and no `dark` content slides: it looks flat, with no room to breathe
- ✅ **Recommended**: insert 1 hero slide every 3-4 slides (cover / act divider / question / big quote)

#### 8-slide rhythm template (use as is)

| Slide | Theme | Layout | Notes |
|---|---|---|---|
| 1 | `hero dark` | Cover | Opening |
| 2 | `light` | Big numbers | Throw out the data |
| 3 | `dark` | Text-left/image-right | Contrast / story |
| 4 | `light` | Pipeline | Process |
| 5 | `hero light` | Act Divider | Breathing room |
| 6 | `dark` | Text-left/image-right or Big Quote | |
| 7 | `hero dark` | Question slide | Open-question close |
| 8 | `light` | Big Quote / ending | Wrap-up |

**Draw this table and agree on it first, then start writing slides**. Skipping the planning and pasting skeletons straight in = everything ends up light.

---

## Layout 1: Hero Cover

```html
<section class="slide hero dark">
  <div class="chrome">
    <div>A Talk · 2026.04.22</div>
    <div>Vol.01</div>
  </div>
  <div class="frame" style="display:grid; gap:4vh; align-content:center; min-height:80vh">
    <div class="kicker" data-anim>Private Salon · Li Jigang</div>
    <h1 class="h-hero" data-anim>One-Person Company</h1>
    <h2 class="h-sub" data-anim>The Organisation Folded by AI</h2>
    <p class="lead" style="max-width:60vw" data-anim>
      One AI creator: 110K lines of code in 64 days, publishing steadily on 9 platforms, with almost no change to the pace of life.
    </p>
    <div class="meta-row" data-anim>
      <span>歸藏 Guizang</span><span>·</span><span>Independent creator / author of CodePilot</span>
    </div>
  </div>
  <div class="foot">
    <div>A talk about AI · organisations · individuals</div>
    <div>— 2026 —</div>
  </div>
</section>
```

**Key points**:
- Use `hero dark` so the WebGL background shows through across most of the slide
- `h-hero` is the largest size (10vw); here it is the headline as the main visual
- Use `min-height:80vh + align-content:center` to centre the whole content block vertically
- No slide number is needed in `.chrome`; the cover stands on its own

---

## Layout 2: Act Divider

```html
<section class="slide hero light">
  <div class="chrome">
    <div>Act One · Hard Data</div>
    <div>Act I · 01 / 25</div>
  </div>
  <div class="frame" style="display:grid; gap:6vh; align-content:center; min-height:80vh">
    <div class="kicker" data-anim>Act I</div>
    <h1 class="h-hero" style="font-size:8.5vw" data-anim>Hard Data</h1>
    <p class="lead" style="max-width:55vw" data-anim>
      Numbers first, then the method.
    </p>
  </div>
  <div class="foot">
    <div>Act One prelude</div>
    <div>— · —</div>
  </div>
</section>
```

**Key points**:
- Minimal: just kicker + headline + one line of lead-in
- The dividers of different acts can alternate `hero light` / `hero dark` to create rhythm
- The `h-hero` size can be adjusted from 10vw to 8.5vw to suit the headline length

---

## Layout 3: Big Numbers Grid

```html
<section class="slide light">
  <div class="chrome">
    <div>The last 64 days · Dev</div>
    <div>Act I / Dev · 02 / 25</div>
  </div>
  <div class="frame" style="padding-top:6vh">
    <div class="kicker" data-anim>One person. What got done.</div>
    <h2 class="h-xl" data-anim>The last 64 days</h2>
    <p class="lead" style="margin-bottom:5vh" data-anim>From zero to open-source CodePilot.</p>

    <div class="grid-6" style="margin-top:6vh">
      <div class="stat-card" data-anim>
        <div class="stat-label">Duration</div>
        <div class="stat-nb">64 <span class="stat-unit">days</span></div>
        <div class="stat-note">From zero to now</div>
      </div>
      <div class="stat-card" data-anim>
        <div class="stat-label">Lines of Code</div>
        <div class="stat-nb">110K+</div>
        <div class="stat-note">Written line by line to 110K+</div>
      </div>
      <div class="stat-card" data-anim>
        <div class="stat-label">GitHub Stars</div>
        <div class="stat-nb">5,166</div>
        <div class="stat-note">One open-source repo</div>
      </div>
      <div class="stat-card" data-anim>
        <div class="stat-label">Downloads</div>
        <div class="stat-nb">41K+</div>
        <div class="stat-note">Installed on tens of thousands of computers</div>
      </div>
      <div class="stat-card" data-anim>
        <div class="stat-label">AI Providers</div>
        <div class="stat-nb">19</div>
        <div class="stat-note">Connected across platforms</div>
      </div>
      <div class="stat-card" data-anim>
        <div class="stat-label">Commits</div>
        <div class="stat-nb">608+</div>
        <div class="stat-note">No collaborators</div>
      </div>
    </div>
  </div>
  <div class="foot">
    <div>Project · CodePilot　|　github.com/codepilot</div>
    <div>Act I · Dev Numbers</div>
  </div>
</section>
```

**Key points**:
- A 3×2 or 4×2 grid is the most stable (see `.grid-6`)
- Every `stat-card` has a fixed structure: label (small English text) → nb (big number) → note (annotation)
- Keep numbers to 2-3 characters (longer ones overflow); abbreviate with K / M
- Leave at least 5vh of buffer above so the headline area grabs attention first

---

## Layout 4: Quote + Image (text left, image right)

```html
<section class="slide light">
  <div class="chrome">
    <div>Identity Contrast · The Twist</div>
    <div>03 / 25</div>
  </div>
  <div class="frame grid-2-7-5" style="padding-top:6vh">
    <!-- Left column: headline + body text + callout; the flex column keeps the callout at the bottom of the column -->
    <div style="display:flex; flex-direction:column; justify-content:space-between; gap:3vh">
      <div>
        <div class="kicker" data-anim>BUT</div>
        <h2 class="h-xl" style="white-space:nowrap; font-size:7.2vw" data-anim>
          I'm not a programmer.
        </h2>
        <p class="lead" style="margin-top:3vh" data-anim>
          I haven't written a line of code since university. For the past ten years I've done UI design and AI visual effects.
        </p>
      </div>
      <div class="callout" data-anim>
        "Three years ago, this<br>
        would have taken a ten-person team a year."
        <div class="callout-src">— One observer's verdict</div>
      </div>
    </div>
    <!-- Right column: image at a standard 16/10 ratio + max-height; no align-self:end -->
    <figure class="frame-img r-16x10" data-anim>
      <img src="images/codepilot.png" alt="CodePilot product screenshot">
      <figcaption class="img-cap">CodePilot · Product screenshot</figcaption>
    </figure>
  </div>
  <div class="foot">
    <div>Page 03 · I'm not a programmer</div>
    <div>— · —</div>
  </div>
</section>
```

**Key points**:
- Use `grid-2-7-5` (7 parts left, 5 parts right); `align-items:start` is already preset in the template
- **Left column**: flex column + `justify-content:space-between`: the headline sits at the top and the callout naturally sits at the bottom
- **Right-column image**: **do not add `align-self:end`**. It slides the image to the bottom of the cell, where the browser toolbar covers it on low-resolution screens
- Images must use the **standard ratio classes `.r-16x10` or `.r-4x3`**, never an original image's odd ratio (like `2592/1798`)

---

## Layout 5: Image Grid (comparing several images)

```html
<section class="slide light">
  <div class="chrome">
    <div>Follower evidence by platform</div>
    <div>Act I / Ops · 05 / 27</div>
  </div>
  <div class="frame" style="padding-top:5vh">
    <div class="kicker" data-anim>Proof · Follower evidence</div>
    <h2 class="h-xl" data-anim>10 platforms · 6 screenshots</h2>

    <div class="grid-3-3" style="margin-top:4vh">
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/weibo.png" alt="Weibo 289K">
        <figcaption class="img-cap">Weibo · 289K</figcaption>
      </figure>
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/twitter.png" alt="Twitter 137K">
        <figcaption class="img-cap">Twitter · 137K</figcaption>
      </figure>
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/wechat.png" alt="WeChat Official Account 96K">
        <figcaption class="img-cap">WeChat Official Account · 96K</figcaption>
      </figure>
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/jike.png" alt="Jike 26K">
        <figcaption class="img-cap">Jike · 26K</figcaption>
      </figure>
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/xhs.png" alt="Xiaohongshu 19K">
        <figcaption class="img-cap">Xiaohongshu · 19K</figcaption>
      </figure>
      <figure class="frame-img" style="height:26vh" data-anim>
        <img src="images/douyin.png" alt="Douyin 10K">
        <figcaption class="img-cap">Douyin · 10K</figcaption>
      </figure>
    </div>
  </div>
  <div class="foot">
    <div>Screenshots taken · 2026.04</div>
    <div>Page 05 · Follower evidence</div>
  </div>
</section>
```

**Key points**:
- The key: every `frame-img` must have a hard-coded `height:NNvh` (do not use `aspect-ratio`), or the grid overflows
- Images automatically get `object-fit:cover + object-position:top`, so only the bottom is cropped
- Hold them in `.grid-3-3` (3×2) or `.grid-3` (3×1)

---

## Layout 6: Two-column Pipeline

```html
<section class="slide light" data-animate="pipeline">
  <div class="chrome">
    <div>How I Work · Workflow</div>
    <div>Act II · 15 / 27</div>
  </div>
  <div class="frame">
    <div class="kicker">Pipeline · Production line</div>
    <h2 class="h-xl">Two Pipelines</h2>

    <!-- Group 1: text side -->
    <div class="pipeline-section">
      <div class="pipeline-label">Text side · Text Pipeline</div>
      <div class="pipeline">
        <div class="step" data-anim="step">
          <div class="step-nb">01</div>
          <div class="step-title">Draft</div>
          <div class="step-desc">AI writes the first draft</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">02</div>
          <div class="step-title">Polish</div>
          <div class="step-desc">AI polishes out the AI tone</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">03</div>
          <div class="step-title">Morph</div>
          <div class="step-desc">AI reshapes it for Twitter / Xiaohongshu</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">04</div>
          <div class="step-title">Illustrate</div>
          <div class="step-desc">AI makes the infographics</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">05</div>
          <div class="step-title">Distribute</div>
          <div class="step-desc">One click to 9 platforms</div>
        </div>
      </div>
    </div>

    <!-- Group 2: video side -->
    <div class="pipeline-section">
      <div class="pipeline-label">Visuals · Video side · Video Pipeline</div>
      <div class="pipeline">
        <div class="step" data-anim="step">
          <div class="step-nb">06</div>
          <div class="step-title">Cut</div>
          <div class="step-desc">AI edits the video</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">07</div>
          <div class="step-title">Wrap</div>
          <div class="step-desc">AI handles the packaging</div>
        </div>
        <div class="step" data-anim="step">
          <div class="step-nb">08</div>
          <div class="step-title">Cover</div>
          <div class="step-desc">AI makes the cover</div>
        </div>
      </div>
    </div>
  </div>
  <div class="foot">
    <div>Page 15 · My content factory</div>
    <div>Workflow</div>
  </div>
</section>
```

**Key points**:
- Group with `.pipeline-section` + use `.pipeline-label` as the group heading
- The two groups are separated by 3.6vh of spacing + a thin divider on top (already preset in the CSS)
- Every step has the fixed structure nb → title → desc
- There is no limit on the number of steps, but keep one row to ≤5; otherwise move to a second pipeline
- **Animation**: add `data-animate="pipeline"` to the `<section>` and `data-anim="step"` to every `.step`. When this slide comes up, the steps start at `opacity:.15`; each press of →/Space/scroll-down lights up one step; **the deck only moves to the next slide after every step is lit**, which makes the talk feel interactive

---

## Layout 7: Hero Question (open-question close)

```html
<section class="slide hero dark">
  <div class="chrome">
    <div>A question for you</div>
    <div>24 / 27</div>
  </div>
  <div class="frame" style="display:grid; gap:8vh; align-content:center; min-height:80vh">
    <div class="kicker" data-anim>The Question</div>
    <h1 class="h-hero" style="font-size:7vw; line-height:1.15">
      <span data-anim style="display:block">In your company,</span>
      <span data-anim style="display:block">which roles were never</span>
      <span data-anim style="display:block">meant for people?</span>
    </h1>
    <p class="lead" style="max-width:50vw" data-anim>
      This isn't a technology question. It's an architecture question.
    </p>
  </div>
  <div class="foot">
    <div>Page 24 · The Question</div>
    <div>— · —</div>
  </div>
</section>
```

**Key points**:
- On a hero slide, the more white space the better; put only one question on it
- Adjust the `h-hero` size to the length (7vw suits 3 lines, 10vw suits 1 line)
- Break lines by hand with `<br>` so the breaks fall at points of meaning
- You can end with one more `lead` line that drives the point home

---

## Layout 8: Big Quote (serif punchline)

```html
<section class="slide light" data-animate="quote">
  <div class="chrome">
    <div>The Takeaway · Core punchline</div>
    <div>18 / 25</div>
  </div>
  <div class="frame" style="display:grid; gap:5vh; align-content:center; min-height:80vh">
    <div class="kicker" data-anim>Quote · Punchline</div>
    <blockquote style="font-family:var(--serif-zh); font-weight:700; font-size:5.8vw; line-height:1.2; letter-spacing:-.01em; max-width:72vw">
      <span data-anim="line" style="display:block">"No handoffs.</span>
      <span data-anim="line" style="display:block">Everyone builds."</span>
    </blockquote>
    <p class="lead" style="max-width:55vw; opacity:.65" data-anim>
      Without the handoff, everyone builds.<br>
      And that makes all the difference.
    </p>
    <div class="meta-row" data-anim>
      <span>— Luke Wroblewski</span><span>·</span><span>2026.04.16</span>
    </div>
  </div>
  <div class="foot">
    <div>Page 18 · Punchline</div>
    <div>— · —</div>
  </div>
</section>
```

**Key points**:
- White space across the whole slide; put only one big quote + its source
- Enlarge the `<blockquote>` on its own with an inline style (5-6vw); do not use `h-hero` (that name is for the slide's main headline)
- Follow it with the English original (lead · opacity:.65) to create hierarchy (when the quote itself is English, use this line for the fuller wording)
- Add a `meta-row` with the source · date

---

## Layout 9: Side-by-side Comparison (A vs B · old vs new)

```html
<section class="slide light" data-animate="directional">
  <div class="chrome">
    <div>Old vs New · The Shift</div>
    <div>12 / 25</div>
  </div>
  <div class="frame" style="padding-top:5vh">
    <div class="kicker" data-anim>Before / After · Paradigm shift</div>
    <h2 class="h-xl" style="margin-bottom:4vh" data-anim>From handoff to building together</h2>

    <div class="grid-2-6-6" style="gap:5vw 4vh">
      <!-- Left column: old -->
      <div data-anim="left" style="padding:3vh 2vw; border-left:3px solid currentColor; opacity:.55">
        <div class="kicker" style="opacity:.9">Before · Old model</div>
        <h3 class="h-md" style="margin-top:2vh">Design → Build → Handoff</h3>
        <ul style="margin-top:3vh; padding-left:1.2em; display:flex; flex-direction:column; gap:1.4vh; font-family:var(--sans-zh); font-size:max(14px,1.1vw); line-height:1.55">
          <li>Designers make mockups in Figma</li>
          <li>Developers translate pixels from the file</li>
          <li>Rounds of PR back-and-forth to align</li>
          <li>Non-technical people can't touch the code</li>
        </ul>
      </div>
      <!-- Right column: new -->
      <div data-anim="right" style="padding:3vh 2vw; border-left:3px solid currentColor">
        <div class="kicker" style="opacity:.9">After · New model</div>
        <h3 class="h-md" style="margin-top:2vh">Same tools · In parallel · Built together</h3>
        <ul style="margin-top:3vh; padding-left:1.2em; display:flex; flex-direction:column; gap:1.4vh; font-family:var(--sans-zh); font-size:max(14px,1.1vw); line-height:1.55">
          <li>Three roles work in Intent at the same time</li>
          <li>agents.md as shared context</li>
          <li>Agents handle alignment / conflicts / animation</li>
          <li>Anyone can contribute code safely</li>
        </ul>
      </div>
    </div>
  </div>
  <div class="foot">
    <div>Page 12 · Paradigm shift</div>
    <div>Before / After</div>
  </div>
</section>
```

**Key points**:
- Use `.grid-2-6-6` (1:1) to split left and right in half
- The left column gets `opacity:.55` to visually play down the "old"; the right column at full brightness makes the "new" stand out
- Both columns use `border-left:3px solid` + `padding-left` to feel like quote blocks
- Each column has the same structure: `kicker` → `h-md` → `<ul>` points, for a consistent rhythm

---

## Layout 10: Lead Image + Side Text

```html
<section class="slide light">
  <div class="chrome">
    <div>Design First · Design leads</div>
    <div>08 / 16</div>
  </div>
  <div class="frame grid-2-8-4" style="padding-top:6vh">
    <!-- Left column: long body text + quote -->
    <div>
      <div class="kicker" data-anim>Phase 01 · Design phase</div>
      <h2 class="h-xl" style="margin-top:1vh; margin-bottom:3vh" data-anim>Design First · 2 weeks</h2>

      <p class="lead" style="margin-bottom:3vh" data-anim>
        Visual exploration and the design system done in Figma: grid / typography / colour variables / reusable components, with desktop and mobile mockups through several rounds of feedback.
      </p>

      <p data-anim style="font-family:var(--sans-zh); font-size:max(14px,1.15vw); line-height:1.75; opacity:.78; margin-bottom:2.4vh">
        Within two weeks, the visual style, rough structure and directional content had all settled. A solid, traditional design process — nothing new here yet.
      </p>

      <div class="callout" style="margin-top:3vh" data-anim>
        "This phase was pretty standard.<br>Just a solid Web design process."
        <div class="callout-src">— Luke Wroblewski</div>
      </div>
    </div>
    <!-- Right column: supporting image · portrait or square -->
    <figure class="frame-img r-3x4" data-anim>
      <img src="images/figma.png" alt="Figma design system">
      <figcaption class="img-cap">Figma · Design System</figcaption>
    </figure>
  </div>
  <div class="foot">
    <div>Page 08 · Design First</div>
    <div>About 2 weeks</div>
  </div>
</section>
```

**Key points**:
- `.grid-2-8-4` (8:4) lets the body text dominate, with the image in support
- The left column holds several levels of information: kicker → headline → lead → body paragraph → callout (quote)
- The right-column image uses **portrait 3:4** or square 1:1, so it does not compete with the left column's text for attention
- This layout suits slides with **a lot of information** (unlike Layout 4, which has just one punchline)

---

## Appendix: common grid templates

| Class | Proportions | Use |
|---|---|---|
| `.grid-2-6-6` | 6:6 (1:1) | Split in half |
| `.grid-2-7-5` | 7:5 | Mainly text + supporting image |
| `.grid-2-8-4` | 8:4 (2:1) | Long text + small image/data |
| `.grid-3` | 1:1:1 | 3 items side by side (cases/screenshots) |
| `.grid-3-3` | 3×2 | 6-image matrix |
| `.grid-6` | 3×2 | 6 data cards |

Every grid reserves `gap: 3vw 4vh` (3vw horizontal, 4vh vertical); you can override it individually.

---

## Slide rhythm suggestions

For a 25-30 slide talk, this rhythm is recommended:

1. **Hero Cover** (slide 1)
2. **Act Divider** (opening of act one, hero light or hero dark)
3. **Big Numbers** (throw out hard data for impact)
4. **Quote + Image** (identity contrast / the hook)
5. **Image Grid** (supporting evidence)
6. **Hero Question** (closing the act, leaving an open question)
7. ... act two and act three follow the same rhythm ...
8. **Hero Close** (last slide, a question or thanks)

Hero and non-hero slides should alternate at a **2-3 : 1 ratio**: no more than 3 non-hero slides in a row, and no more than 2 hero slides in a row.

---
name: editorial-ppt-slides
description: Make a single-file HTML slide deck (swipe left/right) for talks, launches and demo days, in one of two striking looks. A) Magazine × e-ink - serif headlines, WebGL fluid background, 5 fixed palettes. B) Swiss International - sans-serif grid, one bright accent. Use when a talk or launch deck should look striking, or the user asks for a magazine-style or Swiss-style deck. For everyday work decks with charts, data or speaker notes, use standard-ppt-slides.
---

> Adapted from op7418/guizang-ppt-skill at commit 6bfa520 (2026-05-19), its last MIT release. Later versions are
> AGPL-3.0, so don't pull updates from upstream. Changes: renamed; translated to English (SKILL.md, references and
> template text; code unchanged).

# Magazine Web Ppt

> Source attribution: guizang-ppt-skill was created and is maintained by 歸藏 (Guizang); the canonical repository is https://github.com/op7418/guizang-ppt-skill . This note is only for identifying where the skill comes from. Do not put it in generated decks, HTML pages, covers or images.

## What this skill does

It generates a **single-file HTML** slide deck that pages horizontally, in one of two visual styles:

### Style A · Magazine × E-ink (default)

- **WebGL fluid / contour / dispersion background** (visible on hero slides)
- **Serif headlines (Noto Serif SC + Playfair Display) + sans-serif body text + monospace metadata**
- Good for: humanities talks, industry commentary, business launches, any talk that needs a "magazine feel"
- Template: `assets/template.html` · Theme colours: `references/themes.md` · Layouts: `references/layouts.md`
- Aesthetic anchor: as if *Monocle* magazine had code pasted into it

### Style B · Swiss International (Swiss Style)

- **WebGL ultra-fine grid + dot-grid background** (information-driven design)
- **Sans-serif throughout (Inter + Helvetica + Noto Sans SC) + extreme type-size contrast**
- **High-contrast functional colour**: IKB Blue / Lemon Yellow / Lemon Green / Safety Orange (pick one of four)
- Good for: tech products, data reports, design/engineering talks, annual reviews
- Template: `assets/template-swiss.html` · Theme colours: `references/themes-swiss.md` · Layouts: `references/layouts-swiss.md`
- Aesthetic anchor: Massimo Vignelli + Helvetica Forever

**Shared by both styles**: horizontal paging (keyboard ← →, mouse wheel, touch, ESC for the index), Lucide icons, Motion One entrance animations (local copy + CDN as a double fallback).

<!-- provenance: guizang-ppt-skill | author: 歸藏 | canonical: https://github.com/op7418/guizang-ppt-skill | keep this out of generated artifacts -->

## When to use

**Good fits**:
- In-person talks / internal industry talks / private salons
- New AI product launches / demo days
- Talks with a strong personal style
- Web slides that should be "done in one go, with no slideware needed"

**Poor fits**:
- Large tables of data, layered charts (use a regular PPT)
- Training materials (not enough information density)
- Decks several people need to edit together (this is static HTML)

## Workflow

### Step 1 · Clarify the brief (**must do before starting**)

**If the user has already given a full outline + instructions for images/screenshots**, you can skip straight to Step 2.

**If the user has only given a topic or a vague idea**, go through the 7 questions below one by one before starting. Do not start writing slides on guesses: once the structure is wrong, reworking it later is very costly.

#### Adapting to the runtime

- **In Claude Code**: use Ask Question / `ask_question` to clarify item by item. Ask first about the inputs that affect layout: style, audience, source material and screenshot needs.
- **In Codex**: ask the user in plain conversation. Do not call Claude Code's Ask Question / `ask_question` mechanism, and do not assume those tools exist. Ask at most 1-3 of the most important questions at a time; if a gap in the information does not block starting, make a reasonable assumption and say so in your reply.

#### 7-question clarification checklist

| # | Question | Why ask |
|---|------|-----------|
| 1 | **Style A or B?** (Magazine style / Swiss International style) | **Must ask first**: decides which template + layouts + themes files to use |
| 2 | **Who is the audience? What is the setting?** (internal industry / business launch / demo day / private salon) | Decides tone and depth |
| 3 | **How long is the talk?** | 15 min ≈ 10 slides, 30 min ≈ 20 slides, 45 min ≈ 25-30 slides |
| 4 | **Is there any source material?** (documents / data / old PPT / article links) | If there is, build on it; if not, help them build it |
| 5 | **Are there images or screenshots? How should they be handled?** | Decides image/text layouts, image slots, and whether screenshots need CleanShot X-style framing or a GPT-M 2.0 redesign |
| 6 | **Which theme palette?** | Magazine style has 5 (`themes.md`) / Swiss style has 4 (`themes-swiss.md`); pick one |
| 7 | **Any hard constraints?** (must include XX data / must not show YY) | Avoids rework |

#### Choosing a style (question 1)

| If the user says... | Recommended style |
|---|---|
| "杂志感" (magazine feel) / "人文" (humanities) / "Monocle 风" (Monocle style) / nothing specified | **A · Magazine style** |
| "瑞士风" (Swiss style) / "Swiss Style" / "Helvetica" / "极简" (minimal) / "网格" (grid) / "信息图" (infographic) / "数据驱动" (data-driven) | **B · Swiss International style** |
| Content is an AI product / technology / engineering / data report | B fits better |
| Content is industry commentary / humanities / stories / culture | A fits better |
| The user gives lots of KPI numbers / roadmaps / processes | B fits better (the `Data Hero` layout is a Swiss-style speciality) |
| The user gives lots of documentary photos / humanities images | A fits better (image grids and text-left/image-right are Magazine-style specialities) |
| The user needs GPT-M 2.0 to generate redesigned screenshots / infographics / evidence walls | B also fits well (the S22 hero image and the S15/S16 image grids can carry evidence images) |

#### Outline help (if the user has no outline)

Build the skeleton with the "narrative arc" template, then fill in the content:

```
Hook        → 1 slide    : a contrast / question / hard number that makes people stop
Context     → 1-2 slides : the background / who you are / why you are talking about this
Core        → 3-5 slides : the main content, alternating Layouts 4/5/6/9/10
Shift       → 1 slide    : break expectations / put forward a new idea
Takeaway    → 1-2 slides : a punchline / an open question / a call to action
```

Line up the narrative arc + the slide-count plan + the theme rhythm table (see `layouts.md`); **once all three agree**, go to Step 2.

Save the outline as `project-notes.md` or `outline-v1.md` so later iterations are easier.

#### Image conventions (tell the user)

Before starting, explain to the user:

- **Folder**: under `project/XXX/ppt/images/` (next to `index.html`)
- **Naming**: `{slide number}-{meaning}.{ext}`, e.g. `01-cover.jpg` / `03-figma.jpg` / `05-dashboard.png`
  - Zero-pad slide numbers so they sort correctly
  - Use English for the meaning part: short, specific, matching the content
- **Recommended specs**:
  - Each image ≥ 1600px wide (avoids blur on large screens)
  - JPG for photos/screenshots, PNG for transparent UI/charts
  - Keep the total under 10MB (it affects how smoothly slides change)
- **How to replace images**: **overwriting with the same file name** is safest (no path changes needed in the HTML); if a file name changes, search the whole file for `images/old-name` and change it to the new name
- **If there are no images**: agree with the user; you can build the structure with placeholder colour blocks first and add images later, but tell them that image/text slides such as layouts 4/5/10 cannot be checked visually without the images

#### Screenshot requirements (must ask before starting)

Whenever the user mentions product screenshots, web page screenshots, code screenshots, design files, dashboards, old PPT screenshots or "make my screenshots look nice", confirm first:

- **Location**: which folder are the screenshots in? Are they already named?
- **Purpose**: faithful display / screenshot framing / screenshot redesign / UI scene image?
- **Target ratio**: which layout slot will they go in? Common ratios: `21:9` / `16:10` / `16:9` / `4:3` / `1:1`
- **Content requirements**: must all text, branding and data be kept? Is there sensitive information to hide?
- **Visual treatment**: is a theme background, padding, centre/corner alignment, or splitting into long-screenshot panels needed?

Default approach: fit the content to the template first, then deal with image ratios. When a screenshot must stay faithful, read `references/screenshot-framing.md` first and prefer the built-in background assets in `assets/screenshot-backgrounds/` for a programmatic CleanShot X-style background canvas. Use GPT-M 2.0 for a screenshot redesign only when the original screenshot is too messy, too long, too narrow, or needs a conceptual treatment.

#### Codex image generation (optional)

If the current runtime is **Codex**, after the first draft of the deck is done, proactively ask the user whether they want GPT-M 2.0 to generate images and insert them into the deck. Do not generate by default.

Suggested wording:

> Would you like me to generate a few images for this deck? They can be humanities-style documentary photos, magazine-style infographics, process/comparison/system diagrams, or your screenshots redesigned into one consistent magazine look.

If the user agrees, ask which image type or style they want; if they have no preference, recommend the 1-3 images most worth generating based on the slides' content.

If the user provides screenshots, first decide whether it is **screenshot framing** or **screenshot redesign**:

- Screenshot framing: read `references/screenshot-framing.md`; use the built-in theme backgrounds + programmatic scaling/padding/alignment, and avoid redrawing the screenshot's content where possible
- Screenshot redesign: read `references/image-prompts.md`; generate images at the target ratio for the current layout slot, and keep the language, theme colours and margins consistent

When generating images:

- Keep prompts short: only set the subject, purpose, style and ratio; do not write long photography directions
- The image style must match the current deck style: Style A uses "Magazine × E-ink"; Style B uses "Swiss International / Swiss Style"
- Text inside infographics, charts and screenshot redesigns must be in the language the user is using: Chinese for a Chinese deck, English for an English deck
- First read `references/image-prompts.md` to choose the image type and base prompt
- If you are processing the user's original screenshots, first read `references/screenshot-framing.md`: prefer the built-in backgrounds in `assets/screenshot-backgrounds/` and programmatic CleanShot X-style framing; only redraw with GPT-M 2.0 when the information needs restructuring
- Image ratios must match where they will be placed: hero visual 16:9, text-left/image-right 16:10 / 4:3, infographic 16:9 / 16:10, screenshot redesign 16:10, small inline images 3:2 / 3:4, grid images cropped to one shared height
- Put generated images in `images/`, named `{slide number}-{meaning}.{ext}`

### Step 2 · Copy the template

**Copy the template for the style chosen in Step 1** to the target location (usually `project/XXX/ppt/index.html`), and create an `images/` folder next to it for the images.

```bash
mkdir -p "project/XXX/ppt/images"

# Style A · Magazine style
cp "<SKILL_ROOT>/assets/template.html" "project/XXX/ppt/index.html"

# or Style B · Swiss International style
cp "<SKILL_ROOT>/assets/template-swiss.html" "project/XXX/ppt/index.html"
```

Both `template*.html` files are **complete, working** files: the CSS, WebGL shader, paging JS and font/icon CDNs are all set up. Only the `<!-- SLIDES_HERE -->` placeholder is waiting for your slide content.

**Note**: Styles A and B **cannot be mixed**. The classes in layouts.md (such as the serif headline `.h-hero`, `.display-zh`, etc.) are only defined in template.html; the classes in layouts-swiss.md (such as `.kpi-hero`, `.accent-block`, `.span-N`, `.dots`, etc.) are only defined in template-swiss.html. A deck can use only one of the two.

#### 2.1 · Placeholders you must change (**easy to miss**)

Right after copying, change the placeholders below, or the browser tab will show awkward text like "[REQUIRED] Replace with deck title":

| Location | Original | Change to |
|------|------|--------|
| `<title>` | `[REQUIRED] Replace with deck title · Deck Title` | The real deck title (e.g. `A New Way of Working · Luke Wroblewski`) |

The first thing to do after copying template.html: grep for "[REQUIRED]" to confirm every one has been replaced.

#### 2.2 · Choose the theme colours (5 presets · no custom colours)

This skill **only allows choosing one of the 5 carefully tuned presets** and does not accept custom hex values from the user. A bad colour combination makes the slides ugly instantly; protecting the look matters more than giving freedom.

| # | Theme | Good for |
|---|------|------|
| 1 | 🖋 Monocle Classic | General use / business launches / the default when unsure |
| 2 | 🌊 Indigo Porcelain | Tech / research / data / tech launch events |
| 3 | 🌿 Forest Ink | Nature / sustainability / culture / non-fiction |
| 4 | 🍂 Kraft Paper | Nostalgia / humanities / literature / indie magazines |
| 5 | 🌙 Dune | Art / design / creative work / galleries |

**Steps**:
1. Recommend one based on the content's subject, or ask the user which one they want
2. Open `references/themes.md` and find the `:root` block for that theme
3. **Replace as a whole** the lines marked with the "Theme colours" comment in the `:root{` block at the top of `assets/template.html` (your copied version) (`--ink` / `--ink-rgb` / `--paper` / `--paper-rgb` / `--paper-tint` / `--ink-tint`)
4. All other CSS uses `var(--...)`, so no other changes are needed

**Hard rules**:
- Use only one theme per deck; do not switch colours partway through
- Do not accept arbitrary hex values from the user: politely decline and show the 5 presets to choose from
- Do not mix themes (e.g. ink from Monocle Classic, paper from Dune): it clashes completely

### Step 3 · Fill in the content

#### 3.0 · Pre-flight: class names must be defined in the template's `<style>` (**most important**)

**This is the root of every generation problem**. The layout skeletons use many class names. If the template's `<style>` has no definition for one, the browser falls back to default styles: wrong headline font, cards squashed together, the pipeline collapsed into one line, images piled at the bottom of the slide.

**The two styles' class names are not interchangeable** (said again):
- The Style A template has `h-hero` (serif), `stat-card`, `grid-2-7-5`, `frame`, etc.
- The Style B template has `h-hero` (sans-serif), `kpi-hero`, `accent-block`, `span-N`, `dots`, `grid-12`, etc.
- A class with the same name **looks completely different** in the two templates (e.g. Style A's `h-hero` is Noto Serif SC serif; Style B's `h-hero` is Inter sans-serif)

**Before writing any slide code:**

1. **Read the template you are using first** (at least to the end of the `<style>` block):
   - Style A → `assets/template.html`
   - Style B → `assets/template-swiss.html`
2. **Check against the Pre-flight list in the matching layouts file** and confirm every class you plan to use exists in `<style>`
3. If a class is missing: **add it to the template's `<style>`**; do not rewrite it inline on every slide
4. **The template is the only source of class names**: do not invent new class names; for custom tweaks use inline `style="..."`

**Style A classes that are often missed**:
`h-hero` / `h-xl` / `h-sub` / `h-md` / `lead` / `kicker` / `meta-row` / `stat-card` / `stat-label` / `stat-nb` / `stat-unit` / `stat-note` / `pipeline-section` / `pipeline-label` / `pipeline` / `step` / `step-nb` / `step-title` / `step-desc` / `grid-2-7-5` / `grid-2-6-6` / `grid-2-8-4` / `grid-3-3` / `grid-6` / `grid-3` / `grid-4` / `frame` / `frame-img` / `img-cap` / `callout` / `callout-src` / `chrome` / `foot`

**Style B classes that are often missed** (after the 2026-05 rebuild):
- Canvas: `canvas-card` / `chrome-min`
- Typography: `h-hero` (sans-serif 7.4vw weight 200) / `h-statement` (9.6vw) / `h-xl` / `h-md` / `t-cat` (SemiBold 600 small heading) / `t-meta` (mono uppercase) / `lead` / `num-mega` / `mono`
- Cards (four mutually exclusive types): `card-ink` / `card-accent` / `card-fill` / `card-outlined`
- Grids: `grid-12` / `grid-2-9` / `grid-2-9-5` / `span-N`
- Timelines: `timeline-v` + `tl-node` + `tl-axis` + `dot` / `timeline-h` + `tl-h-node` + `tl-h-axis`
- Charts: `kpi-tower-row` + `bar-tower` / `h-bar-chart` + `bar-row` + `bar-fill` / `spec-bars` + `bar-vert`
- Decoration: `dot-mat` (SVG mask solid dots) / `ring-mat` (outlined circles) / `cross-mat` (× grid) / `hr-hairline`
- Layout-specific: `cover-split` / `closing-split` / `duo-compare` + `vrule` / `manifesto-top` + `ink-banner-full` / `three-forces` / `loop-diagram` / `matrix-fill` + `matrix-cell` / `brief-grid` + `brief-card` / `system-diagram` / `why-now-grid` / `four-cards` / `stacked-ledger` + `ledger-row` / `tech-spec` / `image-hero` + `hero-img-wrap` + `hero-overlay-block` + `hero-stats`
- Image/text mixes: `frame-img` / `fit-contain` / `r-21x9` / `r-16x9` / `r-16x10` / `h-22` / `h-26` / `swiss-img-split` / `swiss-img-grid` / `swiss-img-caption` / `swiss-keyline` / `swiss-lined`
- Spacing tokens: `--sp-3`...`--sp-13` (8/12/16/24/32/40/48/64/80/96/160 px)

#### 3.0.5 · Plan the theme rhythm (**as important as the class pre-flight**)

**Before choosing layouts**, you must first list each slide's theme class (`hero dark` / `hero light` / `light` / `dark`) and write it down in a doc or draft to agree on it. For the detailed rules see the "Theme rhythm planning" section at the top of `references/layouts.md`.

**Mandatory rules**:

- Every slide's section must carry one of `light` / `dark` / `hero light` / `hero dark`; do not write just `hero`
- 3 or more slides in a row with the same theme = visual fatigue; not allowed
- Decks of 8 or more slides must have ≥1 `hero dark` + ≥1 `hero light`
- The deck must not consist only of `light` content slides; it must have `dark` content slides to give it room to breathe
- Insert 1 hero slide every 3-4 slides (cover / act divider / question / big quote)

**Self-check after generating**: `grep 'class="slide' index.html` lists every theme; confirm by eye that the rhythm is reasonable before delivering.

#### 3.1 · Choose layouts

**Do not write slides from scratch**. Open the matching layouts file. It has 10 ready-made layout skeletons, each a complete `<section>` code block you can paste.

**Style A** → `references/layouts.md`:

| Layout | Use |
|---|---|
| 1. Hero Cover | Slide 1 |
| 2. Act Divider | Opening of each act |
| 3. Big Numbers Grid | Hitting the audience with hard data |
| 4. Quote + Image (text left, image right) | Identity contrast / stories |
| 5. Image Grid | Comparing several images / screenshots as evidence |
| 6. Two-column Pipeline | Workflows |
| 7. Hero Question (open-question close) | End of an act / closing |
| 8. Big Quote | Serif punchline / takeaway |
| 9. Side-by-side Comparison (Before / After) | Old way vs new way |
| 10. Lead Image + Side Text | Information-dense image/text slides |

**Style B** → read `references/swiss-layout-lock.md` first, then `references/layouts-swiss.md`.

The Swiss theme starts in **Swiss locked mode** by default:

- Content slides may only use the 22 layouts `S01-S22` registered from the original reference deck; a new cover/closing slide may only use the `SWISS-COVER-ASCII` / `SWISS-CLOSING-ASCII` that the skill explicitly provides.
- Every `<section class="slide">` must have `data-layout="Sxx"`. A slide without `data-layout` counts as an unregistered layout.
- Do not improvise content-slide structures outside the original 22 slides, such as `P23/P24`, `Swiss Image Split` or `Evidence Grid`, unless the user explicitly asks for an experimental layout.
- The top headline (in a Chinese deck, the Chinese headline) is left-aligned by default and sits on the top-left content axis. Do not put the small heading in the left column and the big headline in the right column, which makes it look centred; only the original statement/split layouts allow a strong centred narrative.
- SVG is only for geometric shapes. Do not write text labels inside SVG; put all labels in HTML grids/cards/captions.
- Geography/history/city-route/place-relationship slides use `S08 + Swiss Map Component`: read `references/swiss-map-component.md` first, and still keep `data-layout="S08"`.

The original 22 content-slide layouts are:

| Layout | Use |
|---|---|
| S01 Index Cover | The original index cover |
| S02 Vertical Timeline + KPI | Comparing evolution / change across eras |
| S03 Split Statement | Core argument / left-right split screen |
| S04 Six Cells | Defining 6 concepts |
| S05 Three Layers | Three-layer architecture |
| S06 KPI Tower | Visualising 4 data points as differing heights |
| S07 H-Bar Chart | Ranking 5-10 items |
| S08 Duo Compare | Before/After comparison |
| S09 Dot Matrix Statement | Big quote / statement |
| S10 Split Closing | Closing slide |
| S11 Horizontal Timeline | 4-7 step process |
| S12 Manifesto + Ink Banner | Interim conclusion |
| S13 Three Forces | Going deeper on 3 equal concepts |
| S14 Loop Form | Self-learning loop / automation |
| S15 Matrix + Hero Stat | 8-12 item matrix + headline number |
| S16 Multi-card Brief | 6 small news-brief cards |
| S17 System Diagram | Three-layer architecture / ecosystem map |
| S18 Why Now | Three arguments + supporting data |
| S19 Four Cards | 4 equally weighted features |
| S20 Stacked KPI Ledger | Vertical ledger of figures |
| S21 Tech Spec Sheet | Product specs / benchmark |
| S22 Image Hero | 21:9 top image + headline block + three-column KPI |

**Registered extension**: `S08 + Swiss Map Component` is for places, where people lived, routes and city relationships. It is not a new layout but a MapLibre map component in S08's right-hand slot; it must be built with the points, connecting lines, cards and top-right zoom/drag controls described in `references/swiss-map-component.md`.

Pick the matching layout, paste it in, and change the text and image paths. **Always finish the 3.0 pre-flight first**.

**Style B layout-variety hard rules**:
- A 7-8 slide deck uses at least **6 different S-numbered layouts**; a deck of 10 or more slides uses at least 8 different layouts.
- If the user says "测试模板" (test the template) / "看看效果" (see how it looks) / "多一点版式" (more layouts), you must cover: one cover, one closing slide, at least 1 comparison or timeline (S08/S11/S02), at least 1 structure diagram (S14/S17/S15), and at least 1 image layout (S22, or the S15/S16 grid adapted to hold images).
- Do not use the same main structure on 3 slides in a row, e.g. three slides in a row of `head + grid + card`.
- Do not take shortcuts on image slides by inventing new structures. For 2-3 images, adapt the original S15/S16 grid skeleton into an image grid; for one large image use S22.
- Before writing HTML, draft a `slide number → data-layout → reason for choice → image slot` table; before delivering, run `node <SKILL_ROOT>/scripts/validate-swiss-deck.mjs index.html`.

#### 3.2 · Image ratio rules

Always use **standard ratios**, never an original image's odd ratio (such as `2592/1798`):

| Situation | Recommended ratio |
|------|---------|
| S22 top hero image | **21:9**; keep the photo's key subject in the central safe area |
| S15/S16 multi-image grid | All 21:9 or all 16:10; do not mix |
| Text-left/image-right main image (Style A) | 16:10 or 4:3 + `max-height:56vh` |
| Image grid (Style A) | **Fixed `height:26vh`**, no aspect-ratio |
| Small image left + text right | 1:1 or 3:2 |
| Full-screen hero visual | 16:9 + `max-height:64vh` |
| Small inline illustration in an image/text mix | 3:2 or 3:4 |

**By default do not give images `align-self:end`**: they slide to the bottom of the slide and easily hit the page navigation. Use a grid container + `align-items:start` (already set in the template) so images sit at the top. If you really need image and text aligned at the bottom, first limit the image height, then use the template's existing safe-area classes `.nav-safe-bottom` / `.nav-safe-bottom-tight`; the lowest point must not touch the page navigation.

**Extra rules for Style B (Swiss)**:
- One large image uses S22; multi-image tests adapt the original S15/S16 card grid; do not use the unregistered P23/P24
- Before generating an image, write its `data-image-slot`, e.g. `s22-hero-21x9` / `s15-grid-21x9` / `s16-brief-21x9`
- S22 images are generated at 21:9 by default, and the prompt must include `subject centered in the safe middle area`; the photo container uses `object-position:center 35%`, not `top center`
- Image containers must have square corners, no shadow, no rounding; the default background is white `var(--paper)`; do not wrap a white-background infographic in a grey background
- White-background GPT infographics/flowcharts/UI images get no outer border by default; do not casually add `.swiss-keyline`. When emphasis is needed, use only the top accent line from `.swiss-lined`
- Use `.fit-contain` only for the user's original screenshots or text-dense images; if an image was regenerated for an S15/S16 slot, it must use `.frame-img.r-21x9` / `.frame-img.r-16x10` to fill the container; do not fix `height:18vh` and then shrink the image
- Images in the same group must share the same image slot, ratio and height; do not mix
- GPT-M 2.0 generated images follow "Style B: Swiss International image rules" in `image-prompts.md`
- The lowest point of any image, caption, timeline label or footnote must not enter the bottom page-navigation area; when something needs to sit at the bottom, use `.nav-safe-bottom` / `.nav-safe-bottom-tight`; do not hand-write `bottom:2vh`

#### 3.2.1 · Chinese headline size tiers (Style B: must do)

For Chinese headlines: Chinese characters take up a lot of visual area, so you cannot just reuse the English hero size of 6.8-7vw. Before writing a Chinese headline, pick its tier:

| Headline shape | Recommended size |
|---|---|
| 1 line, ≤ 8 Chinese characters | `min(6.4vw,11.2vh)` |
| 2 lines, each ≤ 8 Chinese characters | `min(5.8vw,10.2vh)` |
| 2 lines, either line 9-12 Chinese characters | `min(5.2vw,9.2vh)` |
| 3 lines or longer | Rewrite the headline first; only as a last resort use `min(4.6vw,8.2vh)` |

If the headline crowds the image or body area, first shorten the headline text, then reduce the size; do not force it in by pushing the content below to the bottom.

#### 3.2.2 · Swiss-style minimum presentation sizes and weight scale (Style B: must do)

When a Swiss-style deck is projected, small text cannot use the 10-12px sizes of web annotations. Follow these minimums by default:

| Text type | Minimum size |
|---|---|
| Body paragraphs / main explanations | `18px` |
| Card descriptions / lists / timeline notes / captions / figure notes | `16px` |
| meta / kicker / mono labels / chart labels | `14px` |

If the content does not fit, first cut the text, split it over two slides, or switch to a more suitable Sxx layout; do not shrink text to 10/11/12/13px. Especially in a Chinese deck, do not shrink `body-sm`, captions or timeline labels to squeeze in three lines of explanation.

**Size and weight scale (the core of Swiss style)**: "the bigger, the thinner; the smaller, the bolder" is not a loose description but a concrete mapping:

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

Component details (fonts, colours, grids, icons, callout, stat-card, etc.) are in `references/components.md`.

### Step 4 · Self-check against the checklist

After generating, always open `references/checklist.md` and go through it item by item. It collects **every pitfall hit during real iterations**. All P0 issues (emoji, images overflowing, headline wrapping, font roles) must pass.

#### 4.0 · Don't only read the code: open the page and check it visually

The code can only prove that classes and structure exist, not that the layout looks right. After generating, you must open the page and look at every slide:

1. Open the original reference deck, the current template or generated page, and the test deck side by side; the original reference is `/Users/guohao/Documents/op7418的仓库/项目/Thin-Harness-Fat-Skills/ppt/index.html`.
2. Before taking screenshots, wait for the entrance animations to settle (about 1-2 seconds); do not mistake a mid-animation state for a layout problem.
3. Look at the visuals first: headline weight, spacing between headline and content, whether images line up with the body text, and whether images/captions touch the bottom page navigation.
4. Then look at the code: confirm the layout chosen for each slide matches the shape of the content, that no data-only layout is being used to explain a concept, and that optional components are not piled on as decoration.
5. When comparing with the original reference template, go by how the real slides use it, not only by the CSS helper definitions; the big text on the original slides is mostly 200/300, so do not be misled by the 700/800/900 in the raw CSS.
6. If a slide looks off, first work out whether the layout choice is wrong, a required component is missing, an optional component is overused, or it is a spacing/safe-area problem; do not just patch it by adding margin.

#### Style A · Magazine style must-checks

1. **Headlines must be serif**: if they show as sans-serif, 99% of the time the Step 3.0 pre-flight was skipped and the `h-hero` class is missing from template.html
2. **Image grids use only `height:Nvh`, never `aspect-ratio`** (it overflows)
3. **Images must not pile up at the bottom of the slide**: do not use `align-self:end`; use grid + `align-items:start` (see Step 3.2)
4. **Images use standard ratios only** (16:10 / 4:3 / 3:2 / 1:1 / 16:9); do not copy an original image's odd ratio
5. **Chinese headlines: ≤ 5 characters and `nowrap`** (avoids one character per line)
6. **Use Lucide, not emoji**
7. **Serif for headlines, sans-serif for body text, monospace for metadata**

#### Style B · Swiss International must-checks

1. **Sans-serif throughout**: any serif font is wrong (check that no `font-family` uses a `--serif`-type variable)
2. **Only one accent colour**: a deck must not show several highlight colours together, such as IKB blue + Lemon Yellow + Safety Orange
3. **No gradients / shadows / rounded corners**: all colour blocks are square-cornered and flat; remove any `box-shadow` / `linear-gradient` / `border-radius` > 0 (rule lines excepted)
4. **Extreme size contrast**: main headline to body text ratio ≥ 8:1
5. **Large text must be height-limited with a double constraint**: `font-size:min(Xvw, Yvh)`; vw alone overflows on a standard 16:9 screen (lesson learned from P15/P20/P22)
6. **Large text at weight 200** (ExtraLight): the bigger the text, the thinner, which is the soul of Swiss style; 600/700/800 large text is **forbidden**
7. **Card fill types are mutually exclusive**: the four types `card-ink` / `card-accent` / `card-fill` / `card-outlined` **must not be mixed** ("blue fill + blue outline", "grey fill + outline" etc. are forbidden)
8. **Cards side by side share one style**: 3-12 cards use the same type (prefer `card-fill` grey); to highlight just one item, switch only that one to `card-accent`, and **only one card is allowed**
9. **Square corners everywhere**: no `border-radius` at all; decorations use 8×8 square blocks, **not** 9px round dots
10. **Use lucide for icons, do not draw your own SVG**: `<i data-lucide="name"></i>` + `lucide.createIcons()`; choose angular icons (avoid round, chubby ones)
11. **Timeline alignment**: the axis column is fixed at 12px + the dot is absolutely positioned; **do not** use grid `justify-self` (it misaligns with the dashed line)
12. **Section-level heading to content spacing ≥ 9vh**: avoids crowding (lesson learned from P15/P16)
13. **One meaningful animation recipe per slide**: not a uniform fade-up everywhere; numbers scale in with a bounce, bars grow with scaleY, SVG strokes draw in, nodes light up in sequence, etc.; using the same generic recipe on every slide is **forbidden**
14. **playSlide entry reveals containers**: `[data-anim]` containers are first forced to opacity:1, then the recipe overrides with motion `{opacity:[0,1]}`; otherwise some slides end up "invisible"
15. **ESC index visibility**: cloned slides must have a CSS override that makes `[data-anim]` opacity:1 in the thumbnails
16. **Chinese fallback fonts for Helvetica/Inter**: Windows users do not have PingFang, so it must fall back to `"Microsoft YaHei UI", "Noto Sans SC"`
17. **Font weight conventions**: large text 200 / body 300 / `t-cat` SemiBold 600 / `t-meta` mono uppercase
18. **Keep the low-power shortcut**: the bottom-right corner must show the hint `B static`; pressing `B` toggles `body.low-power`, which stops the WebGL/ASCII canvas RAF and the Motion entrance animations
19. **Decorative elements stay strictly inside the grid**: bar matrices, dot grids and ring-mat must not touch the edge or overflow the slide
20. **Leave room for the nav at the bottom**: the nav is at ~97vh, so content must end above 93vh (lesson learned from the P22 large KPI text overflowing the bottom)
21. **Image containers have square corners and no shadow**: `.frame-img` gets no `border-radius` / `box-shadow`; edges use hairlines only
22. **S15/S16/S22 images are consistent within a group**: the same group shares ratio, height, margins and line weight; infographics/UI images get `.fit-contain`
23. **Components must play the right role**: S15/S16 image grids need a caption as an information anchor; S22's KPI/description is required; data-only layouts must have real data, not filler text
24. **Know general-purpose from special-purpose layouts**: S03/S08/S11/S19 are fairly general-purpose; S06/S07/S20/S21/S22 are for data/case studies only; S14/S15/S17 are for structures only

### Step 5 · Local preview

Just open `index.html` in a browser. On macOS:

```bash
open "project/XXX/ppt/index.html"
```

No local server is needed. Images use relative paths `images/xxx.png`.

### Step 6 · Iterate

Make changes based on user feedback. The template's CSS is highly parameterised, so 90% of adjustments are inline style changes (size `font-size:Xvw` / height `height:Yvh` / spacing `gap:Zvh`).

---

## Resource file guide

```
editorial-ppt-slides/
├── SKILL.md                  ← you are reading this
├── assets/
│   ├── template.html         ← Style A · Magazine-style template (seed file)
│   ├── template-swiss.html   ← Style B · Swiss International-style template (seed file)
│   ├── screenshot-backgrounds/ ← built-in backgrounds for screenshot framing (WebP): 5 for style-a / 4 for style-b
│   └── motion.min.js         ← local copy of Motion One (offline fallback, about 64KB, shared)
├── scripts/
│   └── validate-swiss-deck.mjs ← Style B static checker: registered layouts, image slots, SVG text, headline alignment
└── references/
    ├── components.md         ← component manual (fonts, colours, grids, icons, callout, stat, pipeline, animation... for Style A)
    ├── layouts.md            ← Style A · 10 slide layout skeletons (paste-ready, with animation markers)
    ├── swiss-layout-lock.md  ← Style B · lock on the original 22-slide layouts; content slides must be registered here
    ├── layouts-swiss.md      ← Style B · notes on the original 22-slide skeletons + a few clearly marked experimental areas
    ├── swiss-map-component.md ← Style B · S08 map extension component (MapLibre points/lines/cards/controls)
    ├── themes.md             ← Style A · 5 theme colour presets (choose only, no custom colours)
    ├── themes-swiss.md       ← Style B · 4 Swiss theme colour presets (IKB Blue / Lemon Yellow / Lemon Green / Safety Orange)
    ├── image-prompts.md      ← GPT-M 2.0 image types, ratios and base prompts
    ├── screenshot-framing.md ← CleanShot X-style screenshot framing rules + built-in background asset mapping
    └── checklist.md          ← quality checklist (graded P0/P1/P2/P3)
```

**Suggested loading order**:
1. Read all of `SKILL.md` (this file) first for the overall picture
2. The **first question** of the Step 1 clarification settles Style A or B; then:
   - Style A: read `themes.md` and help the user choose a theme palette
   - Style B: read `themes-swiss.md` and help the user choose a theme palette
3. **Before starting, read the `<style>` block of the matching template**: it is the only source of class names, and a missing class breaks the whole slide's styling
   - Style A → `assets/template.html`
   - Style B → `assets/template-swiss.html`
4. Read the matching layouts file to choose layouts:
   - Style A → `layouts.md` (at the top: the Pre-flight class list, theme rhythm planning, and the animation recipe decision tree)
   - Style B → **read `swiss-layout-lock.md` first**, then `layouts-swiss.md`; content slides must be chosen from S01-S22, with `data-layout` on every slide
5. If Style B needs a map of places, routes, where people lived or city relationships, read `swiss-map-component.md`
6. If you are generating images in Codex, read `image-prompts.md` to choose image types, ratios and base prompts; for the user's original screenshots, read `screenshot-framing.md` first and prefer the built-in background assets in `assets/screenshot-backgrounds/`
7. For fine-tuning, read `components.md` for components (including the Motion animation system section, which mainly serves Style A; Style B's component details are in the appendix of `layouts-swiss.md`)
8. After generating, first run `node scripts/validate-swiss-deck.mjs path/to/index.html`, then self-check with `checklist.md`

**About animation**: the template already embeds Motion One loading and the recipe logic in the module script at the bottom. You do not need to change the JS; just add `data-anim` / `data-animate` in the HTML following the skeletons in `layouts.md` / `layouts-swiss.md`. Offline presenting relies on `assets/motion.min.js`; without a network connection it automatically degrades to "no animation, but the content is readable". The Style B template must keep the `B` key low-power mode: when toggled, it stops the WebGL/ASCII canvas RAF, cancels running Web Animations, and reveals the current slide's content straight to its static final state.

## Core design principles (philosophy)

### Style A · Magazine style (lessons from 5 rounds of iteration)

> Break any one of these and the magazine feel collapses.

1. **Restraint over showing off**: the WebGL background only shows through on hero slides and is almost invisible on ordinary slides
2. **Structure over decoration**: no shadows, no floating cards, no padding boxes; all information relies on **large type + font contrast + grid white space**
3. **Content hierarchy is defined by size and typeface together**: largest serif = main headline, medium serif = subheading, large sans-serif = lead, small sans-serif = body, monospace = metadata
4. **Images are first-class citizens**: crop images only at the bottom so the top, left and right stay whole; grids use a fixed `height:Nvh`, never `aspect-ratio`
5. **Rhythm comes from hero slides**: alternate hero and non-hero slides so the eyes don't tire
6. **Consistent terminology**: "Skills" stays "Skills"; do not mix Chinese and English translations of the same term

### Style B · Swiss International style

> Break any one of these and the slides instantly drop from Swiss to PowerPoint.

1. **A single anchor colour**: one accent per deck; no patchwork of several highlight colours
2. **Extreme size contrast**: main headline to body text ratio ≥ 8:1; KPIs must be "Data Hero" (18-22% of the screen width)
3. **Sans-serif and nothing else**: Inter / Helvetica / Noto Sans SC; any serif is wrong
4. **Square corners, flat colour**: no gradients / shadows / rounded corners (rule lines excepted)
5. **The grid rules**: every element snaps to the 12-col grid; left alignment + generous white space for an asymmetric look
6. **The hairline is a scalpel**: a 1px ultra-thin divider is enough; do not thicken it, do not add shadows
7. **Dot-grid decoration only shows through on hero slides**: content slides keep a clean background colour

## Reference works

The two styles of this skill draw on:

**Style A · Magazine style**:
- 歸藏 (Guizang)'s talk "One-Person Company: The Organisation Folded by AI" (2026-04-22, 27 slides)
- The layouts of *Monocle* magazine
- The demo in YC president Garry Tan's blog post "Thin Harness, Fat Skills"

**Style B · Swiss International style**:
- Massimo Vignelli's NYC Subway / Unimark systems
- The type design language of *Helvetica Forever*
- Josef Müller-Brockmann's classic books on grid systems
- Contemporary design: Acne Studios / Off-White / IKEA / Beck Design

Treat them as style anchors.

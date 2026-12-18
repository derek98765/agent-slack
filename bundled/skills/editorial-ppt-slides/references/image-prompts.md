# GPT-M 2.0 image prompts

Use this in Codex to generate images for decks made with this skill. A prompt only sets the tone; do not turn it into a long brief. First decide where the image goes and its ratio, then choose the type.

## General rules

- First identify the current deck's style: Style A = Magazine × E-ink; Style B = Swiss International / Swiss Style
- Style A tone: Magazine × E-ink; restrained, real, generous white space, suited to horizontally paged web slides
- Style B tone: Swiss International Typographic Style; 12/16-column grid, a Helvetica/Inter feel, a single high-saturation accent, square corners and flat colour, hairlines, extreme white space
- Text inside infographics, charts and screenshot redesigns must be in the user's language: Chinese for a Chinese deck, English for an English deck
- Do not generate cartoons, 3D, neon sci-tech looks, SaaS-template looks, excessive decoration or fake logos
- Images must leave room for a headline or body text to overlay; do not fill the whole frame with detail
- Images on the same slide or in the same group must share one ratio, one visual scale and one margin density
- Images are assets embedded in the deck, not standalone slides: do not generate headers, footers, slide numbers, title bars, corner labels, bylines, decorative borders or slide chrome
- After generating, save to `images/`, named `{slide number}-{meaning}.{ext}`

## Choosing a ratio

| Use | Recommended ratio | HTML placement |
|------|---------|-----------|
| Section cover / full-screen hero visual | 16:9 | `.frame-img.r-16x9` or as a hero background reference |
| Swiss-style top banner / Image Hero | 16:9 or 21:9 | P22 top image cover / `.frame-img.r-21x9` |
| Text-left/image-right main image | 16:10 or 4:3 | `.frame-img.r-16x10` / `.frame-img.r-4x3` |
| Infographic / system diagram | 16:9 or 16:10 | Original screenshots use `.fit-contain`; images regenerated for the slot fill it with `.frame-img.r-16x9` / `.frame-img.r-16x10` |
| Screenshot redesign / UI scene image | 16:10 or 21:9 | Original screenshots use `.fit-contain`; images regenerated for S15/S16 fill it with `.frame-img.r-21x9` |
| Small image in an image/text mix | 3:2 or 3:4 | `.frame-img.r-3x2` / `.frame-img.r-3x4` |
| Image grid | Landscape, all the same | `.frame-img.h-22` / `.frame-img.h-26` |
| Small panel group | Landscape, all the same | `.frame-img.h-16` / `.frame-img.h-18` |

If an infographic or screenshot redesign comes from source material you cannot control, prefer `fit-contain` so text does not get cropped; if GPT-M 2.0 regenerates it for the slot, it must be generated at the slot's ratio and fill the container; do not leave a small image floating in a white frame. Documentary photos default to `cover` to keep the frame's tension.

## Image standardisation strategy

### A. Choose the target slot first

Do not generate an image and then force it into the slide. Decide where the image goes first:

1. Hero visual: 16:9
2. Text-left/image-right: 16:10 or 4:3
3. Infographic/screenshot redesign: 16:9 or 16:10, with `fit-contain`
4. Multi-image grid/panel group: one shared height class; mixing heights within a group is forbidden

### B. Handling the user's original images/screenshots

Original screenshot ratios are usually uncontrollable; do not use them directly as the final visual standard. Handle them in this order:

1. If the original's content must stay faithful, first read `screenshot-framing.md` and use CleanShot X-style programmatic fitting: canvas at the target ratio + styled background + proportionally scaled screenshot + semantic padding/alignment
2. If the original's ratio is close to the target slot, put it straight into a standard `.frame-img`, using `cover` or `fit-contain`
3. If a UI image is stretched into a huge strip, split it into 2-3 partial panels of the same size; each panel uses the same height class
4. If the original is too tall, too narrow or too long and fitting cannot fix it, only then regenerate it at the target ratio as a "screenshot redesign / UI scene image"
5. If the original must be kept, put it into a standard frame with `fit-contain` and accept the white space; do not crop away key text

### C. Prompt suffix

End every image prompt with this spec constraint:

```text
The output must be a [16:9/16:10/4:3/3:2] landscape composition, subject centred with margins kept, medium visual density, with the same visual scale and margins as the other images in its group. Keep only the core graphic/image itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders, extra-long strips, portrait images or irregular ratios.
```

When one slide needs several images, add:

```text
This is one image in a set. Keep the same aspect ratio, element size, margins, line weight and annotation density as the other images in the set.
```

## Type 1: Humanities documentary photo

For adding a sense of place, emotion and a real-world anchor.

```text
Generate a landscape documentary photo about: [slide concept]. Style like Fujifilm / Leica editorial documentary: natural light, low saturation, slight film grain, a real work or everyday scene, restrained with human warmth. Suited to a Magazine × E-ink deck; leave room for a headline. No commercial staged shots, sci-fi interfaces, AI robots, logos or watermarks. The output must be a [16:9/16:10/4:3] landscape composition, subject centred with margins kept, medium visual density. Keep only the core photo itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders, extra-long strips, portrait images or irregular ratios.
```

## Type 2: Magazine-style infographic

For explaining concepts, processes, comparisons and system relationships.

```text
Generate a landscape magazine-style infographic explaining: [concept/process/relationship]. E-ink style, mainly black, white and grey, with a little low-saturation accent colour; thin lines, grid, numbering, short labels, generous white space. Text in the image is in [Chinese/English], kept short and readable. No cartoons, 3D, neon sci-tech looks or template looks. The output must be a [16:9/16:10] landscape composition, subject centred with margins kept, medium visual density. Keep only the core infographic itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders, extra-long strips, portrait images or irregular ratios.
```

## Type 3: Process / pipeline diagram

For making a process from A to B to C clear.

```text
Generate a landscape process infographic showing: [step 1] → [step 2] → [step 3] → [result]. Magazine × E-ink style: thin arrows, numbered stages, short notes, restrained white space. Text in the image is in [Chinese/English]. Keep only the core flowchart itself; no headers, footers, titles, slide numbers, corner labels, bylines or decorative borders. Ratio: 16:9.
```

## Type 4: Comparison diagram

For before / after, old vs new models, or two ways of working side by side.

```text
Generate a landscape comparison infographic: [old model] on the left, [new model] on the right. Style like an analytical chart in a high-end independent magazine: black, white and grey plus one low-saturation accent colour, thin-line column dividers, short labels, clear hierarchy. Text in the image is in [Chinese/English]. Keep only the core comparison diagram itself; no headers, footers, titles, slide numbers, corner labels, bylines or decorative borders. Ratio: 16:9.
```

## Type 5: System diagram

For relationships between several roles, tools or modules.

```text
Generate a landscape system diagram showing how [roles/tools/modules] connect. E-ink magazine style: nodes, thin lines, arrows, numbering and a few short notes; clear structure, generous white space. Text in the image is in [Chinese/English]. Keep only the core diagram itself; no headers, footers, titles, slide numbers, corner labels, bylines or decorative borders. Ratio: 16:9.
```

## Type 6: Screenshot redesign / UI scene image

For turning real screenshots, code, design files and workspaces into consistent visual assets.

```text
Generate a landscape UI scene image that redesigns [screenshot/interface/workspace content] into a visual suited to a magazine-style deck. Keep the feel of a real product workflow, using a paper-coloured base, thin-line frames, a grid, a few annotations and restrained shadows. Text in the image is in [Chinese/English], short and clear. No real brand logos, flashy dashboards, neon gradients or heavy skeuomorphism. The output must be a 16:10 landscape composition, subject centred with margins kept, medium visual density. Keep only the core UI image itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders, extra-long strips, portrait images or irregular ratios.
```

## Type 7: Big-number data visual

For highlighting one key number or a few metrics.

```text
Generate a landscape big-number data visual. The key number is: [number], meaning: [meaning]. E-ink magazine layout: an oversized serif number, a few short notes, thin lines, white space and a paper texture. Text in the image is in [Chinese/English]. Keep only the core data visual itself; no headers, footers, titles, slide numbers, corner labels, bylines or decorative borders. Ratio: 16:9.
```

---

## Style B: Swiss International image rules

When the deck uses `assets/template-swiss.html` / `layouts-swiss.md`, prefer the prompts below. They go with GPT-M 2.0 and aim to produce images that drop straight into the image slots of the original registered layouts, especially the S22 top banner and the S15/S16 multi-image grids.

### Swiss image hard rules

- Visual anchors: International Typographic Style / Swiss modernism / Helvetica / Josef Müller-Brockmann / Massimo Vignelli
- Composition: strict 12/16-column grid, asymmetric white space, left alignment, hairlines, square-cornered modules
- Colour: only black, white, grey and **one** theme accent (IKB blue by default; if the user chose Lemon Yellow / Lemon Green / Safety Orange, swap in that accent)
- Forbidden: gradients, shadows, rounded corners, glassmorphism, neon, 3D, cartoons, SaaS-template looks, fake logos, decorative borders
- Do not generate a slide shell inside the image: no header, footer, slide number, title bar, corner label, byline or outer frame
- Text in UI images / infographics must be short and stay in one language (Chinese or English); real photos should avoid text where possible
- Settle the layout slot before generating the image: one large image uses `s22-hero-21x9`; multi-image grids use `s15-grid-21x9` or `s16-brief-21x9`
- 21:9 images must keep the key subject inside the central 70% safe area with space all round; do not put faces, key nodes or UI text against the edge

### Swiss type 1: Documentary photo / case-study hero image

For S22 Image Hero, adding a real-world scene as an anchor.

```text
Generate a 21:9 ultra-wide landscape documentary photo about: [slide concept]. Style: Swiss editorial documentary; high contrast, low saturation, calm and restrained, a real office/city/product-in-use scene, composition with lots of negative space, subject inside the central 70% safe area, suited to the top banner of a Swiss International deck. No AI robots, sci-fi interfaces, commercial staged shots, logos, watermarks or text. Keep only the core photo itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders or a slide shell.
```

### Swiss type 2: Infographic / system diagram

For explaining abstract content such as concepts, architecture, processes, or separating data from presentation.

```text
Generate a landscape Swiss Style infographic explaining: [concept/process/system relationship]. Use short sans-serif labels with a Helvetica/Inter feel, a 12/16-column grid, square-cornered modules, 1px hairlines, black, white and grey plus one [IKB blue/Lemon Yellow/Lemon Green/Safety Orange] accent. Text in the image is in [Chinese/English], with no more than 8 characters/words per label. No gradients, shadows, rounded corners, 3D, cartoons, neon or SaaS-template looks. Output ratio [21:9/16:10], subject centred with generous white space. Keep only the core infographic itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders or a slide shell.
```

### Swiss type 3: Screenshot redesign / UI scene image

For redrawing screenshots, workspaces, code and dashboards into a consistent Swiss-style visual.

```text
Generate a landscape UI scene image that redesigns [screenshot/interface/workspace content] in the Swiss International Typographic Style. Use a minimal dashboard / workspace structure: square-cornered panels, hairlines, a 12-column grid, a little [IKB blue/Lemon Yellow/Lemon Green/Safety Orange] accent, no shadows and no rounded corners. Text in the image is in [Chinese/English], short and clear, with no real brand logos. The output must be a 16:10 landscape composition with medium visual density, suited to `.frame-img.r-16x10.fit-contain`. Keep only the core UI image itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders or a slide shell.
```

### Swiss type 4: Single image for a multi-image grid

For adapting the S15/S16 grids to hold images; when a set of 2-6 images sits side by side, generate them one at a time.

```text
Generate a landscape evidence image about: [evidence A/B/C]. This is one image in a set of Swiss Style images: keep square-cornered modules, black, white and grey, a single [IKB blue/Lemon Yellow/Lemon Green/Safety Orange] accent, the same margins, the same line weight and the same visual scale. Text in the image is in [Chinese/English]; short labels are enough. The output must be a [21:9/16:10] landscape composition, suited to the shared image grid of S15/S16. Keep only the core image itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines, decorative borders or a slide shell.
```

### Swiss type 5: Minimal chart / data block

For small data explainer images in S21 or in the S15/S16 image grids.

```text
Generate a landscape Swiss Style data visual. The key data is: [number/comparison/ranking], meaning: [explanation]. Use oversized sans-serif numbers, 1px hairlines, square-cornered colour blocks, black, white and grey plus one [IKB blue/Lemon Yellow/Lemon Green/Safety Orange] accent, like the data layout of a Swiss poster. Text in the image is in [Chinese/English], with only the necessary labels. No gradients, shadows, rounded corners, 3D or decorative borders. Ratio: [16:9/16:10]. Keep only the core data visual itself; do not generate headers, footers, titles, slide numbers, corner labels, bylines or a slide shell.
```

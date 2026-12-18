# Theme colour presets (Themes)

5 carefully tuned theme palettes that keep the "Magazine × E-ink" look intact. **Users may not set custom colours: a bad colour combination makes the slides ugly instantly.** Choose only from the presets below.

---

## How to use

1. Ask the user which one they want (or recommend one based on the content)
2. Open the `<style>` block of `assets/template.html`
3. Find the `:root{` block at the top
4. **Replace as a whole** the lines marked with the "Theme colours" comment: `--ink` / `--ink-rgb` / `--paper` / `--paper-rgb` / `--paper-tint` / `--ink-tint`
5. All other CSS uses `var(--...)`, so no other changes are needed

---

## 🖋 Monocle Classic (Monocle default)

**Good for**: general talks, business launches, tech products; the default that is safe in any setting.
**Character**: pure ink black + warm off-white; the strongest magazine feel, in the vein of Monocle / Apricot / A Book Apart.

```css
--ink:#0a0a0b;
--ink-rgb:10,10,11;
--paper:#f1efea;
--paper-rgb:241,239,234;
--paper-tint:#e8e5de;
--ink-tint:#18181a;
```

---

## 🌊 Indigo Porcelain

**Good for**: tech/research/data talks, engineering culture, in-depth content, tech launch events.
**Character**: deep indigo + porcelain white; calm, rational and deep, like an academic journal or blue-and-white porcelain.

```css
--ink:#0a1f3d;
--ink-rgb:10,31,61;
--paper:#f1f3f5;
--paper-rgb:241,243,245;
--paper-tint:#e4e8ec;
--ink-tint:#152a4a;
```

---

## 🌿 Forest Ink

**Good for**: nature/sustainability/culture/non-fiction content, outdoor brands, environmental topics.
**Character**: deep forest green + ivory; steady, with room to breathe, like an old *National Geographic*.

```css
--ink:#1a2e1f;
--ink-rgb:26,46,31;
--paper:#f5f1e8;
--paper-rgb:245,241,232;
--paper-tint:#ece7da;
--ink-tint:#253d2c;
```

---

## 🍂 Kraft Paper

**Good for**: nostalgia/humanities/reading/history/literature talks, indie magazines, handmade brands.
**Character**: dark brown + warm beige; like a kraft envelope or an old notebook, warm and with a sense of age.

```css
--ink:#2a1e13;
--ink-rgb:42,30,19;
--paper:#eedfc7;
--paper-rgb:238,223,199;
--paper-tint:#e0d0b6;
--ink-tint:#3a2a1d;
```

---

## 🌙 Dune

**Good for**: art/design/creative/fashion talks, gallery booklets, private salons where aesthetics come first.
**Character**: charcoal + sand; restrained, upmarket and neutral, like a desert at dusk or an architecture portfolio.

```css
--ink:#1f1a14;
--ink-rgb:31,26,20;
--paper:#f0e6d2;
--paper-rgb:240,230,210;
--paper-tint:#e3d7bf;
--ink-tint:#2d2620;
```

---

## Which one to recommend

| If it is... | Recommended theme |
|---|---|
| Unsure / first time | 🖋 Monocle Classic |
| AI / tech / product launch | 🌊 Indigo Porcelain |
| Content / industry commentary / culture | 🌿 Forest Ink |
| Book reviews / lifestyle / humanities | 🍂 Kraft Paper |
| Design / art / brand | 🌙 Dune |

---

## Switching rules

- **Use only one theme per deck**; do not switch colours partway through
- The WebGL shader's default main colours (titanium dispersion / silver flow) work with all 5 themes (tested and acceptable)
- Borders / icons driven by `currentColor` follow the section's text colour automatically; no extra adjustment is needed
- Once a theme is chosen, the `<title>` text and the `chrome` text can reinforce the theme's meaning (e.g. pairing Kraft Paper with something like "Vol.03 · Autumn")

## ❌ Things not to do

- ❌ **No mixing** (e.g. ink from Monocle Classic, paper from Dune): it clashes completely
- ❌ **Do not let the user supply an arbitrary hex value**: politely decline and show the 5 presets to choose from
- ❌ **Do not change colours anywhere else in template.html directly**: all the scattered rgba values go through var, so changing :root in one place is enough

Once a theme is chosen, tell the user in the skill conversation: "Using 🖋 Monocle Classic / 🌊 Indigo Porcelain ..." and note it in the deck's project notes, so later iterations stay consistent.

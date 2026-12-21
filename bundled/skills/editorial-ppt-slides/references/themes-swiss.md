# Swiss International style · Theme colour presets (Swiss Themes)

4 high-contrast palettes based on the Swiss International style (Swiss Style). **Each one follows the minimal rule of "refined grey-white background + a single high-saturation accent colour"**: this is the soul of Swiss style, and mixing several accent colours is not allowed.

---

## How to use

1. Ask the user which one they want (or recommend one based on the content)
2. Open the `<style>` block of `assets/template-swiss.html`
3. Find the `:root{` block at the top
4. **Replace as a whole** every variable marked with the "Theme colours" comment: `--paper` / `--paper-rgb` / `--ink` / `--ink-rgb` / `--grey-1` / `--grey-2` / `--grey-3` / `--accent` / `--accent-rgb` / `--accent-on`
5. All other CSS uses `var(--...)`, so no other changes are needed

---

## 🔵 IKB Blue (IKB · International Klein Blue)

**Good for**: general settings, business launches, AI/tech products, design talks. The most classic Swiss-style palette; it never goes wrong.
**Character**: pure white background + IKB (International Klein Blue); extremely calm, rational and academic, like Helvetica Forever or a Massimo Vignelli portfolio.

```css
--paper:#fafaf8;
--paper-rgb:250,250,248;
--ink:#0a0a0a;
--ink-rgb:10,10,10;
--grey-1:#f0f0ee;
--grey-2:#d4d4d2;
--grey-3:#737373;
--accent:#002FA7;
--accent-rgb:0,47,167;
--accent-on:#ffffff;
```

**Usage notes**:
- IKB is a highly saturated deep blue with huge visual impact on large colour blocks (such as `.accent-block`)
- Give KPI numbers the `.accent` class to make them blue, but do not fill the screen with blue: once IKB is everywhere, it looks cheap
- Recommended alternating with `dark` theme slides; IKB highlights on a black background look just as refined

---

## 🟡 Lemon Yellow (Lemon · Cadmium Yellow)

**Good for**: youth, sport, retail, consumer goods, energetic topics, Y2K retro design.
**Character**: light off-white background + lemon yellow; bright, energetic and strongly attention-grabbing, like the visual language of IKEA or Beck Design.

```css
--paper:#fafaf8;
--paper-rgb:250,250,248;
--ink:#0a0a0a;
--ink-rgb:10,10,10;
--grey-1:#f0f0ee;
--grey-2:#d4d4d2;
--grey-3:#737373;
--accent:#FFD500;
--accent-rgb:255,213,0;
--accent-on:#0a0a0a;
```

**Usage notes**:
- Lemon yellow is a light, highly saturated colour, so **`.accent-on` must be pure black** (not white) to stay readable
- Do not put white text on yellow blocks: it washes out
- Lemon yellow works best for single-word highlights (`.mark` / `.underline-accent`)

---

## 🟢 Lemon Green (Lemon Green · Highlighter Green)

**Good for**: ecology, sustainability, health, emerging tech, Gen Z brands, AI start-ups.
**Character**: light off-white background + fluorescent lemon green; futuristic, young and contemporary, like the visuals of Acne Studios or Off-White.

```css
--paper:#fafaf8;
--paper-rgb:250,250,248;
--ink:#0a0a0a;
--ink-rgb:10,10,10;
--grey-1:#f0f0ee;
--grey-2:#d4d4d2;
--grey-3:#737373;
--accent:#C5E803;
--accent-rgb:197,232,3;
--accent-on:#0a0a0a;
```

**Usage notes**:
- Like yellow, fluorescent green is a light colour, so **`.accent-on` must be pure black**
- It looks better on screen than in print, so it suits projected talks
- Recommended for "emerging technology" and "future" topics

---

## 🟠 Safety Orange

**Good for**: industry, warnings, sport, construction, the automotive industry, and the "warning/key point" slides of tech launch events.
**Character**: light off-white background + safety orange; industrial, urgent, a strong visual anchor, like a Saul Bass poster or the Highway Gothic signage system.

```css
--paper:#fafaf8;
--paper-rgb:250,250,248;
--ink:#0a0a0a;
--ink-rgb:10,10,10;
--grey-1:#f0f0ee;
--grey-2:#d4d4d2;
--grey-3:#737373;
--accent:#FF6B35;
--accent-rgb:255,107,53;
--accent-on:#ffffff;
```

**Usage notes**:
- Orange sits between light and dark: **white text is just about readable, but bold is recommended** (`font-weight:600` or more)
- It feels strongly industrial; good for content about "warnings", "decisions" and "turning points"
- Full-slide `.accent` mode is not recommended: a screen full of orange is too harsh; use it for local highlights

---

## Which one to recommend

| If it is... | Recommended theme |
|---|---|
| Unsure / first time / AI/tech/design | 🔵 IKB Blue |
| Young, energetic, consumer, retail | 🟡 Lemon Yellow |
| Ecology, future, Gen Z, emerging | 🟢 Lemon Green |
| Industry, warnings, automotive, urgency | 🟠 Safety Orange |

---

## Switching rules

- **Use only one theme per deck**; do not switch the accent colour partway through
- The grey-scale variables (`--grey-1/2/3`) are identical across all 4 themes; no adjustment needed
- The WebGL grid background reads the `--accent` variable automatically, so a touch of accent colour sneaks in near the mouse while paging
- Once a theme is chosen, you can reinforce its meaning with a related word in the chrome text (e.g. `International / Helvetica` for IKB, `Active / Living` for Lemon Yellow)

---

## ❌ Things not to do

- ❌ **No mixing** (e.g. IKB blue + Lemon Yellow both used as highlights): this completely breaks the Swiss-style "single anchor colour" principle
- ❌ **Do not let the user set an arbitrary custom hex value**: politely decline and show the 4 presets to choose from
- ❌ **Do not change the grey-scale variables**: `--paper` / `--grey-1/2/3` / `--ink` are shared across themes; only the accent changes
- ❌ **Do not use gradients**: Swiss style rejects all gradients; every colour block must be flat
- ❌ **Do not give the accent shadows / rounded corners / transparency**: square corners, flat colour, fully opaque; this is a hard rule of Swiss style

---

## About the grey scale (shared across themes)

| Variable | Value | Use |
|---|---|---|
| `--paper` | `#fafaf8` | Main background (very light warm white) |
| `--grey-1` | `#f0f0ee` | Light grey background (for `.grey-block` / block backgrounds) |
| `--grey-2` | `#d4d4d2` | Mid grey (dividers, borders) |
| `--grey-3` | `#737373` | Dark grey (secondary text / meta) |
| `--ink` | `#0a0a0a` | Main text colour (near black) |

This grey scale is a colour-calibrated "refined grey" that never competes with any accent colour. **Do not** change it to pure white (`#fff`) or pure black (`#000`): that loses the "restrained" quality of Swiss style.

---

Once a theme is chosen, tell the user: "Using 🔵 IKB Blue / 🟡 Lemon Yellow ..." and note it in the deck's project notes, so later iterations stay consistent.

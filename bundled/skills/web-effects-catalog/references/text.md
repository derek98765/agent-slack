# Motion.Lab · text

Extracted from data/effects.ts at a fixed commit; the code is kept as it was. It is a starting point for integration, not a guarantee it works in every environment. Before use, scope it to the DOM, check dependencies, clean up, and handle accessibility.

## typewriter — Typewriter

Characters appear one by one, like typing on a keyboard.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "speed",
    "label": "Speed",
    "min": 20,
    "max": 200,
    "step": 10,
    "default": 80,
    "unit": "ms"
  }
]
```

### HTML

```html
<div id="typewriter"></div>
```

### CSS

```css
#typewriter { font-family: monospace; border-right: 2px solid currentColor; padding-right: 4px; animation: caret 0.8s step-end infinite; }
@keyframes caret { 50% { border-color: transparent; } }
```

### JS

```javascript
const el = document.getElementById('typewriter');
const text = 'Hello, Motion.Lab!';
let i = 0;
setInterval(() => { el.textContent = text.slice(0, i++ % (text.length + 1)); }, 80);
```

## wave-text — Wave Text

Each character moves up and down to form a wave.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 0.8,
    "max": 3,
    "step": 0.1,
    "default": 1.6,
    "unit": "s"
  }
]
```

### HTML

```html
<span class="wave-text">WAVE</span>
```

### CSS

```css
.wave-text span { display: inline-block; animation: wave var(--duration, 1.6s) ease-in-out infinite; }
.wave-text span:nth-child(n) { animation-delay: calc(0.1s * n); }
@keyframes wave { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
```

### JS

```javascript
document.querySelectorAll('.wave-text').forEach(el => el.innerHTML = [...el.textContent].map(c => `<span>${c}</span>`).join(''));
```

## mask-reveal — Mask Reveal

Text is revealed from beneath a mask; often used for hero headings.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2.5,
    "step": 0.1,
    "default": 1.2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="mask-reveal">MOTION</h1>
```

### CSS

```css
.mask-reveal { clip-path: inset(0 0 100% 0); animation: reveal var(--duration, 1.2s) cubic-bezier(0.65, 0, 0.35, 1) forwards; }
@keyframes reveal { to { clip-path: inset(0 0 0 0); } }
```

### JS

```javascript

```

## split-char — Split Character

Each character splits apart vertically and then comes back together.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2,
    "step": 0.1,
    "default": 0.8,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="split-char">SPLIT</h1>
```

### CSS

```css
.split-char span { display: inline-block; animation: split var(--duration, 0.8s) ease-out both; }
.split-char span:nth-child(odd) { animation-name: splitTop; }
.split-char span:nth-child(even) { animation-name: splitBot; }
@keyframes splitTop { from { transform: translateY(-100%); } to { transform: translateY(0); } }
@keyframes splitBot { from { transform: translateY(100%); } to { transform: translateY(0); } }
```

### JS

```javascript
[...document.querySelector('.split-char').textContent].forEach(c => { const s = document.createElement('span'); s.textContent = c; c.replaceWith(s); });
```

## gradient-text — Gradient Text

Text with an HSL gradient background plus a looping animation.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 2,
    "max": 10,
    "step": 0.5,
    "default": 4,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="gradient-text">COLOR</h1>
```

### CSS

```css
.gradient-text { background: linear-gradient(90deg, hsl(0 90% 60%), hsl(120 90% 60%), hsl(240 90% 60%)); background-size: 200% auto; -webkit-background-clip: text; background-clip: text; color: transparent; animation: hue var(--duration, 4s) linear infinite; }
@keyframes hue { to { background-position: 200% 0; } }
```

### JS

```javascript

```

## glitch-text — Glitch Text

An RGB-split glitch effect in a cyberpunk style.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 5,
    "step": 0.1,
    "default": 2.5,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="glitch" data-text="GLITCH">GLITCH</h1>
```

### CSS

```css
.glitch { position: relative; }
.glitch::before, .glitch::after { content: attr(data-text); position: absolute; inset: 0; }
.glitch::before { color: cyan; animation: glitchA var(--duration, 2.5s) infinite; }
.glitch::after { color: magenta; animation: glitchB var(--duration, 2.5s) infinite; }
@keyframes glitchA { 0%, 100% { transform: translate(0); } 20% { transform: translate(-2px, 2px); } 40% { transform: translate(2px, -1px); } }
@keyframes glitchB { 0%, 100% { transform: translate(0); } 20% { transform: translate(2px, -1px); } 40% { transform: translate(-1px, 2px); } }
```

### JS

```javascript

```

## scramble — Scramble

Text first appears as gibberish and gradually decodes into the target text.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.5,
    "max": 3,
    "step": 0.1,
    "default": 1.5,
    "unit": "s"
  }
]
```

### HTML

```html
<span id="scramble"></span>
```

### CSS

```css
#scramble { font-family: monospace; }
```

### JS

```javascript
const el = document.getElementById('scramble');
const target = 'SCRAMBLE';
const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%';
let frame = 0;
const interval = setInterval(() => {
  el.textContent = target.split('').map((c, i) => i < frame / 3 ? c : chars[Math.floor(Math.random() * chars.length)]).join('');
  if (frame++ > target.length * 3) clearInterval(interval);
}, 50);
```

## count-up — Count Up

A number rolls up from 0 to the target value.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "target",
    "label": "Target value",
    "min": 10,
    "max": 9999,
    "step": 1,
    "default": 1234
  }
]
```

### HTML

```html
<span id="count-up">0</span>
```

### CSS

```css
#count-up { font-variant-numeric: tabular-nums; font-weight: 900; font-size: 48px; }
```

### JS

```javascript
const el = document.getElementById('count-up');
const target = 1234;
const duration = 1500;
const start = performance.now();
const tick = (now) => {
  const t = Math.min(1, (now - start) / duration);
  el.textContent = Math.floor(target * (1 - Math.pow(1 - t, 3)));
  if (t < 1) requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
```

## stagger-fade — Stagger Fade

Several pieces of text fade in one after another, with a stagger delay.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Per-item duration",
    "min": 0.2,
    "max": 1.5,
    "step": 0.1,
    "default": 0.5,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "stagger",
    "label": "Interval",
    "min": 0.05,
    "max": 0.5,
    "step": 0.05,
    "default": 0.1,
    "unit": "s"
  }
]
```

### HTML

```html
<ul class="stagger"><li>One</li><li>Two</li><li>Three</li><li>Four</li></ul>
```

### CSS

```css
.stagger li { opacity: 0; animation: fadeIn var(--duration, 0.5s) ease-out forwards; }
.stagger li:nth-child(1) { animation-delay: 0s; }
.stagger li:nth-child(2) { animation-delay: var(--stagger, 0.1s); }
.stagger li:nth-child(3) { animation-delay: calc(var(--stagger, 0.1s) * 2); }
.stagger li:nth-child(4) { animation-delay: calc(var(--stagger, 0.1s) * 3); }
@keyframes fadeIn { to { opacity: 1; transform: translateY(0); } }
```

### JS

```javascript

```

## vertical-marquee — Vertical Marquee

Text scrolls vertically from bottom to top.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 5,
    "max": 30,
    "step": 1,
    "default": 15,
    "unit": "s"
  }
]
```

### HTML

```html
<div class="vmarquee"><div>Design · Design · Design · Design</div><div>Design · Design · Design · Design</div></div>
```

### CSS

```css
.vmarquee { height: 60px; overflow: hidden; }
.vmarquee > div { animation: vm var(--duration, 15s) linear infinite; }
@keyframes vm { from { transform: translateY(0); } to { transform: translateY(-100%); } }
```

### JS

```javascript

```

## text-shadow-shift — Shadow Shift

The text shadow shifts in a loop, giving a flickering neon feel.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "intensity",
    "label": "Strength",
    "min": 2,
    "max": 12,
    "step": 1,
    "default": 6,
    "unit": "px"
  }
]
```

### HTML

```html
<h1 class="tss">SHADOW</h1>
```

### CSS

```css
.tss { font-size: 36px; font-weight: 900; color: white; text-shadow: var(--intensity, 6px) 0 hsl(320 90% 60%); animation: tss var(--duration, 2s) ease-in-out infinite alternate; }
@keyframes tss { from { text-shadow: var(--intensity, 6px) 0 hsl(320 90% 60%); } to { text-shadow: calc(var(--intensity, 6px) * -1) 0 hsl(180 90% 60%); } }
```

### JS

```javascript

```

## text-3d — 3D Text

Stacked layers of text create a 3D perspective effect.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "layers",
    "label": "Layers",
    "min": 3,
    "max": 12,
    "step": 1,
    "default": 6
  },
  {
    "kind": "range",
    "key": "depth",
    "label": "Depth",
    "min": 1,
    "max": 4,
    "step": 1,
    "default": 2,
    "unit": "px"
  }
]
```

### HTML

```html
<h1 class="t3d" data-text="3D">3D</h1>
```

### CSS

```css
.t3d { position: relative; font-size: 56px; font-weight: 900; color: white; }
.t3d::before, .t3d::after { content: attr(data-text); position: absolute; inset: 0; }
.t3d::before { color: hsl(320 90% 60%); transform: translate(var(--depth, 2px), var(--depth, 2px)); }
.t3d::after { color: hsl(200 90% 60%); transform: translate(calc(var(--depth, 2px) * -1), calc(var(--depth, 2px) * -1)); }
```

### JS

```javascript

```

## text-rotate-in — Char Rotate

Each character rotates in one after another, for strong emphasis.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Per-item duration",
    "min": 0.3,
    "max": 1.2,
    "step": 0.1,
    "default": 0.6,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "stagger",
    "label": "Interval",
    "min": 0.05,
    "max": 0.4,
    "step": 0.05,
    "default": 0.1,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="tri">ROTATE</h1>
```

### CSS

```css
.tri span { display: inline-block; opacity: 0; animation: tri var(--duration, 0.6s) ease-out forwards; }
.tri span:nth-child(1) { animation-delay: 0s; }
.tri span:nth-child(2) { animation-delay: var(--stagger, 0.1s); }
.tri span:nth-child(3) { animation-delay: calc(var(--stagger, 0.1s) * 2); }
@keyframes tri { from { opacity: 0; transform: rotateY(180deg); } to { opacity: 1; transform: rotateY(0); } }
```

### JS

```javascript
[...document.querySelector('.tri').textContent].forEach(c => { const s = document.createElement('span'); s.textContent = c; c.replaceWith(s); });
```

## letter-spacing-wave — Letter Spacing

Letter spacing changes in a loop, giving a breathing rhythm.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 5,
    "step": 0.1,
    "default": 2.5,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "max",
    "label": "Max spacing",
    "min": 4,
    "max": 24,
    "step": 1,
    "default": 12,
    "unit": "px"
  }
]
```

### HTML

```html
<h1 class="lsw">BREATHE</h1>
```

### CSS

```css
.lsw { font-size: 32px; font-weight: 900; letter-spacing: 0; animation: lsw var(--duration, 2.5s) ease-in-out infinite; }
@keyframes lsw { 0%, 100% { letter-spacing: 0; } 50% { letter-spacing: var(--max, 12px); } }
```

### JS

```javascript

```

## underline-draw — Underline Draw

An underline is drawn from left to right in segments; suits links.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2,
    "step": 0.1,
    "default": 0.8,
    "unit": "s"
  }
]
```

### HTML

```html
<a class="ul-draw">HOVER LINK</a>
```

### CSS

```css
.ul-draw { position: relative; font-size: 28px; font-weight: 700; color: inherit; text-decoration: none; }
.ul-draw::after { content: ""; position: absolute; left: 0; bottom: -4px; height: 3px; width: 0; background: currentColor; animation: ulDraw var(--duration, 0.8s) ease-out forwards; }
@keyframes ulDraw { to { width: 100%; } }
```

### JS

```javascript

```

## highlight-sweep — Highlight Sweep

A highlight bar sweeps across the text from left to right; often used for emphasis.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1.5,
    "max": 4,
    "step": 0.1,
    "default": 2.5,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="hl-sweep">SWEEP</h1>
```

### CSS

```css
.hl-sweep { position: relative; display: inline-block; font-size: 36px; font-weight: 900; }
.hl-sweep::before { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, hsl(50 100% 60%), transparent); transform: translateX(-100%); animation: sweep var(--duration, 2.5s) ease-in-out infinite; mix-blend-mode: multiply; }
@keyframes sweep { 50% { transform: translateX(100%); } }
```

### JS

```javascript

```

## text-blink-cursor — Blink Cursor

A blinking cursor like a terminal's; minimalist style.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "speed",
    "label": "Speed",
    "min": 0.3,
    "max": 1.5,
    "step": 0.1,
    "default": 0.8,
    "unit": "s"
  }
]
```

### HTML

```html
<span class="cursor-t">Typing</span>
```

### CSS

```css
.cursor-t { font-family: monospace; font-size: 24px; font-weight: 700; }
.cursor-t::after { content: "_"; margin-left: 2px; animation: blink var(--speed, 0.8s) step-end infinite; }
@keyframes blink { 50% { opacity: 0; } }
```

### JS

```javascript

```

## rainbow-text — Rainbow Text

The text color cycles through the colors of the rainbow.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 6,
    "step": 0.1,
    "default": 3,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="rainbow">RAINBOW</h1>
```

### CSS

```css
.rainbow { font-size: 40px; font-weight: 900; background: linear-gradient(90deg, hsl(0 90% 60%), hsl(60 90% 60%), hsl(120 90% 60%), hsl(180 90% 60%), hsl(240 90% 60%), hsl(300 90% 60%), hsl(360 90% 60%)); background-size: 200% auto; -webkit-background-clip: text; background-clip: text; color: transparent; animation: rb var(--duration, 3s) linear infinite; }
@keyframes rb { to { background-position: 200% 0; } }
```

### JS

```javascript

```

## text-flip-3d — Flip 3D

The whole text flips 360 degrees around the Y axis, like a card.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<div class="flip3d-wrap"><h1 class="flip3d">FLIP</h1></div>
```

### CSS

```css
.flip3d-wrap { perspective: 600px; }
.flip3d { font-size: 40px; font-weight: 900; display: inline-block; animation: flip3d var(--duration, 2s) ease-in-out infinite; transform-style: preserve-3d; }
@keyframes flip3d { 0% { transform: rotateY(0); } 50% { transform: rotateY(360deg); } 100% { transform: rotateY(360deg); } }
```

### JS

```javascript

```

## number-marquee — Number Marquee

Numbers roll like the flipping digits of a flip clock.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "speed",
    "label": "Speed",
    "min": 200,
    "max": 1500,
    "step": 100,
    "default": 600,
    "unit": "ms"
  }
]
```

### HTML

```html
<div class="nmarquee"><span class="num" data-num="0"></span></div>
```

### CSS

```css
.nmarquee { display: flex; gap: 8px; font-family: monospace; font-size: 48px; font-weight: 900; height: 60px; overflow: hidden; }
.nmarquee .num { position: relative; height: 60px; min-width: 40px; text-align: center; }
.nmarquee .num-track { position: absolute; left: 0; right: 0; transition: transform 0.5s ease; }
```

### JS

```javascript
const numEl = document.querySelector('.num');
let cur = 0;
function render() {
  let track = '';
  for (let i = 0; i < 10; i++) track += `<div>${i}</div>`;
  numEl.innerHTML = `<div class="num-track" style="transform:translateY(-${cur * 60}px)">${track}</div>`;
  cur = (cur + 1) % 10;
}
render();
setInterval(render, params.speed);
```

## text-fade-up — Text Fade Up

Text fades in and slides up from below; an elegant entrance.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2,
    "step": 0.1,
    "default": 0.9,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "distance",
    "label": "Distance",
    "min": 10,
    "max": 60,
    "step": 5,
    "default": 24,
    "unit": "px"
  }
]
```

### HTML

```html
<h1 class="text-fade-up">MOTION</h1>
```

### CSS

```css
.text-fade-up { animation: textFadeUp var(--duration, 0.9s) cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes textFadeUp { from { opacity: 0; transform: translateY(var(--distance, 24px)); } to { opacity: 1; transform: translateY(0); } }
```

### JS

```javascript

```

## text-slide-left — Text Slide Left

Text slides in from the right into place; a horizontal entrance.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2,
    "step": 0.1,
    "default": 0.8,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "distance",
    "label": "Distance",
    "min": 20,
    "max": 100,
    "step": 5,
    "default": 40,
    "unit": "px"
  }
]
```

### HTML

```html
<h1 class="text-slide-left">SLIDE</h1>
```

### CSS

```css
.text-slide-left { animation: textSlideLeft var(--duration, 0.8s) cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes textSlideLeft { from { opacity: 0; transform: translateX(var(--distance, 40px)); } to { opacity: 1; transform: translateX(0); } }
```

### JS

```javascript

```

## text-zoom-in — Text Zoom In

Text zooms in from a distance as it enters, with impact.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.4,
    "max": 2,
    "step": 0.1,
    "default": 0.8,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-zoom-in">ZOOM</h1>
```

### CSS

```css
.text-zoom-in { animation: textZoomIn var(--duration, 0.8s) cubic-bezier(0.34, 1.56, 0.64, 1) both; }
@keyframes textZoomIn { from { opacity: 0; transform: scale(0.3); letter-spacing: 0.3em; } to { opacity: 1; transform: scale(1); letter-spacing: -0.02em; } }
```

### JS

```javascript

```

## text-blur-reveal — Blur Reveal

Text is revealed from blurred to sharp; soft and mysterious.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.5,
    "max": 2.5,
    "step": 0.1,
    "default": 1.2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-blur-reveal">REVEAL</h1>
```

### CSS

```css
.text-blur-reveal { animation: textBlurReveal var(--duration, 1.2s) ease-out both; }
@keyframes textBlurReveal { from { opacity: 0; filter: blur(20px); letter-spacing: 0.4em; } to { opacity: 1; filter: blur(0); letter-spacing: -0.02em; } }
```

### JS

```javascript

```

## text-glitch-rgb — RGB Glitch

The text's red, green and blue channels split apart in a glitch; cyberpunk style.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 5,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="rgb-glitch" data-text="RGB">RGB</h1>
```

### CSS

```css
.rgb-glitch { position: relative; }
.rgb-glitch::before, .rgb-glitch::after { content: attr(data-text); position: absolute; inset: 0; mix-blend-mode: screen; }
.rgb-glitch::before { color: hsl(0 100% 55%); animation: rgbR var(--duration, 2s) infinite; }
.rgb-glitch::after { color: hsl(180 100% 55%); animation: rgbB var(--duration, 2s) infinite; }
@keyframes rgbR { 0%, 100% { transform: translate(0); } 20% { transform: translate(-3px, 1px); } 40% { transform: translate(2px, -2px); } 60% { transform: translate(-1px, 2px); } }
@keyframes rgbB { 0%, 100% { transform: translate(0); } 20% { transform: translate(3px, -1px); } 40% { transform: translate(-2px, 2px); } 60% { transform: translate(1px, -2px); } }
```

### JS

```javascript

```

## text-neon — Neon Text

Text with a glowing neon effect, like a nightclub sign.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-neon">NEON</h1>
```

### CSS

```css
.text-neon { color: hsl(320 100% 70%); text-shadow: 0 0 6px hsl(320 100% 60%), 0 0 14px hsl(320 100% 55%), 0 0 28px hsl(320 100% 50%), 0 0 50px hsl(320 100% 45%); animation: neonFlicker var(--duration, 2s) ease-in-out infinite; }
@keyframes neonFlicker { 0%, 100% { opacity: 1; } 92% { opacity: 1; } 93% { opacity: 0.4; } 94% { opacity: 1; } 96% { opacity: 0.6; } 97% { opacity: 1; } }
```

### JS

```javascript

```

## text-fire — Fire Text

Text with a fiery gradient and flicker; feels like it is burning.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-fire">FIRE</h1>
```

### CSS

```css
.text-fire { background: linear-gradient(0deg, hsl(0 90% 50%), hsl(20 100% 55%), hsl(45 100% 60%), hsl(0 90% 50%)); background-size: 100% 200%; -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 -2px 6px hsl(20 100% 50%)); animation: fireFlicker var(--duration, 2s) ease-in-out infinite; }
@keyframes fireFlicker { 0%, 100% { background-position: 0% 0%; } 50% { background-position: 0% 100%; } }
```

### JS

```javascript

```

## text-ice — Ice Text

Text with a frosty blue-and-white gradient and crystal sheen; feels cold.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2.5,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-ice">ICE</h1>
```

### CSS

```css
.text-ice { background: linear-gradient(135deg, hsl(190 90% 80%), hsl(210 80% 95%), hsl(200 90% 70%), hsl(220 60% 85%)); background-size: 200% 200%; -webkit-background-clip: text; background-clip: text; color: transparent; text-shadow: 0 0 12px hsl(200 100% 80%); animation: iceShimmer var(--duration, 2.5s) ease-in-out infinite; }
@keyframes iceShimmer { 0%, 100% { background-position: 0% 0%; } 50% { background-position: 100% 100%; } }
```

### JS

```javascript

```

## text-metallic — Metallic Text

Text with a metallic sheen gradient; a premium look.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 5,
    "step": 0.1,
    "default": 2.5,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-metallic">METAL</h1>
```

### CSS

```css
.text-metallic { background: linear-gradient(180deg, hsl(0 0% 85%) 0%, hsl(0 0% 35%) 45%, hsl(0 0% 75%) 50%, hsl(0 0% 30%) 55%, hsl(0 0% 80%) 100%); background-size: 100% 200%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: metalShine var(--duration, 2.5s) ease-in-out infinite; }
@keyframes metalShine { 0%, 100% { background-position: 0% 0%; } 50% { background-position: 0% 100%; } }
```

### JS

```javascript

```

## text-outline — Outline Text

Text shown as an outline only, breathing in a loop; minimalist style.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-outline">OUTLINE</h1>
```

### CSS

```css
.text-outline { color: transparent; -webkit-text-stroke: 2px hsl(280 90% 60%); animation: outlinePulse var(--duration, 2s) ease-in-out infinite; }
@keyframes outlinePulse { 0%, 100% { -webkit-text-stroke-color: hsl(280 90% 60%); } 50% { -webkit-text-stroke-color: hsl(200 90% 60%); } }
```

### JS

```javascript

```

## text-typewriter-multi — Multi Typewriter

Several lines are typed in one after another, cycling in a loop.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "speed",
    "label": "Speed",
    "min": 30,
    "max": 200,
    "step": 10,
    "default": 80,
    "unit": "ms"
  }
]
```

### HTML

```html
<span id="multi-tw"></span>
```

### CSS

```css
#multi-tw { font-family: monospace; font-weight: 800; }
#multi-tw::after { content: "▌"; animation: blink 0.8s step-end infinite; }
@keyframes blink { 50% { opacity: 0; } }
```

### JS

```javascript
const el = document.getElementById('multi-tw');
const lines = ['Hello.', 'I am Motion.', 'Built for effects.'];
let li = 0, ci = 0, del = false;
setInterval(() => {
  const t = lines[li];
  ci += del ? -1 : 1;
  el.textContent = t.slice(0, ci);
  if (!del && ci >= t.length) { del = true; setTimeout(() => {}, 800); }
  else if (del && ci <= 0) { del = false; li = (li + 1) % lines.length; }
}, 90);
```

## text-delete-retype — Delete Retype

Text is typed, deleted and typed again, in a looping demo.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "speed",
    "label": "Speed",
    "min": 30,
    "max": 200,
    "step": 10,
    "default": 70,
    "unit": "ms"
  }
]
```

### HTML

```html
<span id="del-retype"></span>
```

### CSS

```css
#del-retype { font-family: monospace; font-weight: 800; }
#del-retype::after { content: "▌"; animation: blink 0.8s step-end infinite; }
@keyframes blink { 50% { opacity: 0; } }
```

### JS

```javascript
const el = document.getElementById('del-retype');
const text = 'DELETE & RETYPE';
let i = 0, del = false;
setInterval(() => { i += del ? -1 : 1; el.textContent = text.slice(0, i); if (i >= text.length) del = true; else if (i <= 0) del = false; }, 70);
```

## text-wave-3d — Wave 3D

Characters rise and fall in a wave with 3D perspective; a wave with depth.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 4,
    "step": 0.1,
    "default": 2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="wave-3d">WAVE</h1>
```

### CSS

```css
.wave-3d { perspective: 400px; }
.wave-3d span { display: inline-block; animation: wave3d var(--duration, 2s) ease-in-out infinite; }
.wave-3d span:nth-child(n) { animation-delay: calc(0.08s * n); }
@keyframes wave3d { 0%, 100% { transform: translateY(0) rotateX(0); } 50% { transform: translateY(-14px) rotateX(60deg); } }
```

### JS

```javascript
[...document.querySelector('.wave-3d').textContent].forEach(c => { const s = document.createElement('span'); s.textContent = c; c.replaceWith(s); });
```

## text-bounce — Bounce Text

Characters bounce one after another; lively and fun.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 3,
    "step": 0.1,
    "default": 1.6,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="text-bounce">BOUNCE</h1>
```

### CSS

```css
.text-bounce span { display: inline-block; animation: textBounce var(--duration, 1.6s) ease-in-out infinite; }
.text-bounce span:nth-child(n) { animation-delay: calc(0.1s * n); }
@keyframes textBounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-18px); } }
```

### JS

```javascript
[...document.querySelector('.text-bounce').textContent].forEach(c => { const s = document.createElement('span'); s.textContent = c; c.replaceWith(s); });
```

## text-rainbow-shift — Rainbow Shift

Text cycles through rainbow colors and shifts slightly; dreamy.

Difficulty: 1/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Cycle",
    "min": 1,
    "max": 6,
    "step": 0.1,
    "default": 3,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="rainbow-shift">RAINBOW</h1>
```

### CSS

```css
.rainbow-shift { background: linear-gradient(90deg, hsl(0 90% 60%), hsl(60 90% 60%), hsl(120 90% 60%), hsl(180 90% 60%), hsl(240 90% 60%), hsl(300 90% 60%), hsl(360 90% 60%)); background-size: 300% auto; -webkit-background-clip: text; background-clip: text; color: transparent; animation: rbShift var(--duration, 3s) linear infinite; }
@keyframes rbShift { to { background-position: 300% 0; } }
```

### JS

```javascript

```

## text-shadow-long — Long Shadow

Text with a very long shadow; a strong layered, 3D feel.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "depth",
    "label": "Depth",
    "min": 4,
    "max": 20,
    "step": 1,
    "default": 10
  }
]
```

### HTML

```html
<h1 class="long-shadow">SHADOW</h1>
```

### CSS

```css
.long-shadow { color: hsl(0 0% 100%); text-shadow: 1px 1px 0 hsl(280 60% 40%), 2px 2px 0 hsl(280 60% 38%), 3px 3px 0 hsl(280 60% 36%), 4px 4px 0 hsl(280 60% 34%), 5px 5px 0 hsl(280 60% 32%), 6px 6px 0 hsl(280 60% 30%), 7px 7px 0 hsl(280 60% 28%), 8px 8px 0 hsl(280 60% 26%), 9px 9px 0 hsl(280 60% 24%), 10px 10px 12px hsl(280 80% 10%); }
```

### JS

```javascript

```

## text-stroke-animate — Stroke Animate

SVG outlined text is drawn step by step along its paths, like handwriting.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 1,
    "max": 5,
    "step": 0.2,
    "default": 2.5,
    "unit": "s"
  }
]
```

### HTML

```html
<svg viewBox="0 0 300 80"><text class="stroke-text" x="150" y="60" text-anchor="middle">STROKE</text></svg>
```

### CSS

```css
.stroke-text { font-size: 56px; font-weight: 900; fill: transparent; stroke: hsl(280 90% 60%); stroke-width: 2; stroke-dasharray: 600; stroke-dashoffset: 600; animation: strokeDraw var(--duration, 2.5s) ease-out infinite alternate; }
@keyframes strokeDraw { to { stroke-dashoffset: 0; } }
```

### JS

```javascript

```

## text-split-reveal — Split Reveal

Text splits in the middle and opens up and down to reveal itself; dramatic.

Difficulty: 3/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.6,
    "max": 2.5,
    "step": 0.1,
    "default": 1.2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="split-reveal" data-text="SPLIT">SPLIT</h1>
```

### CSS

```css
.split-reveal { position: relative; overflow: hidden; }
.split-reveal::before { content: attr(data-text); position: absolute; inset: 0; clip-path: inset(0 0 50% 0); transform: translateY(-100%); animation: splitTop var(--duration, 1.2s) cubic-bezier(0.65, 0, 0.35, 1) forwards; }
@keyframes splitTop { to { transform: translateY(0); } }
```

### JS

```javascript

```

## text-char-fall — Char Fall

Characters drop in from above one after another, like a waterfall.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Duration",
    "min": 0.6,
    "max": 2.5,
    "step": 0.1,
    "default": 1.2,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="char-fall">FALL</h1>
```

### CSS

```css
.char-fall span { display: inline-block; opacity: 0; animation: charFall var(--duration, 1.2s) cubic-bezier(0.34, 1.56, 0.64, 1) both; }
.char-fall span:nth-child(n) { animation-delay: calc(0.1s * n); }
@keyframes charFall { from { opacity: 0; transform: translateY(-60px) rotate(-20deg); } to { opacity: 1; transform: translateY(0) rotate(0); } }
```

### JS

```javascript
[...document.querySelector('.char-fall').textContent].forEach(c => { const s = document.createElement('span'); s.textContent = c; c.replaceWith(s); });
```

## text-word-fly — Word Fly

Words fly in from a distance one after another, with a stagger delay.

Difficulty: 2/3. Parameters:

```json
[
  {
    "kind": "range",
    "key": "duration",
    "label": "Per-item duration",
    "min": 0.4,
    "max": 1.5,
    "step": 0.1,
    "default": 0.7,
    "unit": "s"
  },
  {
    "kind": "range",
    "key": "stagger",
    "label": "Interval",
    "min": 0.05,
    "max": 0.4,
    "step": 0.05,
    "default": 0.12,
    "unit": "s"
  }
]
```

### HTML

```html
<h1 class="word-fly"><span>Motion</span> <span>Lab</span> <span>Effects</span></h1>
```

### CSS

```css
.word-fly span { display: inline-block; opacity: 0; animation: wordFly var(--duration, 0.7s) cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.word-fly span:nth-child(1) { animation-delay: 0s; }
.word-fly span:nth-child(2) { animation-delay: var(--stagger, 0.12s); }
.word-fly span:nth-child(3) { animation-delay: calc(var(--stagger, 0.12s) * 2); }
@keyframes wordFly { from { opacity: 0; transform: translateZ(-200px) rotateY(40deg); } to { opacity: 1; transform: translateZ(0) rotateY(0); } }
```

### JS

```javascript

```

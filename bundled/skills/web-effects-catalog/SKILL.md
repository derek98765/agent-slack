---
name: web-effects-catalog
description: "Extension of animate-web: a catalogue of 160 ready-made decorative web effects with HTML/CSS/JS (text reveals, typewriter, glitch, scramble, count-up, hover tilt/magnetic/glow, flip cards, cursor effects, particle and WebGL backgrounds, parallax, scroll progress). Use for expressive effects on marketing, landing and first-time moments: pick an effect here, then build it by animate-web's rules. Not for UI component motion (buttons, menus, modals, drawers, toasts, tabs): use animate-web."
---

> Adapted from yangxu128/Motion.Lab at commit fbfda03 (MIT, see `LICENSE`), via Open Design's `motion-lab` skill
> (Apache-2.0, see `LICENSE-open-design`). Changes: renamed; made an extension of animate-web; Open Design host notes
> removed; the wrong `text-typewriter` example id fixed to `typewriter`; translated to English. Effect ids, parameters
> and code keep the upstream values.

# Web effects catalogue

An extension of [animate-web](../animate-web/SKILL.md). animate-web decides **whether** something animates and **how**
(tool, easing, duration, interruption, reduced motion). This catalogue supplies **what** for expressive, decorative
effects. When the two disagree, animate-web wins.

## Before you pick an effect

1. **Run animate-web's gate first.** Decorative effects belong to its rare / first-time tier and to marketing pages:
   heroes, launches, onboarding, celebrations, explainers. Never on things used dozens of times a day, keyboard
   actions, or data the user is reading or acting on.
2. **UI components are not here.** Button press, dropdown, tooltip, modal, drawer, toast, accordion, tabs,
   hold-to-confirm and drag-to-dismiss: use animate-web and its RECIPES.md, even when an entry here looks similar.
3. **One or two effects per page**, chosen for what they say. Don't fill a page with effects to show off the library.

## Use it

1. Name the state or action the effect expresses, and look at the project's components and stack. Find a match in
   `references/index.md` by id, name, category or tag.
2. Read only that id's section in its category file: `references/basic.md`, `references/text.md`,
   `references/interaction.md` or `references/advanced.md`. Each has its parameters and the original HTML/CSS/JS. No
   download is needed.
3. **Treat the code as a sketch, not a finished build.** Rebuild it by animate-web's rules:
   - its strong easing curves, not the defaults in the example (`ease`, `ease-out`, `linear` on non-constant motion);
   - its durations: the examples often run 0.8s or more, which is only right for marketing and explanatory motion;
   - `transform` and `opacity`, not layout properties;
   - `@media (hover: hover) and (pointer: fine)` around hover effects;
   - a `prefers-reduced-motion` version for every effect: a static or gentler state, never nothing. None of the
     examples has one.
4. Adapt it to the real DOM and component lifecycle, keeping the user's content and brand. CSS values need correct
   units; check that the JS actually uses the parameters, not just the demo controls. Scope global selectors to the
   component, and don't let several instances share state.
5. **Dependencies:** confirm them from the code. Three.js, GSAP and the like don't come with this skill. Reuse a
   version the project already has, and don't add several animation libraries. Size canvas/WebGL to its container and
   device pixel ratio, and say what it costs in performance.
6. **Clean up** `requestAnimationFrame` loops, timers, scroll/pointer listeners and render resources; in React, in the
   effect cleanup. Throttle scroll listeners to animation frames. An effect must never block clicks or keyboard
   feedback, and interactive effects work with keyboard, touch and focus too.
7. **Check it** where your tools allow: that it runs, triggers, stops, unmounts and re-enters cleanly. Report what you
   actually saw; if you only read the code, say so. Remove hard-coded sizes, placeholder text and demo asset paths;
   never ship an example unchanged.

## Common requests

- A click ripple on a marketing CTA: `click-ripple-material`.
- A typed headline: `typewriter`; several lines: `text-typewriter-multi`.
- A card that flips on hover: `hover-flip-card`.
- Content revealed on scroll: `scroll-reveal`. For a UI list, use animate-web's stagger and scroll reveal recipes
  instead.
- A particle background: choose by purpose among `particle-fountain`, `canvas-starfield`, `flow-field` and
  `particle-galaxy`.

Effects are for parts of a page. This skill does not build the Motion.Lab site or its preview app.

## Licence

`references/license.md` carries the upstream licence. When you copy an effect's code into a project, keep the
upstream attribution and licence text with it.

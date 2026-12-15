---
name: liquid-glass
description: Build liquid glass effects for cards, panels, modals, popovers, and buttons. Use for crisp backdrop refraction, hover reflections, elastic dragging, and contact-local button presses with a release ripple.
---

# Liquid Glass

Match the effect to the component. Use the glass surface for cards, panels, modals, and popovers. Add elastic drag to panels designed to move. Apply the press effect to buttons when press feedback is wanted, including buttons inside a glass panel. Keep existing open and close transitions unless the request calls for changes.
When the user asks for liquid glass without naming a target, apply it to the container and preserve its existing buttons.
Before applying liquid glass to a button, check whether the project's component library provides a liquid glass button or variant.

## Glass surface

- Render the backdrop once to a texture before drawing the glass and align it with the viewport and scroll offset. A Three.js scene can share its linear-color render target. On a DOM-only page without a usable texture, use a readable translucent surface with a subtle rim.
- Measure the element's DOM rect in CSS pixels and convert fragment coordinates to the same space, including the vertical axis. Use a rounded-box signed distance and derivative-based edge coverage. Keep the face flat and concentrate curvature near the rounded rim.
- Build a unit entrance normal from the rounded-box gradient and a smooth tilt. With an eye-facing normal, a ray along negative Z, and thickness in CSS pixels, sample transmission at:

```glsl
vec3 ray = refract(vec3(0., 0., -1.), normal, 1. / 1.46);
vec2 offsetPx = thicknessPx * ray.xy / max(-ray.z, 0.15);
vec2 sampleUV = (fragmentPx + offsetPx) / viewportPx;
```

- Sample reflected color farther along the rim normal and strengthen it at grazing angles. Let hover shift the reflection and apparent thickness locally. Use linear filtering, a filtered source for minification, and a drawing buffer sized to the CSS rect times device scale. Render text and focus indicators at display density.
- In the [draggable glass demo](demo/panel-refraction/index.html), check how a thin diagonal, bright window frame, or shoreline bends at the rim while staying recognizable through the face. Test bright and dark backdrops at 1× and 2×.

## Elastic drag

Give the title or grip pointer capture and translate the panel with the pointer. Drive a separate damped spring from movement impulses and anchor shear near the grip so the far edge lags on reversal. Apply the displayed transform to the glass, text, icons, and hit targets together. With a worker renderer, update the DOM transform when the matching frame is acknowledged. Release capture on cancel, offer a keyboard move or reset, and suppress spring oscillation under reduced motion.

## Button press

- Keep contact, activation, and release separate. The native button owns activation and keyboard semantics. On pointer down, capture the pointer and save the contact in local coordinates relative to the undeformed button. Spring toward the held pose and indent near the contact with a Gaussian falloff. Reduce optical thickness there on glass.
- Keep the contact fixed through release. Resolve the drag threshold before treating a gesture as a tap. Keep visible focus and use the button center for Space or Enter. On cancel, blur, or lost capture, clear the held state and discard pending activation.
- Use button dimensions to measure the wave in physical space so it travels consistently across buttons of different shapes:

```glsl
vec2 delta = (uv - contactUV) * buttonSize;
float reach = length(max(contactUV, 1. - contactUV) * buttonSize);
float travel = (1. - pow(1. - t, 1.7)) * (reach + bandWidth);
float d = (length(delta) - travel) / bandWidth;
float crest = exp(-d*d);
float wake = exp(-pow((d + 1.1) / 1.6, 2.));
```

- Advance `t` from zero to one on release. On glass, displace the backdrop outward by the difference between crest and wake, briefly split RGB at the crest, and light the rim as the wave reaches it. On solid or gradient buttons, suggest the dent with local shading and carry the ripple across the button's own fill while keeping the surface opaque.
- Share one clock across the surface, icon, and label. Keep any label displacement brief and confined to the crest. Start with a 700–1000 ms glass release, tune at actual button size, and fade the wave before shutting down the effect. A fresh press replaces the previous wave. Under reduced motion, use a static held highlight and immediate release.
- In the [button press demo](demo/button-press/index.html), check that an off-center release reaches the near edge first. Also test a long hold, a quick double tap, keyboard activation, and pointer cancellation.

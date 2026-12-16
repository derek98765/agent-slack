---
name: direct-motion-video
description: "Plan and direct a timed motion-graphics video (promo, explainer, title card, launch film, kinetic type) rendered to MP4 with hyperframes: brief, beat map, art direction, pacing, type in motion, sound, replicating a reference video. Not for website or app UI animation: use animate-web for that."
---

> Adapted from Open Design's `motion-design` skill (nexu-io/open-design, skills/motion-design, commit a23b2a3),
> Apache-2.0. Changes: renamed; Open Design's host commands, player and composition contract replaced with the
> hyperframes skills; the craft sections are unchanged.

# Direct a motion video

This skill is the direction layer: it decides what the film says and how it moves, so viewers understand and
remember one clear idea while wanting to watch it move. Build, check and render the film with the `hyperframes`
skill (composition contract, work loop) and `hyperframes-cli` (commands). Where this skill and hyperframes differ on
a technical detail, hyperframes wins.

## When this applies

Use it for a timed video: a film, promo, explainer, showreel, title card or reference replication. The delivery is
editable HyperFrames source plus a rendered MP4; never describe an unrendered video as complete. For pointer- or
scroll-driven interaction or UI micro-animation, deliver runnable HTML/code instead (animate-web); do not flatten a
requested interaction into a video.

Where your tools allow visual iteration, examine the opening, key transformation, transition, text hold and ending at
intended size, plus continuous playback. Correct the largest observable defect, then revisit only affected moments. A
runnable file alone is not proof of successful motion. Distinguish what was observed from what was only specified;
never invent quality measurements.

## Resolve the brief without stalling

Use the user's assets, references, script and previous decisions first. Resolve:
message and audience; destination/aspect; duration; exact copy; must-show assets;
visual direction; audio; and required output. Ask only when missing information
would change the story or make the result misleading. Otherwise choose a coherent
direction and state the meaningful assumption briefly. Do not impose three
style options or an approval round on a user who asked you to make the piece.

For an unconstrained short film, a useful starting point is 12–18 seconds,
16:9, 1920×1080, 30fps, no invented voiceover, and a replayable source. A portrait
social brief calls for 9:16. Existing brand, timing, platform and copy override
these defaults. Do not invent product claims, metrics, testimonials or assets.

Create a compact beat map as part of the plan, not a second document:
`time → viewer takeaway → focal object → transformation → copy/audio → exit`.
Time budget includes entrances, reading holds and exits. Choose a recurring
object, shape, line or typographic motif that connects the beats.

Example mechanism for a focus product (adapt, do not copy as a universal style):
scattered words orbit → one word attracts the others → orbit becomes a timer →
timer completes and becomes the wordmark. Each movement changes the meaning;
four unrelated title cards would lose the mechanism.

## Art direction before adding movement

Resolve one strong representative frame in the composition before expanding
all scenes. Choose the actual hierarchy, crop, type, palette, texture and focal
object. A weak still will not be rescued by particles, camera shake or effects.
When planning-only, describe this frame; do not create an artifact early.

- Use a specific visual premise tied to the subject. "Premium", "cinematic"
  and "modern" alone are not art directions. Define what fills the frame,
  where attention rests, the material language and the contrast structure.
- Typography is a graphic object. Compose with scale, alignment, line breaks,
  negative space and font character. Choose fonts that cover the actual
  language; use tested fallbacks and wait for font readiness before capture.
- Prefer a small palette with intentional contrast. No default neon gradient,
  glass cards, glowing orb or beige background independent of the brief.
- Choose one material/world logic: editorial ink, precise instrument, folded
  paper, tactile collage, vector geometry, painterly field, or another justified
  system. Carry its lighting, edges and textures through the film.
- A scene may be asymmetric, full-bleed or sparse. Avoid repeatedly centering
  a headline above three cards. Keep subtitles and platform chrome out of the
  focal area; use destination-specific safe margins, not one universal ratio.
- Supplied product screens and logos retain their proportions and content.
  Crop deliberately rather than stretching. Keep data axes, units and values
  correct through their entire animation.

## Choreograph attention

Choose the lead action and let supporting motion answer it. Offset independent
objects when that clarifies reading; move them together when collective motion
is the idea. Do not mechanically stagger every word or enforce a fixed moving
fraction of the screen.

Use three possible layers, not three mandatory effects:
1. Primary action carries the idea.
2. Secondary action conveys weight or causality: a trailing label, a shadow
   settling, an elastic edge, a reaction in a connected object.
3. Ambient motion provides life only when the scene needs it. Quiet scenes
   and reading holds may be genuinely still.

Timing and spacing have different jobs: timing places story beats; spacing
controls acceleration and weight between them. Suggested starting ranges:

| Job | Starting range | Shape |
| --- | --- | --- |
| Small accent / punctuation | 120–220ms | decisive snap, then settle |
| Main element arrival | 350–650ms | quick travel, controlled landing |
| Meaningful shape transformation | 600–1200ms | readable setup and resolution |
| Large reveal / camera move | 900–1800ms | sustained trajectory, clear destination |

These are film heuristics, not UI response-time limits. Fit distance, mass,
emotion and soundtrack. Use ease-out for an arrival, ease-in for a motivated
exit, and smooth acceleration/deceleration for a camera. Constant-speed travel
is appropriate for conveyors, clocks, scans and intentional mechanical motion.
Playful material can overshoot; precise instruments should not bounce by default.

- Give fast actions preparation and recovery. Anticipation may be tiny, but
  there should be a legible cause rather than an unexplained teleport.
- Change position on arcs when physical motion calls for it. Use straight
  paths for precision, direction or mechanical intent.
- Match-cut across shared shapes, track a moving object into the next scene,
  reveal through a meaningful mask, or use a clean cut. Choose transitions
  because of the relationship between beats, not a desire for variety.
- Preserve velocity and direction at hand-offs. Avoid accidental jumps in
  scale, lighting or object identity. Morph only where topology supports it;
  a designed match-cut is better than an unreadable mesh distortion.
- Alternate action and rest. Reserve the strongest transformation for the
  central idea; endless maximum intensity makes everything feel equal.
- Close intentionally: resolve the motif and hold the final message. Loops
  need matching start/end state AND velocity, without a duplicated pause.

## Choose a visual grammar

**Product / brand film:** build around a real benefit and a concrete action.
Use actual screens where available, isolate what changes, and carry the brand
motif into the closing frame. A slow camera move over a static page is supporting
footage, not the entire demonstration.

**Kinetic typography:** let words act out meaning through weight, tracking,
direction and transformation. Keep a stable reading window; do not rotate,
blur or scatter every line. Animate a phrase as a unit when word-by-word entry
would obstruct comprehension. Reveal timing is not reading time.

**Explainer / data:** choose spatial metaphors that preserve the causal model.
Show the object before transforming it; maintain labels while relationships
change. Reveal axes before values when the scale matters. If narrated, align
beats to actual supplied or generated audio timing, not guessed timestamps.
Do not add unrelated decoration to cover a weak explanation.

**Art / procedural scene:** distinguish a style's structure from surface noise.
Define marks, material, palette, composition and one characteristic movement.
Examples: a woodcut uses cut-line direction and layered ink; a painted night
uses coherent curved strokes and moving light; paper cutouts use plane depth,
edge shadows and hinged motion. Seed texture once and move it coherently;
regenerating every mark each frame causes flicker. Animate elements inside the
world, not only the camera between static paintings. Human identity and complex
anatomy should use suitable supplied/generated assets when tools allow; keep
silhouette, palette and lighting consistent. Never pretend those assets exist.

**3D / professional-tool task:** retain the user's existing AE, Blender or
Remotion project if specified and available. Read its state, edit the smallest
relevant scene, and retain editable layers/keyframes. A tool-specific pipeline
is justified by the desired result, not by the name of this skill. Do not make
installation of AE, Blender, a paid provider or a new framework the default.

## Author reliable editable motion

Write the film as a HyperFrames composition: follow the `hyperframes` skill's contract (timed clips, one paused
timeline per composition registered in `window.__timelines`, local assets, one scene per sub-composition) and its work
loop. HTML/SVG suit typography, crisp diagrams and UI; Canvas suits dense marks, fields and procedural worlds. Combine
them when useful. Preserve an existing supported renderer instead of rebuilding it just to fit this default.

Keep duration, frame size, palette, type scale, easing and scene timings in one
small configuration. Group each scene's elements and motion together. Separate
content/data from drawing. Reuse geometry and cached textures; cap offscreen
work and particle counts. Keep a scene stable at any requested timestamp.

For SVG pop/scale entrances, establish a shared origin BEFORE the from state.
Animate a common group for related shapes (a disk and its shading), or set the
same `svgOrigin` in both states. Do not set it only in the destination: GSAP
smooth-origin compensation can offset shapes with different bounding boxes.

```js
function popShape(tl, node, cx, cy, at, duration = 0.45) {
  const svgOrigin = cx + ' ' + cy;
  tl.fromTo(node, { scale: 0, svgOrigin },
    { scale: 1, svgOrigin, duration, ease: 'back.out(2)' }, at);
}
```

Deterministic motion must survive forward/backward seeking: no Date.now-based
scene state, unseeded randomness, simulation that only works after playing from
zero, or independent CSS animation competing with the master timeline. Define
positions and reveals as functions of time, or as seekable timeline tracks.
Never make visible content depend on timeline callbacks (onUpdate, onComplete);
the renderer seeks the timeline frame by frame.
Audio-reactive motion needs a precomputed envelope or known beat map when exact
replay matters (`npx hyperframes beats`). Never imply that an arbitrary pulse is analysis of the music.

## Plan and produce sound for video

For a video brief, decide voice, music and effects separately in the
plan and beat map. If the film benefits from music or sound
accents and the user has not requested silence, add suitable sound proactively.
“No voiceover” disables speech only; it does not mean no music or effects.
An explicit silent/muted/no-sound request wins. Choose silence when justified
by the destination (for example a silent ambient loop), and state that choice.
This policy belongs to video; do not add sound to ordinary prototypes,
documents, slides or interactive motion unless their brief calls for it.

Record the audio decision in the plan. For an audible film, author real local audio assets inside the composition:
use supplied/licensed media, a speech or audio tool you actually have (`npx hyperframes tts` for narration), or an
original synthesized instrumental/effect WAV. Do not invent an asset URL, install an unrelated audio environment, or
substitute a pulsing visual for sound. If required audio production fails, report the blocker instead of delivering
silence as complete. Declare tracks as the hyperframes contract says (`<audio>` with an `id`, timed in seconds; see
its `references/sound.md`). Keep music below speech and align accents to the actual beat map.

When checking the render, verify that the MP4 contains an audible audio track (`ffprobe`) and that key sounds occur
at the authored times. A file extension or an audio tag alone does not prove sound. Silent films remain valid; never
require audio for other task types.

## Replicate a reference video

When the user attaches a video or gives a video link and asks to replicate it,
make the same film, or make one "like this" ("复刻", "同款", "照着这个做": replicate / same style / do it like this), the
reference is the brief. Never rebuild a film you have not measured.

**A reference video makes this a video brief.** The reference is itself a film, so the delivery is a film: an MP4
plus its editable HyperFrames source, never a standalone interactive page with a seek bar. The only exceptions are
when the user asks for a webpage, a prototype or an interactive demo instead, or asks only to look at the reference.

1. Measure it, never by eye: `npx hyperframes measure cuts` for shot cuts, `measure frames --every` and `extract` for
   frames (check `--help` for each command's options), and `ffprobe` for duration, size, fps and audio. If a link
   can't be fetched, tell the user why and ask them to attach the file. Do not continue from page text or a
   thumbnail.
2. Read `references/replicate.md` and follow it: it governs timing, fidelity, editable structure, pictures, type,
   sound and the comparison against the reference.
3. Build the composition with the hyperframes loop, then render it. The replication is not delivered until the MP4
   exists.
4. Compare it with the reference at the measured cut times (`npx hyperframes snapshot --against <the video>`, or
   `compare`). Read the pairs before you claim the film matches.
5. Everything else in this skill still applies: sound policy, production and the bounded check, where that
   comparison is the review.

Link both the rendered MP4 and the composition source in the final reply. If the user then asks for a change, edit
that composition and re-render the same MP4.

### Edit one element of an existing film

When the user asks to change one thing in a film that already exists ("change
this headline to …", "make the logo blue", "swap the product image for the one
I attached"), find it by its `id`, its configuration key or its visible
text, and change only that element and what is bound to it (a longer line may
need its beat's hold or its exit cue moved; neighbours keep their timing; use `npx hyperframes timeline` for timing
edits). Leave every other element, beat and the sound as they are. If the description
matches several elements, change the most prominent one and say which. Use an
attached image by copying it into the composition's `assets/`. Re-render the
same linked MP4 afterwards.

## Production and the bounded check

Produce the film with the hyperframes work loop (`init`, write, `lint`, `check --json`, `snapshot`, `preview`,
`render`). Rendering is local and needs no video-generation API key. Keep the source folder and assets, and link BOTH
the MP4 and the source in the final reply. On later edits re-render the same linked MP4 so it matches the source.
Plan-only requests end with the plan.

If rendering fails, keep the editable source and report the blocker truthfully. Never fabricate a download or label
HTML-only output as a finished video.

- During planning, keep factual invariants and exact required copy in the plan and beat map. An explainer must
  preserve the causal mechanism and exceptions when shortening subtitles; decorative metaphors are not facts.
- After the first render, review the actual source and exported video once: check the clock/dimensions, compare
  captions against those invariants, and inspect at most three representative frames (opening, key explanation,
  ending). Check related SVG shapes stay aligned. Actually view the images; source reading alone is not visual
  evidence. Do not claim a check your tools did not allow.
- If that review or the renderer identifies a concrete defect, make at most one targeted repair and re-render;
  recheck only the affected facts/frames. If still incorrect or unverifiable, report the limitation instead of
  certifying it.
- Do not score aesthetics or repeat an open-ended polish loop.

## Quality while composing

For each beat, account for focal point, motion cause, reading time and exit.
At a transition, account for both outgoing and incoming states and their overlap.
At the end, account for resolution, holding time and replay behavior.

Use these concrete defect-to-decision pairs while building:

| Defect | Better decision |
| --- | --- |
| Feels like a slideshow | Carry one object through a meaningful transformation |
| Everything competes | Choose the lead action; reduce or delay support |
| No sense of weight | Adjust travel time, acceleration, anticipation and settle |
| Text is unreadable | Shorten copy only if allowed; increase hold and contrast |
| Looks generic | Strengthen type, composition and the subject-specific motif |
| Painterly texture flickers | Seed and cache marks; move a coherent field |
| Sequence feels monotonous | Vary shot scale and action/hold rhythm with purpose |
| Looks busy but says little | Remove decorative motion and show the causal action |

Do not invent a numeric score to certify aesthetics. Report the usable film,
its duration/aspect, and any missing asset, audio or export capability succinctly.

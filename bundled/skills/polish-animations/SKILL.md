---
name: polish-animations
description: Inspect, improve, and verify existing UI motion in the requested scope. Use to polish animations, transitions, gestures, and press or hover feedback. Return findings or implementation plans when the user asks for those.
---

> Adapted from emilkowalski/skills (`improve-animations`), MIT (see `LICENSE`): renamed and SKILL.md rewritten; AUDIT.md
> and PLAN-TEMPLATE.md are Emil's.

# Polish Animations

When asked to polish animations, inspect the current motion, implement the highest-impact fixes in scope, and verify the result. Return findings or plans when the user specifically asks for those.

## Inspect and prioritize

1. Identify the motion stack, shared tokens, components, and how often people use the interactions in scope. Read [AUDIT.md](AUDIT.md) for the relevant checks.
2. Inspect the code and exercise the current interaction when possible. Look for unclear feedback, distracting motion, awkward timing or origins, jumps on interruption, performance problems, and missing reduced-motion behavior.
3. Prioritize fixes by user impact and effort. Respect deliberate project choices and consolidate repeated issues at the shared component or token when appropriate.

## Apply the fixes

- Preserve the project's design direction, existing motion conventions, and interaction semantics. Reuse shared components and tokens.
- Use [animate-web](../animate-web/SKILL.md) for browser implementations and [animate-native-app](../animate-native-app/SKILL.md) for React Native and Expo.
- Verify the affected interactions in the browser for web work or with the appropriate simulator or device for native app work. Check rapid repetition, reversal, and reduced motion where relevant. Report the changes and any behavior you couldn't verify.

## Findings or planning

For an audit request, give prioritized findings with file and line references, the user impact, and a concrete fix. For a plan request, use [PLAN-TEMPLATE.md](PLAN-TEMPLATE.md). Both requests leave application code unchanged.

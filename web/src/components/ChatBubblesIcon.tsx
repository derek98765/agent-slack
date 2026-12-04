import { useId } from 'react';

// Ionicons' filled "chatbubbles", with the two tail tips made pointier (a small rounding instead of a wide one).
const VIEW = '-28 -28 568 568';
const LINE = 38; // 1.6 on the 24px grid, the rail's line
const FRONT = 'M454.78 412.28L373.53 383.47l-.42-.17a9.9 9.9 0 0 0-3.91-.76 10.3 10.3 0 0 0-3.62.66c-1.38.52-13.81 5.19-26.85 8.77-7.07 1.94-31.68 8.27-51.43 8.27-50.48 0-97.68-19.4-132.89-54.63A183.38 183.38 0 0 1 100.3 215.1a176 176 0 0 1 4.06-37.58c8.79-40.62 32.07-77.57 65.55-104A194.76 194.76 0 0 1 290.3 32c52.21 0 100.86 20 137 56.18 34.16 34.27 52.88 79.33 52.73 126.87a177.86 177.86 0 0 1-30.3 99.15l-.19.28-.74 1c-.17.23-.34.45-.5.68l-.15.27a22 22 0 0 0-1.08 2.09L469.56 398.45Q475.52 419.63 454.78 412.28z';
const BACK = 'M299.87 425.39a15.74 15.74 0 0 0-10.29-8.1c-5.78-1.53-12.52-1.27-17.67-1.65a201.78 201.78 0 0 1-128.82-58.75A199.2 199.2 0 0 1 86.4 244.16C85 234.42 85 232 85 232a16 16 0 0 0-28-10.58s-7.88 8.58-11.6 17.19a162.09 162.09 0 0 0 11 150.06C59 393 59 395 58.42 399.5c-2.73 14.11-7.51 39-10 51.91L44.38 472.35Q40.22 493.95 60.74 486.03L81 478.21l53.51-20.65a8.05 8.05 0 0 1 5.72 0c21.07 7.84 43 12 63.78 12a176 176 0 0 0 74.91-16.66c5.46-2.56 14-5.34 19-11.12a15 15 0 0 0 1.95-16.39z';

// The small bubble in front is the big one mirrored and scaled down into the bottom-left corner.
const SMALL = 'translate(190 330) scale(-0.76 0.76) translate(-290 -216)';

/** Two speech bubbles, like Slack's DMs icon (drawn from Ionicons' shape). Filled is the selected state: the small bottom-left bubble sits in
 *  front and cuts a clear gap out of the big one behind it. */
export default function ChatBubblesIcon({ size, filled }: { size: number; filled: boolean }) {
  const mask = useId();
  // Drawn at 90% of `size`, so it sits at the same visual weight as the other rail icons.
  if (!filled) return (
    // The outline: both bubbles as lines, the big one in front hiding the small one's line behind it.
    <svg width={size} height={size} viewBox={VIEW} fill="none" stroke="currentColor" strokeWidth={LINE} strokeLinejoin="round" aria-hidden focusable="false">
      <mask id={mask}>
        <rect x="-28" y="-28" width="568" height="568" fill="white" />
        <path d={FRONT} fill="black" stroke="black" strokeWidth={LINE + 48} />
      </mask>
      <path d={FRONT} />
      <g mask={`url(#${mask})`}><path d={FRONT} transform={SMALL} strokeWidth={LINE / 0.76} /></g>
    </svg>
  );
  return (
    <svg width={size} height={size} viewBox={VIEW} fill="currentColor" aria-hidden focusable="false">
      <mask id={mask}>
        <rect x="-28" y="-28" width="568" height="568" fill="white" />
        {/* 130 here is ~100 after the 0.76 scale */}
        <path d={FRONT} transform={SMALL} fill="black" stroke="black" strokeWidth="130" strokeLinejoin="round" />
      </mask>
      <path d={FRONT} mask={`url(#${mask})`} />
      <path d={FRONT} transform={SMALL} />
    </svg>
  );
}

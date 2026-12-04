import { motion } from 'motion/react';
import { spring } from '../motion.ts';

/** The picked tab's mark, sliding from the old tab to the new one. Put it inside the picked tab only; tabs sharing an
 *  `id` (one tab row) share the mark. `line` is an underline (.tab, .act-tab), `pill` a filled background
 *  (.task-tab). For tabs in a row: a side list fades its box instead (.new-agent-tab, the rail). The tab itself needs `position:relative` and `isolation:isolate` (theme.css does this). */
export default function TabMark({ id, kind = 'line' }: { id: string; kind?: 'line' | 'pill' }) {
  return <motion.span aria-hidden layoutId={`tab-mark-${id}`} className={`tab-mark ${kind}`} transition={spring} />;
}

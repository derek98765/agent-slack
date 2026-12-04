/** Hooks the open composer registers so a message's actions and the agent menu can put text in it. Null while no composer is on screen. */
export const composer: { quote: ((text: string) => void) | null; mention: ((agentName: string) => void) | null; focus: (() => void) | null } = { quote: null, mention: null, focus: null };

/** "> " before every line, and a blank line after, ready for the reply. */
export function quoteText(text: string): string {
  return `${text.trim().split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}\n`;
}

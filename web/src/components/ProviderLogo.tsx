import type { AgentEngine } from 'shared';
import anthropic from '../images/logo/anthropic.webp';
import gemini from '../images/logo/antigravity.png';
import grok from '../images/logo/grok.webp';
import minds from '../images/logo/minds.webp';
import muse from '../images/logo/muse.png';
import openai from '../images/logo/openai.webp';

const LOGOS: Record<AgentEngine, string> = { claude: anthropic, codex: openai, gemini, grok, muse, minds };

/** The model provider's mark for an engine. */
export default function ProviderLogo({ engine, size, className = '' }: { engine: string; size: number; className?: string }) {
  return <img src={LOGOS[engine as AgentEngine] ?? anthropic} width={size} height={size} alt="" aria-hidden className={`provider-logo ${className}`} />;
}

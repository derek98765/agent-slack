import type { AgentEngine } from 'shared';
import anthropic from '../images/logo/anthropic.png';
import gemini from '../images/logo/gemini.png';
import grok from '../images/logo/grok.png';
import minds from '../images/logo/minds.png';
import openai from '../images/logo/openai.png';

const LOGOS: Record<AgentEngine, string> = { claude: anthropic, codex: openai, gemini, grok, minds };

/** The model provider's logo for an engine: Anthropic, OpenAI, Google, xAI or Minds. */
export default function ProviderLogo({ engine, size, className = '' }: { engine: string; size: number; className?: string }) {
  return <img src={LOGOS[engine as AgentEngine] ?? anthropic} width={size} height={size} alt="" aria-hidden className={`provider-logo ${className}`} />;
}

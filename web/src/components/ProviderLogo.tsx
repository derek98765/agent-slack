import type { AgentEngine } from 'shared';
import anthropic from '../images/logo/anthropic.webp';
import gemini from '../images/logo/gemini.webp';
import grok from '../images/logo/grok.webp';
import minds from '../images/logo/minds.webp';
import openai from '../images/logo/openai.webp';

const LOGOS: Record<AgentEngine, string> = { claude: anthropic, codex: openai, gemini, grok, minds };

/** The model provider's logo for an engine: Anthropic, OpenAI, Google, xAI or Minds. */
export default function ProviderLogo({ engine, size, className = '' }: { engine: string; size: number; className?: string }) {
  return <img src={LOGOS[engine as AgentEngine] ?? anthropic} width={size} height={size} alt="" aria-hidden className={`provider-logo ${className}`} />;
}

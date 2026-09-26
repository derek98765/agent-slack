import anthropic from '../images/logo/anthropic.png';
import minds from '../images/logo/minds.png';
import openai from '../images/logo/openai.png';

const LOGOS: Record<string, string> = { claude: anthropic, codex: openai, minds };

/** The model provider's logo for an engine: Anthropic (claude), OpenAI (codex) or Minds. */
export default function ProviderLogo({ engine, size, className = '' }: { engine: string; size: number; className?: string }) {
  return <img src={LOGOS[engine] ?? anthropic} width={size} height={size} alt="" aria-hidden className={`provider-logo ${className}`} />;
}

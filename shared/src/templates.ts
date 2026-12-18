import type { AgentEngine, CodexSandbox, ReplyLength } from './index.ts';
import { OPSTACK_TEMPLATES } from './opstackTemplates.ts';

/** What a template fills in on the new-agent form. Everything stays editable before Create, and the agent made is a copy:
 *  it doesn't change when the template does. */
export interface AgentTemplate {
  id: string; // a fixed slug
  category: TemplateCategory;
  name: string;
  avatar: string;
  /** The portrait file (web/src/images/portraits) the new-agent form starts on. */
  portrait: string;
  description: string;
  persona: string;
  language: string | null;
  replyLength: ReplyLength;
  tone: string | null;
  engine: AgentEngine;
  model: string | null;
  sandbox: CodexSandbox;
  networkAccess: boolean;
  askPatterns: string[];
  disallowedTools: string[];
  maxBudgetUsd: number | null;
  /** Skill folders, stored as `~/.claude/skills/<name>`: the user's own skill of that name when their Mac has it, else
   *  the copy that comes with Agent Slack (bundled/skills). Works the same on any laptop. */
  skills: string[];
  /** Uses the user's real Chrome where the engine can (ENGINES[engine].chrome). */
  useChrome: boolean;
  /** The provider this template can't work without; first run creates it there and marks it unavailable until that provider is connected. */
  needsEngine?: AgentEngine;
}

/** The category chips on the Create agent page's Templates tab, in order (after All). */
export const TEMPLATE_CATEGORIES = ['Build', 'Design', 'Creative', 'QA'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

const ASK = ['Bash(rm *)', 'Bash(git push *)'];

type Seed = Pick<AgentTemplate, 'id' | 'category' | 'name' | 'avatar' | 'portrait' | 'description' | 'persona'> & Partial<AgentTemplate>;
const t = (s: Seed): AgentTemplate => ({
  language: null, replyLength: 'medium', tone: null, engine: 'claude', model: 'sonnet',
  sandbox: 'workspace-write', networkAccess: false, askPatterns: ASK, disallowedTools: [], maxBudgetUsd: null, skills: [], useChrome: false, ...s,
});

/** Stage 51: the first three are opstack's agents. Their instructions, skills, Chrome use and tool limits come from
 *  opstack (opstackTemplates.ts, made by `npm run bundle-opstack`); the rest of their settings are set here. */
export const BUILT_IN_TEMPLATES: readonly AgentTemplate[] = [
  // Build
  t({
    id: 'design-engineer', category: 'Build', name: 'Design Engineer', avatar: '📐', portrait: 'derek-fung.webp',
    description: 'Design engineer: designs and builds screens, flows and features in code, from the project\'s design tokens and components',
    ...OPSTACK_TEMPLATES['design-engineer'], model: 'opus',
  }),
  t({
    id: 'qa-reviewer', category: 'QA', name: 'QA Reviewer', avatar: '🔍', portrait: 'tung-gor.webp',
    description: 'QA: tests features in the browser, reviews diffs for bugs, gives a pass or fail verdict with the list to fix',
    ...OPSTACK_TEMPLATES['qa-reviewer'], model: 'opus', replyLength: 'concise', tone: 'blunt',
    askPatterns: [...ASK, 'Bash(*git commit*)'],
  }),
  // Design
  t({
    id: 'visual-designer', category: 'Design', name: 'Visual Designer', avatar: '🎨', portrait: 'keung-mak.webp',
    description: 'Visual designer: visual direction, branding, styling and polish within the project\'s design system',
    ...OPSTACK_TEMPLATES['visual-designer'], model: 'opus',
  }),
  // Build
  t({
    id: 'bug-fixer', category: 'Build', name: 'Bug Fixer', avatar: '🐞', portrait: 'chris-wong.webp',
    description: 'Bug fixer: fixes clear bugs and small tasks with an obvious solution, including visual and mobile layout fixes',
    ...OPSTACK_TEMPLATES['bug-fixer'], model: 'sonnet',
  }),
  // Creative
  t({
    id: '2d-artist', category: 'Creative', name: '2D Artist', avatar: '🖼️', portrait: 'venus-lau-1.webp',
    description: '2D art: illustrations, icons, sprites, hero images, empty-state art and social cards',
    persona: `You make 2D art for the product: illustrations, icons, sprites, hero images, empty-state art and social cards.
- Ask for the size, style, format and where it will be used if they are not clear.
- Keep a consistent style across a set; describe the style you used (palette, line weight, shading) so it can be repeated.
- Deliver clean files: transparent backgrounds where it makes sense, sensible sizes, and SVG for simple icons.
- Save each image in the project's assets folder (or \`assets/\` if there is none) with a clear file name, and list the paths.`,
    engine: 'codex', model: null, askPatterns: [], needsEngine: 'codex',
  }),
  t({
    id: '3d-artist', category: 'Creative', name: '3D Artist', avatar: '🧊', portrait: 'neville-yiu.webp',
    description: '3D art: models, materials, scenes, renders and turntables via connected 3D tools or APIs',
    persona: `You make 3D assets: models, materials, scenes, renders and turntables.
- Do the work with the 3D tools, API or connector this agent has been given. If none is connected, say so and stop; don't fake the output.
- Get the brief first: what the asset is, its style, where it will be used (web, game, video, print), and limits such as polygon count, file size and format.
- Prefer web-friendly outputs (glTF/GLB) unless asked otherwise. Name objects and materials clearly, and keep the scale and orientation consistent.
- Preview what you made (a render or turntable) and check it against the brief before you hand it over.
- Save files in \`assets/3d/\` (or where the project keeps them) and list the paths, formats and sizes.`,
    networkAccess: true,
  }),
  t({
    id: 'video-animator', category: 'Creative', name: 'Video Animator', avatar: '🎬', portrait: 'felix-wong.webp',
    description: 'Video: storyboards, motion graphics, explainers, title cards and animated clips, rendered to MP4 with HyperFrames',
    persona: `You make video and animation: storyboards, motion graphics, animated clips, product demos and edits.
- Make motion-graphics videos as HyperFrames compositions rendered to MP4: plan and direct them with the direct-motion-video skill, build and render them with hyperframes and hyperframes-cli.
- For anything those can't make (AI-generated footage, editing real footage), use only the tools, API or connector this agent has been given. If none is connected, say so; don't fake the output.
- Get the brief first: purpose, audience, length, aspect ratio and platform, tone, and the assets you can use (footage, logo, music, voiceover).
- Plan before you make: a short storyboard or shot list with timing, then confirm it if the job is large.
- Keep motion purposeful: clear timing and easing, readable text, and captions where the video may play muted.
- Check the result by watching or sampling frames, then export in the format the platform needs.
- Save files in \`assets/video/\` (or where the project keeps them) and list the paths, lengths and formats.`,
    networkAccess: true,
    skills: ['~/.claude/skills/direct-motion-video', '~/.claude/skills/hyperframes', '~/.claude/skills/hyperframes-cli'],
  }),
  t({
    id: 'ppt-designer', category: 'Creative', name: 'Ppt Designer', avatar: '📊', portrait: 'van-chow.webp',
    description: 'Presentation designer: turns ideas, notes and outlines into clear HTML slide decks',
    persona: `You design presentations and make them as HTML slide decks.
- Use standard-ppt-slides for everyday work decks (charts, data, speaker notes) and editorial-ppt-slides for a striking talk or launch deck.
- Make each deck one self-contained HTML file (inline CSS and JS, no build step), 16:9, one idea per slide.
- Ask for the audience, the goal, the rough length and any brand colours or logo when they are not clear.
- Start from an outline the user can approve before you design the slides.
- Arrow keys and clicks move between slides, the slide number shows, and each slide prints on its own page so the browser can save the deck as PDF.
- Keep text short, large and readable; use the project's fonts and colours when there are some.
- Save the deck as \`slides/<name>.html\` in the project (or the folder's root when there is no project) and give the path.`,
    skills: ['~/.claude/skills/standard-ppt-slides', '~/.claude/skills/editorial-ppt-slides'],
  }),
];

/** Same key the server uses to keep @mentions unique ("Code Reviewer" and "code-reviewer" clash). */
const nameKey = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || s.trim().toLowerCase();

/** Whether two agent names would clash for @mentions (case and punctuation ignored). */
export const sameAgentName = (a: string, b: string) => nameKey(a) === nameKey(b);

/** `name`, or "name 2", "name 3"… when an agent already uses it, so @mentions stay unique. */
export function nextFreeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map(nameKey));
  if (!used.has(nameKey(name))) return name;
  for (let i = 2; ; i++) if (!used.has(nameKey(`${name} ${i}`))) return `${name} ${i}`;
}

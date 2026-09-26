import { tmpdir } from 'node:os';
import { query as sdkQuery, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Agent } from 'shared';
import { parseMentions } from './orchestrator.ts';
import type { QueryFn } from './runner.ts';

/** The model the hidden router uses in channels without an orchestrator. `ROUTER_MODEL` overrides it. */
export const ROUTER_MODEL = process.env.ROUTER_MODEL || 'sonnet';

export interface RouteInput {
  title: string;
  userName: string;
  members: Agent[];
  /** Recent messages before the user's, oldest first, as "[Name]: text" lines. */
  recent: string[];
  message: string;
  signal?: AbortSignal;
}

export interface RouteResult {
  /** The members the message is for, in the router's order. Empty = nobody. */
  agents: Agent[];
  costUsd: number | null;
  error: string | null;
}

export type RouteFn = (input: RouteInput) => Promise<RouteResult>;

const SYSTEM = [
  'You route messages in a team chat app. A person posted a message in a channel without mentioning anyone.',
  'Pick the agents the message is for, from the list you are given, based on what each one does.',
  'Pick only agents who should act on it or answer it; pick nobody if it needs no agent.',
  'If it is addressed to everyone (a greeting, a question for the whole team), pick everyone it concerns.',
  'Reply with one "@Name" per line and nothing else, or just NONE.',
].join(' ');

/** Clips long messages so a pasted file doesn't make routing expensive. */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

export function buildRouterPrompt(a: Omit<RouteInput, 'signal'>): string {
  return [
    `Channel: #${a.title}`,
    `Agents:`,
    ...a.members.map((m) => `- @${m.name}: ${m.description.trim().split('\n')[0] || 'no description'}`),
    ``,
    ...(a.recent.length ? [`Recent messages:`, ...a.recent.map((l) => clip(l, 500)), ``] : []),
    `New message from ${a.userName}:`,
    clip(a.message, 4000),
  ].join('\n');
}

/** The members the reply names. NONE, or no known name, is nobody. */
export function parseRouterReply(text: string, members: Agent[]): Agent[] {
  return /^\s*NONE\b/i.test(text) ? [] : parseMentions(text, members);
}

/** One stateless call: no session, tools, settings, CLAUDE.md, skills or MCP servers, so it costs a small prompt. */
export function routerOptions(signal?: AbortSignal): Options {
  const abortController = new AbortController();
  signal?.addEventListener('abort', () => abortController.abort(), { once: true });
  return {
    cwd: tmpdir(),
    model: ROUTER_MODEL,
    systemPrompt: SYSTEM,
    tools: [],
    settingSources: [],
    skills: [],
    mcpServers: {},
    strictMcpConfig: true,
    maxTurns: 1,
    persistSession: false,
    abortController,
  };
}

export async function routeMessage(input: RouteInput, deps: { query: QueryFn } = { query: sdkQuery }): Promise<RouteResult> {
  let text = '';
  let costUsd: number | null = null;
  let error: string | null = null;
  try {
    for await (const msg of deps.query({ prompt: buildRouterPrompt(input), options: routerOptions(input.signal) }) as AsyncIterable<SDKMessage>) {
      if (msg.type !== 'result') continue;
      costUsd = msg.total_cost_usd;
      if (msg.subtype === 'success') text = msg.result;
      else error = msg.subtype;
    }
  } catch (err) {
    if (!error && !text) error = err instanceof Error ? err.message : String(err);
  }
  return { agents: error ? [] : parseRouterReply(text, input.members), costUsd, error };
}

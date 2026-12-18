/** The team demo's pretend server (/team-demo.html): the Manager and the three starter agents in a work channel of a
 *  demo project, kept in memory. Sending a message there plays a scripted round (teamScript.ts) through the same
 *  events the real server sends: live turns, the team map, routing, file changes, the task card and Code changes.
 *  Nothing reaches the API or a model. Anything it doesn't know answers 501. */
import {
  BUILT_IN_TEMPLATES, DEFAULT_MANAGER_NAME, PM_ID, PORTRAIT_AVATAR, STARTER_AGENTS,
  type Agent, type BranchChanges, type ConversationWithMembers, type Message, type MessageBlock, type MessageKind,
  type ServerEvent, type Task, type TeamRound, type TeamRoundJob, type WorkspaceInfo,
} from 'shared';
import * as S from './teamScript.ts';

type Body = Record<string, any>;
/** The commits' hashes, the same ones the agents' `git commit` output prints. */
const HASHES: Record<string, string> = {
  'Add the newsletter signup to the landing page': '4e1c9a2d81',
  'Test the newsletter signup states': '9b07d15e3c',
  'Lock Sign up while sending and announce errors': 'c3f8e61a07',
};
export type Reply = { status: number; data: unknown; raw?: string };
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

/** One thing an agent does in its turn, before its reply. */
type Step =
  | { plan: string }
  | { done: string }
  | { think: string }
  | { tool: string; input: Record<string, unknown>; result: string; ms?: number; error?: boolean };

interface TurnScript {
  task?: string;
  steps: Step[];
  reply: string;
  kind?: MessageKind;
  files?: S.FileChange[];
  commit?: string;
  costUsd: number;
}

export function createTeamBackend(emit: (e: ServerEvent) => void, speed: number) {
  let serial = 0;
  const id = (prefix: string) => `demo-${prefix}-${++serial}`;
  const now = () => new Date().toISOString();
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms / speed));

  const agent = (fields: Partial<Agent> & { id: string; name: string }): Agent => ({
    slug: fields.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), avatar: PORTRAIT_AVATAR, description: '', persona: '',
    language: null, replyLength: 'medium', tone: null, engine: 'claude', model: 'sonnet', sandbox: 'workspace-write',
    networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: now(), updatedAt: now(), ...fields,
  });
  const oscar = agent({
    id: PM_ID, name: DEFAULT_MANAGER_NAME, role: 'Manager', admin: true, portrait: 'oscar-yip.webp',
    description: 'Coordinates your agents and keeps you up to date on their work.',
  });
  // The scripted round's three starters, by name (the first-run pool has more). Onboarding gives the starters their
  // portraits, not the templates' emoji.
  const starter = (id: string, name: string) => {
    const { agent: a } = STARTER_AGENTS.find(({ agent: candidate }) => candidate.name === name)!;
    return agent({ ...a, id, avatar: PORTRAIT_AVATAR });
  };
  const design = starter('design', 'Design Engineer'), visual = starter('visual', 'Visual Designer'), qa = starter('qa', 'QA Reviewer');
  // The Design Engineer maps the flow and then builds it (stage 51's team has no separate developer).
  const ux = design, dev = design;
  const agents: Agent[] = [oscar, design, visual, qa];

  const ws: WorkspaceInfo = {
    id: 'demo-project', name: S.PROJECT.name, path: S.PROJECT.path, color: 'var(--accent)', logo: '', position: 1,
    createdAt: now(), isGit: true, branch: 'main', missing: false,
  };
  const conv = (fields: Partial<ConversationWithMembers> & { id: string; kind: 'direct' | 'group'; title: string }): ConversationWithMembers => ({
    maxAgentTurns: 12, maxCostUsd: null, mode: 'work', discussRounds: 1, orchestratorId: null, workspaceId: null,
    branch: null, starred: false, position: ++serial, archivedAt: null, createdAt: now(), members: [], taskId: null,
    lastMessageAt: null, ...fields,
  });
  const general = conv({ id: 'demo-general', kind: 'group', title: 'general', workspaceId: ws.id, isMain: true, members: agents, orchestratorId: PM_ID });
  const channel = conv({
    id: 'demo-channel', kind: 'group', title: S.CHANNEL, workspaceId: ws.id, branch: S.BRANCH, members: [oscar],
    orchestratorId: PM_ID, taskId: 'demo-task',
  });
  const conversations: ConversationWithMembers[] = [
    ...agents.map((a) => conv({ id: `dm-${a.id}`, kind: 'direct', title: a.name, members: [a] })),
    general, channel,
  ];
  const task: Task = {
    id: 'demo-task', workspaceId: ws.id, title: S.TASK_TITLE, description: S.REQUEST, status: 'in_progress', assignee: null,
    priority: 'high', branch: S.BRANCH, conversationId: channel.id, position: 1, prUrl: null, lastReport: null,
    startError: null, archivedAt: null, channel: { memberIds: [PM_ID], costUsd: 0 }, createdAt: now(), updatedAt: now(),
  };
  const tasks: Task[] = [task];
  const messages: Record<string, Message[]> = {};

  // The branch: files changed so far (latest patch per file, kept in order) and its commits.
  const changed = new Map<string, S.FileChange>();
  const commits: BranchChanges['commits'] = [];
  let merged = false;
  let fixed = false;

  const store = (message: Message) => {
    (messages[message.conversationId] ??= []).push(message);
    const c = conversations.find((x) => x.id === message.conversationId);
    if (c) c.lastMessageAt = message.createdAt;
  };
  const say = (conversationId: string, sender: Message['sender'], text: string, agentId: string | null = null) => {
    const message: Message = {
      id: id('message'), conversationId, sender, agentId, kind: 'chat', text, blocks: [{ type: 'text', text }],
      costUsd: null, createdAt: now(),
    };
    store(message);
    emit({ type: 'message.created', message });
    return message;
  };
  const taskChanged = (patch: Partial<Task>) => {
    Object.assign(task, patch, { updatedAt: now() });
    emit({ type: 'task.changed', task });
  };

  // ---- the team map: one round per request, a job per agent per wave
  let round: TeamRound = { id: 0, conversationId: channel.id, coordinatorId: PM_ID, jobs: [] };
  const publish = () => emit({ type: 'team.round', round });
  const patchJob = (jobId: string, patch: Partial<TeamRoundJob>) => {
    round = { ...round, jobs: round.jobs.map((j) => (j.id === jobId ? { ...j, ...patch } : j)) };
    publish();
  };
  let wave = 0;
  /** The waves still waiting, for the "Next: …" strip. */
  let waiting: string[][] = [];
  const schedule = (agentIds: string[], from: string | null) => {
    wave += 1;
    const previous = waiting.at(-1) ?? [];
    const jobs = agentIds.map((agentId): TeamRoundJob => ({
      id: `${wave}:${agentId}`, agentId, fromAgentId: from, waitingFor: previous.filter((x) => x !== agentId), phase: 'queued',
    }));
    round = { ...round, jobs: [...round.jobs, ...jobs] };
    publish();
    waiting = [...waiting, agentIds];
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
    return jobs.map((j) => j.id);
  };
  const waveStarts = () => {
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
  };
  const waveEnds = () => {
    waiting = waiting.slice(1);
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
  };

  /** Plays one agent turn: the live trace, block by block, then the saved reply. */
  const turn = async (who: Agent, jobId: string, t: TurnScript) => {
    const turnId = id('turn');
    const startedAt = now();
    emit({ type: 'turn.started', turnId, conversationId: channel.id, agentId: who.id, startedAt, ...(t.task && { task: t.task }) });
    patchJob(jobId, { phase: 'working', turnId, handedAt: startedAt, task: t.task });
    const trace: MessageBlock[] = [];
    const block = (b: MessageBlock) => {
      const stamped = { ...b, at: now() } as MessageBlock;
      trace.push(stamped);
      emit({ type: 'turn.block', turnId, block: stamped });
    };
    /** Fake typing: the text streams in a few letters at a time, at a pace you can read along with. */
    const type = async (text: string) => {
      for (let i = 0; i < text.length; i += 4) {
        emit({ type: 'turn.delta', turnId, text: text.slice(i, i + 4) });
        await wait(text[i + 3] === '\n' || text[i + 3] === '.' ? 90 : 30);
      }
    };
    await wait(700);
    for (const step of t.steps) {
      if ('plan' in step) { block({ type: 'update', kind: 'plan', text: step.plan }); await wait(900); }
      else if ('done' in step) { block({ type: 'update', kind: 'done', text: step.done }); await wait(500); }
      else if ('think' in step) { block({ type: 'text', text: step.think }); await wait(300); }
      else {
        const callId = id('tool');
        block({ type: 'tool_use', id: callId, name: step.tool, input: step.input });
        await wait((step.ms ?? 900) * 0.7);
        block({ type: 'tool_result', toolUseId: callId, content: step.result, isError: !!step.error });
        await wait(200);
      }
    }
    await wait(300);
    await type(t.reply);
    block({ type: 'text', text: t.reply });
    if (t.files?.length) {
      for (const f of t.files) {
        // The fix edits a file that is new on the branch: against main it is still one new file, now the fixed version.
        if (f === S.P.fix) { fixed = true; changed.set(f.path, S.newFile(f.path, S.SIGNUP_V2)); }
        else changed.set(f.path, f);
      }
      trace.push({ type: 'file_changes', files: t.files.map(({ path, patch }) => ({ path, patch })), truncated: false, omitted: false });
    }
    if (t.commit) {
      commits.unshift({ hash: HASHES[t.commit] ?? '0000000000', subject: t.commit, author: who.name, date: now() });
    }
    const message: Message = {
      id: id('message'), conversationId: channel.id, sender: 'agent', agentId: who.id, kind: t.kind ?? 'chat', text: t.reply,
      blocks: t.task ? [{ type: 'assignment', task: t.task }, ...trace] : trace, costUsd: t.costUsd, createdAt: startedAt,
    };
    store(message);
    task.channel = { memberIds: channel.members.map((m) => m.id), costUsd: +((task.channel?.costUsd ?? 0) + t.costUsd).toFixed(3) };
    emit({ type: 'turn.done', turnId, message });
    patchJob(jobId, { phase: 'done', returnedAt: now(), messageId: message.id });
  };

  const join = (who: Agent[]) => {
    channel.members = [...channel.members, ...who];
    emit({ type: 'conversation.changed', conversation: channel });
    const names = who.map((a) => `@${a.name}`);
    say(channel.id, 'system', `${names.slice(0, -1).join(', ')} and ${names.at(-1)} joined the channel, invited by ${oscar.name}.`);
  };

  const wt = (path: string) => `${S.WORKTREE}/${path}`;
  let playing = false;
  const finished: (() => void)[] = [];

  /** The whole round after the user's request. */
  const play = async () => {
    if (playing) return;
    playing = true;
    round = { id: round.id + 1, conversationId: channel.id, coordinatorId: PM_ID, jobs: [] };
    publish();
    const [pm1] = schedule([PM_ID], null);
    waveStarts();
    await turn(oscar, pm1, {
      steps: [
        { tool: 'mcp__app__list_tasks', input: {}, result: `- ${S.TASK_TITLE} (In progress, high) · #${S.CHANNEL}`, ms: 600 },
        { tool: 'Read', input: { file_path: wt('src/pages/Landing.tsx') }, result: S.LANDING_BEFORE, ms: 700 },
        { tool: 'Glob', input: { pattern: 'src/{components,styles,lib}/**' }, result: 'src/components/Hero.tsx\nsrc/components/MenuHighlights.tsx\nsrc/components/Visit.tsx\nsrc/components/Footer.tsx\nsrc/lib/api.ts\nsrc/styles/tokens.css', ms: 600 },
      ],
      reply: S.OSCAR_ROUTE, kind: 'routing', costUsd: 0.031,
    });
    waveEnds();
    join([design, visual, qa]);
    await wait(600);

    // Wave 1: both designers at the same time. Then the Design Engineer builds, then QA, then Oscar again.
    const [uxJob, visualJob] = schedule([ux.id, visual.id], PM_ID);
    const [devJob] = schedule([dev.id], PM_ID);
    const [qaJob] = schedule([qa.id], PM_ID);
    const [pm2] = schedule([PM_ID], null);
    waveStarts();
    const route = S.OSCAR_ROUTE.split('\n');
    // `nth`: the agent's first or second assignment in the route (the Design Engineer has two).
    const taskFor = (name: string, nth = 0) => route.filter((l) => l.startsWith(`@${name}:`))[nth].slice(name.length + 2).trim();
    await Promise.all([
      turn(ux, uxJob, {
        task: taskFor(ux.name),
        steps: [
          { plan: '1. Read the landing page and the API helper\n2. List every state, with copy\n3. Write it up in `docs/newsletter-flow.md`' },
          { tool: 'Read', input: { file_path: wt('src/pages/Landing.tsx') }, result: S.LANDING_BEFORE },
          { tool: 'Read', input: { file_path: wt('src/lib/api.ts') }, result: "export async function subscribe(email: string): Promise<void> {\n  const res = await fetch('/api/newsletter', { method: 'POST', body: JSON.stringify({ email }) });\n  if (!res.ok) throw new Error(`subscribe failed: ${res.status}`);\n}" },
          { done: 'Found `subscribe()` in `src/lib/api.ts`: it throws on a failed request, so the flow needs a Failed state.' },
          { tool: 'Write', input: { file_path: wt('docs/newsletter-flow.md'), content: S.FLOW_DOC }, result: `File created successfully at: ${wt('docs/newsletter-flow.md')}`, ms: 1400 },
          { done: 'Wrote 6 states with their copy, and the accessibility rules.' },
        ],
        reply: 'The flow is in `docs/newsletter-flow.md`: 6 states (empty, typing, invalid, sending, success, failed) with the exact error copy. Two rules for the build: check the email only on submit, and lock the button while sending.',
        files: [S.P.flow], costUsd: 0.046,
      }),
      (async () => {
        await wait(150);
        await turn(visual, visualJob, {
          task: taskFor(visual.name),
          steps: [
            { plan: '1. Read our tokens\n2. Pick type, color and spacing for the section\n3. Check contrast and write `docs/newsletter-style.md`' },
            { tool: 'Read', input: { file_path: wt('src/styles/tokens.css') }, result: ':root {\n  --color-espresso: rgb(43 26 18);\n  --color-crema: rgb(246 238 227);\n  --color-roast-600: rgb(92 70 54);\n  --color-roast-200: rgb(217 200 182);\n  --color-danger-600: rgb(179 38 30);\n  --color-focus: rgb(47 111 222);\n  --radius-md: 10px;\n  ...\n}' },
            { tool: 'Bash', input: { command: 'npx wcag-contrast --tokens src/styles/tokens.css espresso/crema danger-600/crema', description: 'Check text contrast on crema' }, result: '11.2:1 AAA\n5.1:1 AA', ms: 1200 },
            { done: 'Contrast passes AA for the title, body and error text.' },
            { tool: 'Write', input: { file_path: wt('docs/newsletter-style.md'), content: S.STYLE_DOC }, result: `File created successfully at: ${wt('docs/newsletter-style.md')}`, ms: 1300 },
          ],
          reply: 'The visual spec is in `docs/newsletter-style.md`. It only uses existing tokens: crema background, espresso button, 48px field and button in one row from 640px up. Contrast passes AA.',
          files: [S.P.style], costUsd: 0.038,
        });
      })(),
    ]);
    waveEnds();
    await wait(600);

    await turn(dev, devJob, {
      task: taskFor(dev.name, 1),
      steps: [
        { plan: '1. Read both docs\n2. Add `validateEmail()`\n3. Build `NewsletterSignup` and its styles\n4. Place it on the landing page\n5. Typecheck and commit' },
        { tool: 'Read', input: { file_path: wt('docs/newsletter-flow.md') }, result: S.FLOW_DOC, ms: 500 },
        { tool: 'Read', input: { file_path: wt('docs/newsletter-style.md') }, result: S.STYLE_DOC, ms: 500 },
        { think: 'Both docs agree. Starting with the validator so the component can use it.' },
        { tool: 'Write', input: { file_path: wt('src/lib/validateEmail.ts'), content: S.VALIDATE_TS }, result: 'File created successfully', ms: 800 },
        { done: 'Added `validateEmail()` with the two messages from the flow doc.' },
        { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.tsx'), content: S.SIGNUP_V1 }, result: 'File created successfully', ms: 1500 },
        { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.css'), content: S.SIGNUP_CSS }, result: 'File created successfully', ms: 1000 },
        { done: 'Built the section with its sending, success and failed states.' },
        { tool: 'Edit', input: { file_path: wt('src/pages/Landing.tsx'), old_string: '      <MenuHighlights />\n', new_string: '      <MenuHighlights />\n      <NewsletterSignup />\n' }, result: 'The file has been updated.', ms: 700 },
        { tool: 'Bash', input: { command: 'npm run typecheck', description: 'Typecheck the project' }, result: '> demo-project@0.1.0 typecheck\n> tsc --noEmit\n', ms: 1600 },
        { tool: 'Bash', input: { command: 'git add -A && git commit -m "Add the newsletter signup to the landing page"', description: 'Commit the signup' }, result: `[${S.BRANCH} 4e1c9a2] Add the newsletter signup to the landing page\n 4 files changed, 101 insertions(+)`, ms: 700 },
        { done: 'Typecheck passes; committed on the branch.' },
      ],
      reply: 'Built `NewsletterSignup` from both docs and placed it after Menu highlights. It checks the email on submit, shows "Signing up…" while sending, and swaps the form for a thank-you on success. The typecheck passes and it’s committed.',
      files: [S.P.validate, S.P.signup, S.P.css, S.P.landing], commit: 'Add the newsletter signup to the landing page', costUsd: 0.118,
    });
    waveEnds();
    await wait(600);

    await turn(qa, qaJob, {
      task: taskFor(qa.name),
      steps: [
        { plan: '1. Write a test per state\n2. Run them\n3. Review the diff against both docs' },
        { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.test.tsx'), content: S.TEST_TSX }, result: 'File created successfully', ms: 1400 },
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.TEST_FAIL, ms: 2200, error: true },
        { think: 'Two separate causes. The error has no alert role, and nothing stops a second submit while sending.' },
        { tool: 'Read', input: { file_path: wt('src/components/NewsletterSignup.tsx') }, result: S.SIGNUP_V1, ms: 600 },
        { done: 'Reviewed the diff: layout, tokens and copy match both docs.' },
        { tool: 'Bash', input: { command: 'git add src/components/NewsletterSignup.test.tsx && git commit -m "Test the newsletter signup states"', description: 'Commit the tests' }, result: `[${S.BRANCH} 9b07d15] Test the newsletter signup states\n 1 file changed, 41 insertions(+)`, ms: 600 },
      ],
      reply: '**FAIL**: 3 of 4 tests fail, from 2 problems:\n\n1. **Double submit.** Sign up isn’t disabled while sending, so a double click calls `subscribe()` twice.\n2. **Errors aren’t announced.** The error text has no `role="alert"`, so screen readers stay silent (the flow doc asks for it).\n\nEverything else matches both docs. Tests are committed in `NewsletterSignup.test.tsx`.',
      files: [S.P.test], commit: 'Test the newsletter signup states', costUsd: 0.072,
    });
    waveEnds();
    await wait(600);

    await turn(oscar, pm2, { steps: [], reply: S.OSCAR_FIX, kind: 'routing', costUsd: 0.014 });
    waveEnds();
    await wait(600);

    const [devFix] = schedule([dev.id], PM_ID);
    const [qaFix] = schedule([qa.id], PM_ID);
    const [pm3] = schedule([PM_ID], null);
    waveStarts();
    const fix = S.OSCAR_FIX.split('\n');
    const fixFor = (name: string) => fix.find((l) => l.startsWith(`@${name}:`))!.slice(name.length + 2).trim();
    await turn(dev, devFix, {
      task: fixFor(dev.name),
      steps: [
        { tool: 'Edit', input: { file_path: wt('src/components/NewsletterSignup.tsx'), old_string: '<button type="submit">', new_string: '<button type="submit" disabled={state === \'sending\'}>' }, result: 'The file has been updated.', ms: 800 },
        { tool: 'Edit', input: { file_path: wt('src/components/NewsletterSignup.tsx'), old_string: 'className="newsletter-error">', new_string: 'className="newsletter-error" role="alert">' }, result: 'The file has been updated.', ms: 700 },
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.TEST_PASS, ms: 1800 },
        { tool: 'Bash', input: { command: 'git commit -am "Lock Sign up while sending and announce errors"', description: 'Commit the fix' }, result: `[${S.BRANCH} c3f8e61] Lock Sign up while sending and announce errors\n 1 file changed, 3 insertions(+), 2 deletions(-)`, ms: 600 },
        { done: 'Fixed both problems; all 4 tests pass.' },
      ],
      reply: 'Fix round 1 done: Sign up is disabled while sending (and a second submit is ignored), and the error has `role="alert"`. All 4 tests pass; committed.',
      files: [S.P.fix], commit: 'Lock Sign up while sending and announce errors', costUsd: 0.041,
    });
    waveEnds();
    await wait(600);

    await turn(qa, qaFix, {
      task: fixFor(qa.name),
      steps: [
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.TEST_PASS, ms: 1800 },
        { tool: 'Bash', input: { command: 'git diff HEAD~1 -- src/components/NewsletterSignup.tsx', description: 'Review the fix' }, result: S.P.fix.patch, ms: 700 },
        { done: 'Both problems are fixed and nothing else changed.' },
      ],
      reply: '**PASS**: 4 of 4 tests pass. A double click sends one request, and errors are announced. Not checked: the real email service, since the tests stub `subscribe()`.',
      costUsd: 0.029,
    });
    waveEnds();
    await wait(600);

    await turn(oscar, pm3, { steps: [], reply: S.OSCAR_DONE, costUsd: 0.012 });
    waveEnds();
    taskChanged({ lastReport: S.OSCAR_SAY });
    playing = false;
    for (const fn of finished) fn();
  };

  const changes = (): BranchChanges => {
    const files = [...changed.values()];
    return {
      base: 'main', branch: S.BRANCH, repoPath: S.PROJECT.path, worktreePath: merged ? null : S.WORKTREE,
      commits: merged ? [] : commits, files: merged ? [] : files.map(({ path, added, removed }) => ({ path, added, removed })),
      patch: merged ? '' : files.map((f) => f.patch).join(''), truncated: false, uncommitted: [],
      ahead: merged ? 0 : commits.length, behind: 0, merged, canPr: true,
    };
  };

  const noUsage = { costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const noMemory = { indexChars: 0, indexLines: 0, topics: [], totalChars: 0, problems: [], limits: { indexLines: 200, indexChars: 25000, totalChars: 100000 } };
  const noEngine = { available: false, version: null, authMode: null, models: [], reason: 'Not available in the demo.' };
  const fileContent = (path: string) => {
    const rel = path.startsWith(`${S.WORKTREE}/`) ? path.slice(S.WORKTREE.length + 1) : path.startsWith(`${S.PROJECT.path}/`) ? path.slice(S.PROJECT.path.length + 1) : path;
    if (!changed.has(rel)) return null;
    if (rel === 'src/components/NewsletterSignup.tsx') return fixed ? S.SIGNUP_V2 : S.SIGNUP_V1;
    return S.CONTENTS[rel] ?? null;
  };

  const handle = (method: string, url: URL, body: Body): Reply => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub] = path.split('/');
    const is = (m: string, p: string) => method === m && path === p;

    if (is('GET', 'setup')) return ok({ page: 'app', guidedStep: null, conversationId: null, chiefEngine: 'claude' });
    if (is('GET', 'conversations')) return ok(conversations);
    if (is('GET', 'agents')) return ok(agents);
    if (is('GET', 'unread')) return ok({});
    if (is('GET', 'queues')) return ok({ [channel.id]: waiting.slice(1) });
    if (is('GET', 'agents-last-used')) return ok({});
    if (is('GET', 'activity') || is('GET', 'portraits')) return ok([]);
    if (root === 'activity' && method === 'POST') return ok({ ids: [] });
    if (is('GET', 'sync')) return ok({ state: 'off', message: null, lastSyncAt: null, otherMachine: null });
    if (is('GET', 'search')) return ok([]);
    if (is('GET', 'templates')) return ok({ templates: BUILT_IN_TEMPLATES });
    if (is('GET', 'engines')) return ok({ codex: noEngine, gemini: noEngine, grok: noEngine, muse: noEngine, minds: { available: false, version: null, minds: [], reason: noEngine.reason } });
    if (is('GET', 'overview')) return ok({ period: url.searchParams.get('period'), usd: task.channel?.costUsd ?? 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 } });
    if (root === 'settings' && key === 'project-location') return ok({ path: '/Users/you/Projects', defaultPath: '/Users/you/Projects' });
    if (root === 'settings') return ok({ tipsSeen: ['channel', 'dm', 'approval', 'tasks', 'skills', 'memory'] });
    if (is('GET', 'profile')) return ok({ displayName: 'You', avatar: 'tpl:initials' });
    if (is('GET', 'local-file')) {
      const text = fileContent(url.searchParams.get('path') ?? '');
      return text === null ? no(404, 'This file was moved or deleted.') : { status: 200, data: null, raw: text };
    }

    if (is('GET', 'workspaces')) return ok({ workspaces: [ws], legacyWorktrees: [] });
    if (root === 'workspaces' && sub === 'tasks' && method === 'GET') return ok(tasks.filter((t) => t.workspaceId === key));
    if (root === 'workspaces' && sub === 'worktrees') return ok(merged ? [] : [{ path: S.WORKTREE, branch: S.BRANCH }]);
    if (is('GET', 'tasks')) return ok(tasks);
    if (root === 'tasks' && !sub && method === 'PUT') { taskChanged(body as Partial<Task>); return ok(task); }

    if (root === 'agents') {
      const a = agents.find((x) => x.id === key);
      if (!a) return no(404, 'not found');
      if (sub === 'overview') return ok({ usage: noUsage, cost: { totalUsd: 0, last7dUsd: 0, replies: 0, byConversation: [] }, recent: [], tasks: { open: task.status === 'done' ? [] : [task], done: task.status === 'done' ? [task] : [] } });
      if (sub === 'memory' && method === 'GET') return ok({ text: '', status: noMemory });
      if (!sub && method === 'GET') return ok(a);
    }

    if (root === 'conversations') {
      const c = conversations.find((x) => x.id === key);
      if (!c) return no(404, 'not found');
      if (sub === 'messages' && method === 'GET') return ok(messages[key] ?? []);
      if (sub === 'messages' && method === 'POST') {
        const text = String(body.text ?? '').trim();
        const message = say(key, 'user', text);
        if (c.id === channel.id && !playing) void play();
        else if (c.kind === 'direct' || c.isMain) {
          const replier = c.kind === 'direct' ? c.members[0] : oscar;
          setTimeout(() => say(key, 'agent', `This is a demo, so no agent is running here. Head to #${S.CHANNEL} to watch the team work.`, replier.id), 900 / speed);
        }
        return ok({ message });
      }
      if (sub === 'approvals' || sub === 'handovers') return ok([]);
      if (sub === 'files' && method === 'POST') {
        return ok((body.paths as string[]).map((p) => {
          const text = fileContent(p);
          return { path: p, exists: text !== null, size: text?.length ?? null, modifiedAt: text !== null ? now() : null };
        }));
      }
      if (sub === 'read') return ok({ lastReadSeq: 0 });
      if (sub === 'target') {
        return ok(c.id === channel.id
          ? { cwd: merged ? S.PROJECT.path : S.WORKTREE, mode: 'worktree', workspaceId: ws.id, branch: merged ? null : S.BRANCH, warning: null }
          : { cwd: S.PROJECT.path, mode: 'dir', workspaceId: c.workspaceId, branch: null, warning: null });
      }
      if (sub === 'branch-state') return ok({ git: true, branch: c.branch, merged, worktree: merged ? null : S.WORKTREE, dirty: false });
      if (sub === 'changes') return ok(changes());
      if (sub === 'merge') {
        merged = true;
        if (body.moveToDone) taskChanged({ status: 'done' });
        return ok({ commit: 'a7d2e90f1b', task, worktreeError: null });
      }
      if (sub === 'pr') return no(400, 'The demo has no GitHub remote. In the real app this opens a pull request.');
      if (sub === 'summary') return ok({ summary: null });
      if (sub === 'usage') return ok({ totals: noUsage, byAgent: [], summaryThreshold: 100000 });
      if (sub === 'session-review') return ok({ status: 'unavailable' });
      if (sub === 'archive-offer') return ok({ ready: false });
      if (sub === 'stop') return ok();
      if (!sub && method === 'PUT') { Object.assign(c, body); return ok(c); }
    }

    return no(501, 'Not part of this demo.');
  };

  return { handle, play, onFinished: (fn: () => void) => finished.push(fn), channelId: channel.id, request: S.REQUEST };
}

/** The scripted team round (teamScript.ts), played in a work channel through the same events the real server sends:
 *  live turns, the team map, routing, file changes, the task card and Code changes. Both demos play it: the team demo
 *  (teamBackend.ts) in its ready-made channel, and the first-run demo (backend.ts) in the channel Oscar opens once the
 *  guided chat is over. The demo that plays it owns the agents, the channel and the task; the round owns the branch. */
import type {
  Agent, BranchChanges, ConversationWithMembers, Message, MessageBlock, MessageKind, ServerEvent, Task, TeamRound, TeamRoundJob,
} from 'shared';
import * as S from './teamScript.ts';

export type Reply = { status: number; data: unknown; raw?: string };
type Body = Record<string, any>;
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

/** The commits' hashes, the same ones the agents' `git commit` output prints. */
const HASHES: Record<string, string> = {
  'Add the newsletter signup to the landing page': '4e1c9a2d81',
  'Test the newsletter signup states': '9b07d15e3c',
  'Lock Sign up while sending and announce errors': 'c3f8e61a07',
};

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

export interface RoundSetup {
  emit: (e: ServerEvent) => void;
  /** 2 plays twice as fast. */
  speed: number;
  id: (prefix: string) => string;
  /** Keeps a message in the demo's history (and moves its conversation's last activity). */
  store: (message: Message) => void;
  /** The work channel: Oscar's at the start; the team joins when he routes the work. */
  channel: ConversationWithMembers;
  task: Task;
  projectPath: string;
  team: { oscar: Agent; design: Agent; visual: Agent; qa: Agent };
}

export function createTeamRound({ emit, speed, id, store, channel, task, projectPath, team }: RoundSetup) {
  const { oscar, design, visual, qa } = team;
  // The Design Engineer maps the flow and then builds it (stage 51's team has no separate developer).
  const ux = design, dev = design;
  const worktree = S.worktreeOf(projectPath);
  const now = () => new Date().toISOString();
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms / speed));

  const say = (sender: Message['sender'], text: string) => {
    const message: Message = {
      id: id('message'), conversationId: channel.id, sender, agentId: null, kind: 'chat', text, blocks: [{ type: 'text', text }],
      costUsd: null, createdAt: now(),
    };
    store(message);
    emit({ type: 'message.created', message });
  };
  const taskChanged = (patch: Partial<Task>) => {
    Object.assign(task, patch, { updatedAt: now() });
    emit({ type: 'task.changed', task });
  };

  // The branch: files changed so far (latest patch per file, kept in order) and its commits.
  const changed = new Map<string, S.FileChange>();
  const commits: BranchChanges['commits'] = [];
  let merged = false;
  let fixed = false;

  // ---- the team map: one round per request, a job per agent per wave
  let round: TeamRound = { id: 0, conversationId: channel.id, coordinatorId: oscar.id, jobs: [] };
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

  /** Adds the team to the channel, as Oscar's routing does. Anyone already in it is left as they are. */
  const join = (who: Agent[]) => {
    const fresh = who.filter((a) => !channel.members.some((m) => m.id === a.id));
    if (!fresh.length) return;
    channel.members = [...channel.members, ...fresh];
    emit({ type: 'conversation.changed', conversation: channel });
    const names = fresh.map((a) => `@${a.name}`);
    say('system', `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)} joined the channel, invited by ${oscar.name}.`);
  };

  const wt = (path: string) => `${worktree}/${path}`;
  let playing = false;
  let played = false;
  const finished: (() => void)[] = [];

  /** The whole round after the user's request. It plays once. */
  const play = async () => {
    if (playing || played) return;
    playing = true;
    round = { id: round.id + 1, conversationId: channel.id, coordinatorId: oscar.id, jobs: [] };
    publish();
    const [pm1] = schedule([oscar.id], null);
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
    const [uxJob, visualJob] = schedule([ux.id, visual.id], oscar.id);
    const [devJob] = schedule([dev.id], oscar.id);
    const [qaJob] = schedule([qa.id], oscar.id);
    const [pm2] = schedule([oscar.id], null);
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
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.testFail(worktree), ms: 2200, error: true },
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

    const [devFix] = schedule([dev.id], oscar.id);
    const [qaFix] = schedule([qa.id], oscar.id);
    const [pm3] = schedule([oscar.id], null);
    waveStarts();
    const fix = S.OSCAR_FIX.split('\n');
    const fixFor = (name: string) => fix.find((l) => l.startsWith(`@${name}:`))!.slice(name.length + 2).trim();
    await turn(dev, devFix, {
      task: fixFor(dev.name),
      steps: [
        { tool: 'Edit', input: { file_path: wt('src/components/NewsletterSignup.tsx'), old_string: '<button type="submit">', new_string: '<button type="submit" disabled={state === \'sending\'}>' }, result: 'The file has been updated.', ms: 800 },
        { tool: 'Edit', input: { file_path: wt('src/components/NewsletterSignup.tsx'), old_string: 'className="newsletter-error">', new_string: 'className="newsletter-error" role="alert">' }, result: 'The file has been updated.', ms: 700 },
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.testPass(worktree), ms: 1800 },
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
        { tool: 'Bash', input: { command: 'npx vitest run NewsletterSignup', description: 'Run the signup tests' }, result: S.testPass(worktree), ms: 1800 },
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
    played = true;
    for (const fn of finished) fn();
  };

  /** The short round, when the user picks one agent: the Design Engineer builds it alone, in one turn. It plays once. */
  const playSolo = async () => {
    if (playing || played) return;
    playing = true;
    round = { id: round.id + 1, conversationId: channel.id, coordinatorId: oscar.id, jobs: [] };
    const [job] = schedule([dev.id], null);
    fixed = true;
    await turn(dev, job, {
      steps: [
        { plan: '1. Read the landing page and our tokens\n2. Add `validateEmail()`\n3. Build `NewsletterSignup` and place it\n4. Typecheck and commit' },
        { tool: 'Read', input: { file_path: wt('src/pages/Landing.tsx') }, result: S.LANDING_BEFORE, ms: 700 },
        { tool: 'Write', input: { file_path: wt('src/lib/validateEmail.ts'), content: S.VALIDATE_TS }, result: 'File created successfully', ms: 800 },
        { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.tsx'), content: S.SIGNUP_V2 }, result: 'File created successfully', ms: 1500 },
        { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.css'), content: S.SIGNUP_CSS }, result: 'File created successfully', ms: 1000 },
        { done: 'Built the section with its sending, success and failed states.' },
        { tool: 'Edit', input: { file_path: wt('src/pages/Landing.tsx'), old_string: '      <MenuHighlights />\n', new_string: '      <MenuHighlights />\n      <NewsletterSignup />\n' }, result: 'The file has been updated.', ms: 700 },
        { tool: 'Bash', input: { command: 'npm run typecheck', description: 'Typecheck the project' }, result: '> demo-project@0.1.0 typecheck\n> tsc --noEmit\n', ms: 1600 },
        { tool: 'Bash', input: { command: 'git add -A && git commit -m "Add the newsletter signup to the landing page"', description: 'Commit the signup' }, result: `[${S.BRANCH} 4e1c9a2] Add the newsletter signup to the landing page\n 4 files changed`, ms: 700 },
        { done: 'Typecheck passes; committed on the branch.' },
      ],
      reply: S.SOLO_DONE,
      files: [S.P.validate, S.newFile(S.P.signup.path, S.SIGNUP_V2), S.P.css, S.P.landing], commit: 'Add the newsletter signup to the landing page', costUsd: 0.094,
    });
    waveEnds();
    taskChanged({ lastReport: S.SOLO_SAY });
    playing = false;
    played = true;
    for (const fn of finished) fn();
  };

  const changes = (): BranchChanges => {
    const files = [...changed.values()];
    return {
      base: 'main', branch: S.BRANCH, repoPath: projectPath, worktreePath: merged ? null : worktree,
      commits: merged ? [] : commits, files: merged ? [] : files.map(({ path, added, removed }) => ({ path, added, removed })),
      patch: merged ? '' : files.map((f) => f.patch).join(''), truncated: false, uncommitted: [],
      ahead: merged ? 0 : commits.length, behind: 0, merged, canPr: true,
    };
  };

  const fileContent = (path: string) => {
    const rel = path.startsWith(`${worktree}/`) ? path.slice(worktree.length + 1) : path.startsWith(`${projectPath}/`) ? path.slice(projectPath.length + 1) : path;
    if (!changed.has(rel)) return null;
    if (rel === 'src/components/NewsletterSignup.tsx') return fixed ? S.SIGNUP_V2 : S.SIGNUP_V1;
    return S.CONTENTS[rel] ?? null;
  };

  /** The requests about the round's channel, branch and files. Anything else is the demo's: undefined. */
  const handle = (method: string, url: URL, body: Body): Reply | undefined => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub] = path.split('/');
    if (method === 'GET' && path === 'local-file') {
      const text = fileContent(url.searchParams.get('path') ?? '');
      return text === null ? no(404, 'This file was moved or deleted.') : { status: 200, data: null, raw: text };
    }
    if (root === 'workspaces' && key === task.workspaceId && sub === 'worktrees') return ok(merged ? [] : [{ path: worktree, branch: S.BRANCH }]);
    if (root === 'tasks' && key === task.id && !sub && method === 'PUT') { taskChanged(body as Partial<Task>); return ok(task); }
    if (root !== 'conversations' || key !== channel.id) return undefined;
    if (sub === 'files' && method === 'POST') {
      return ok((body.paths as string[]).map((p) => {
        const text = fileContent(p);
        return { path: p, exists: text !== null, size: text?.length ?? null, modifiedAt: text !== null ? now() : null };
      }));
    }
    if (sub === 'target') return ok({ cwd: merged ? projectPath : worktree, mode: 'worktree', workspaceId: task.workspaceId, branch: merged ? null : S.BRANCH, warning: null });
    if (sub === 'branch-state') return ok({ git: true, branch: channel.branch, merged, worktree: merged ? null : worktree, dirty: false });
    if (sub === 'changes') return ok(changes());
    if (sub === 'merge') {
      merged = true;
      if (body.moveToDone) taskChanged({ status: 'done' });
      return ok({ commit: 'a7d2e90f1b', task, worktreeError: null });
    }
    if (sub === 'pr') return no(400, 'The demo has no GitHub remote. In the real app this opens a pull request.');
    if (sub === 'stop') return ok();
    return undefined;
  };

  return {
    play, playSolo, handle,
    isPlaying: () => playing,
    hasPlayed: () => played,
    /** The waves waiting behind the running one, for GET /queues. */
    queue: () => waiting.slice(1),
    onFinished: (fn: () => void) => { finished.push(fn); },
  };
}

// @vitest-environment happy-dom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationWithMembers, Message, SetupState } from 'shared';
import MessagePane from '../src/components/MessagePane.tsx';
import { createBackend } from '../src/demo/backend.ts';
import { useStore } from '../src/store.ts';
import { useSetup } from '../src/setup.ts';
import { createTeamBackend } from '../src/demo/teamBackend.ts';
import { firstChatClosing, firstChatTeamOffer, firstChatWorkPrompt, taskOfferOf, type Agent, type SetupProviders } from 'shared';

const base = new URL('http://localhost/api/');
/** The demo backend at the guided step, with helpers to call it and read the Manager's DM. */
function guidedDemo() {
  const backend = createBackend('guided', () => {});
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
  const dm = (call('GET', 'conversations').data as ConversationWithMembers[]).find((c) => c.kind === 'direct')!;
  const texts = () => (call('GET', `conversations/${dm.id}/messages`).data as Message[]).map(({ sender, text }) => `${sender}: ${text}`);
  const state = () => call('GET', 'setup').data as SetupState & { guidedStep?: string | null };
  return { call, dm, texts, state };
}

describe('demo backend: the work question', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('asks about work after the name, then offers the team for the picks', () => {
    const { call, dm, texts, state } = guidedDemo();
    expect(call('POST', `conversations/${dm.id}/messages`, { text: 'My name is Avery' }).status).toBe(200);
    expect(texts().slice(-2)).toEqual(['user: My name is Avery', `agent: ${firstChatWorkPrompt('Avery')}`]);
    expect(state().guidedStep).toBe('work');
    expect(call('POST', 'setup/advance', { step: 'work', work: ['media'] }).data).toMatchObject({ guidedStep: 'team' });
    expect(texts().slice(-2)).toEqual(['user: I generate images and videos.', `agent: ${firstChatTeamOffer(['2D Artist', 'Video Animator'])}`]);
  });

  it('asks about work after a skipped name', () => {
    const { call, texts, state } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    expect(texts().slice(-2)).toEqual(['user: I’ll share my name later.', `agent: ${firstChatWorkPrompt()}`]);
    expect(state().guidedStep).toBe('work');
  });

  it('ends setup with the closing messages for "I’ll decide later", the second after the first has shown', () => {
    vi.useFakeTimers();
    const { call, texts } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    expect(call('POST', 'setup/advance', { step: 'work', work: ['later', 'build'] }).status).toBe(400);
    expect(call('POST', 'setup/advance', { step: 'work', work: ['later'] }).data).toMatchObject({ guidedStep: null });
    const [first, next] = firstChatClosing(false, []);
    expect(texts().slice(-2)).toEqual(['user: I’ll decide later.', `agent: ${first}`]);
    vi.advanceTimersByTime(2_000);
    expect(texts().slice(-3)).toEqual(['user: I’ll decide later.', `agent: ${first}`, `agent: ${next}`]);
  });

  it('takes a typed work answer and a typed team answer, leaving out agents that need Codex', () => {
    vi.useFakeTimers();
    const { call, dm, texts, state } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', `conversations/${dm.id}/messages`, { text: 'slides and videos' });
    expect(texts().slice(-2)).toEqual(['user: slides and videos', `agent: ${firstChatTeamOffer(['Ppt Designer', '2D Artist', 'Video Animator'])}`]);
    expect(state().guidedStep).toBe('team');
    call('POST', `conversations/${dm.id}/messages`, { text: 'add all' });
    vi.advanceTimersByTime(2_000);
    expect(texts().slice(-3)).toEqual(['user: add all', ...firstChatClosing(true, ['2D Artist']).map((text) => `agent: ${text}`)]);
    expect(state().guidedStep).toBe(null);
    const agents = (call('GET', 'agents').data as Agent[]).map(({ name }) => name);
    expect(agents).toEqual(['Oscar', 'Ppt Designer', 'Video Animator']);
  });

  it('refuses agents that need Codex until it is connected, then makes them on Codex', () => {
    vi.useFakeTimers();
    const { call } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['slides'] });
    expect((call('GET', 'setup/providers').data as SetupProviders).codex.state).toBe('not-installed');
    expect(call('POST', 'setup/advance', { step: 'team', starterNames: ['Ppt Designer', '2D Artist'] })).toEqual({ status: 409, data: { error: 'Connect Codex first.' } });
    expect(call('POST', 'setup/advance', { step: 'team', starterNames: ['Video Animator'] }).status).toBe(400);
    expect(call('POST', 'setup/advance', { step: 'team', starterNames: ['Ppt Designer'] }).data).toMatchObject({ guidedStep: null });
    expect(call('POST', 'setup/starter-agent', { name: '2D Artist' })).toEqual({ status: 409, data: { error: 'Connect Codex first.' } });
    expect(call('POST', 'setup/starter-agent', { name: 'Video Animator' }).status).toBe(400);

    expect(call('POST', 'setup/providers/codex/connect').status).toBe(200);
    vi.advanceTimersByTime(1_499);
    expect((call('GET', 'setup/providers?fresh=true').data as SetupProviders).codex.state).not.toBe('ready');
    vi.advanceTimersByTime(1);
    expect((call('GET', 'setup/providers?fresh=true').data as SetupProviders).codex.state).toBe('ready');
    expect(call('POST', 'setup/starter-agent', { name: '2D Artist' }).status).toBe(200);
    expect((call('GET', 'agents').data as Agent[]).find(({ name }) => name === '2D Artist')).toMatchObject({ engine: 'codex' });
  });

  it('has no task step any more', () => {
    const { call } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['later'] });
    expect(call('POST', 'setup/advance', { step: 'finish-task' }).status).toBe(400);
  });
});

describe('demo backend: after the guided chat', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('answers the first request with a card showing the team, and starts the round once the user confirms it', async () => {
    vi.useFakeTimers();
    const opened: string[] = [];
    const backend = createBackend('guided', () => {}, (id) => opened.push(id), 4);
    const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
    const dm = (call('GET', 'conversations').data as ConversationWithMembers[]).find((c) => c.kind === 'direct')!;
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['build'] });
    call('POST', 'setup/advance', { step: 'team', starterNames: ['Design Engineer', 'Bug Fixer'] });
    vi.advanceTimersByTime(10_000);

    expect(call('POST', `conversations/${dm.id}/messages`, { text: 'I want to build something' }).status).toBe(200);
    const names = (call('GET', 'agents').data as Agent[]).map(({ name }) => name);
    expect(names).toEqual(['Oscar', 'Design Engineer', 'Bug Fixer', 'Visual Designer', 'QA Reviewer']);
    const dmMessages = () => call('GET', `conversations/${dm.id}/messages`).data as Message[];
    const channels = () => (call('GET', 'conversations').data as ConversationWithMembers[]).filter((c) => c.title === 'newsletter-signup');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(channels()).toHaveLength(0);
    expect(opened).toEqual([]);
    const first = dmMessages().at(-1)!;
    expect(first.text).toContain('I’ve added Visual Designer and QA Reviewer to your agents for it.');
    const ids = (call('GET', 'agents').data as Agent[]).filter(({ name }) => ['Design Engineer', 'Visual Designer', 'QA Reviewer'].includes(name)).map((a) => a.id);
    expect(taskOfferOf(first)).toMatchObject({ status: 'open', options: [{ agentIds: ids }, { agentIds: [ids[0]] }] });

    // Keep chatting leaves it open; the next message brings a new card in its place.
    expect(call('POST', `messages/${first.id}/task/chat`).status).toBe(200);
    call('POST', `conversations/${dm.id}/messages`, { text: 'OK, go on' });
    expect(taskOfferOf(dmMessages().find((m) => m.id === first.id)!)!.status).toBe('replaced');
    const card = dmMessages().at(-1)!;
    const workspaceId = (call('GET', 'workspaces').data as { workspaces: { id: string }[] }).workspaces[0]!.id;
    expect(call('POST', `messages/${card.id}/task/start`, { workspaceId, option: 0 }).status).toBe(200);
    expect(call('POST', `messages/${card.id}/task/start`, { workspaceId, option: 0 }).status).toBe(409);
    const channel = channels()[0]!;
    expect(taskOfferOf(dmMessages().find((m) => m.id === card.id)!)).toMatchObject({ status: 'started', chosen: 0, conversationId: channel.id });
    expect(channel).toMatchObject({ kind: 'group', branch: 'chat/newsletter-signup' });
    const kickoff = (call('GET', `conversations/${channel.id}/messages`).data as Message[])[0];
    expect(kickoff).toMatchObject({ sender: 'user', kind: 'task' });
    expect(kickoff.text).toContain('OK, go on');

    await vi.advanceTimersByTimeAsync(5_000);
    expect(opened).toEqual([channel.id]);

    // Said again while the team works: Oscar points to the channel, and no second round starts.
    call('POST', `conversations/${dm.id}/messages`, { text: 'how is it going?' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect((call('GET', `conversations/${dm.id}/messages`).data as Message[]).at(-1)!.text).toContain('The team is still on the newsletter signup');
    expect((call('GET', 'conversations').data as ConversationWithMembers[]).filter((c) => c.title === 'newsletter-signup')).toHaveLength(1);

    // The round plays to the end, and Oscar reports back in the DM.
    await vi.advanceTimersByTimeAsync(120_000);
    const changes = call('GET', `conversations/${channel.id}/changes`).data as { commits: unknown[] };
    expect(changes.commits).toHaveLength(3);
    expect((call('GET', `conversations/${dm.id}/messages`).data as Message[]).at(-1)!.text).toContain('Newsletter signup built and tested');
  });

  it('stops the round when its card is moved with stop, and goes on in the same channel', async () => {
    vi.useFakeTimers();
    const backend = createBackend('guided', () => {}, () => {}, 4);
    const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
    const dm = (call('GET', 'conversations').data as ConversationWithMembers[]).find((c) => c.kind === 'direct')!;
    const last = () => (call('GET', `conversations/${dm.id}/messages`).data as Message[]).at(-1)!;
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['later'] });
    vi.advanceTimersByTime(10_000);
    call('POST', `conversations/${dm.id}/messages`, { text: 'I want to build something' });
    const workspaceId = (call('GET', 'workspaces').data as { workspaces: { id: string }[] }).workspaces[0]!.id;
    const { conversation } = call('POST', `messages/${last().id}/task/start`, { workspaceId, option: 0 }).data as { conversation: ConversationWithMembers };
    await vi.advanceTimersByTimeAsync(5_000);
    const id = conversation.taskId!;
    expect(call('PUT', `tasks/${id}`, { status: 'backlog', index: 0 })).toMatchObject({ status: 409, data: { busy: true } });
    expect(call('PUT', `tasks/${id}`, { status: 'backlog', index: 0, stop: true }).status).toBe(200);
    const said = () => (call('GET', `conversations/${conversation.id}/messages`).data as Message[]).length;
    const before = said();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(said()).toBe(before);
    call('PUT', `tasks/${id}`, { status: 'in_progress', index: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call('GET', `conversations/${conversation.id}/changes`).data).toMatchObject({ files: { length: 4 } });
  });

  it('plays a short round with Design Engineer alone when the smaller option is picked', async () => {
    vi.useFakeTimers();
    const backend = createBackend('guided', () => {}, () => {}, 4);
    const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
    const dm = (call('GET', 'conversations').data as ConversationWithMembers[]).find((c) => c.kind === 'direct')!;
    const last = () => (call('GET', `conversations/${dm.id}/messages`).data as Message[]).at(-1)!;
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['build'] });
    call('POST', 'setup/advance', { step: 'dismiss-team' });
    vi.advanceTimersByTime(10_000);
    call('POST', `conversations/${dm.id}/messages`, { text: 'I want to build something' });
    const workspaceId = (call('GET', 'workspaces').data as { workspaces: { id: string }[] }).workspaces[0]!.id;
    const { conversation } = call('POST', `messages/${last().id}/task/start`, { workspaceId, option: 1 }).data as { conversation: ConversationWithMembers };
    expect(conversation.members.map(({ name }) => name)).toEqual(['Oscar', 'Design Engineer']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((call('GET', `conversations/${conversation.id}/changes`).data as { commits: unknown[] }).commits).toHaveLength(1);
    expect((call('GET', `conversations/${conversation.id}/messages`).data as Message[]).filter((m) => m.sender === 'agent')).toHaveLength(1);
    expect(last().text).toContain('with no tests or QA');
  });
});

it('team demo: the three starters are Design Engineer, Visual Designer and QA Reviewer', () => {
  const { handle } = createTeamBackend(() => {}, 1);
  const agents = handle('GET', new URL('agents', base), {}).data as Agent[];
  expect(agents.filter((agent) => !agent.admin).map(({ id, name }) => [id, name]))
    .toEqual([['design', 'Design Engineer'], ['visual', 'Visual Designer'], ['qa', 'QA Reviewer']]);
});

/** Renders the Manager's DM in MessagePane against the demo backend, as the app would after each step. */
function withDemoPane(run: (demo: {
  call: (method: string, path: string, body?: Record<string, unknown>) => { status: number; data: unknown };
  dm: ConversationWithMembers; render: () => string; sync: () => void;
}) => void) {
  const initial = useStore.getInitialState();
  const original = { ...initial };
  const setup = useSetup.getInitialState();
  const originalSetup = { ...setup };
  vi.useFakeTimers();
  try {
    const { handle } = useStore.getState();
    const backend = createBackend('guided', (event) => {
      if (event.type === 'message.created' || event.type === 'conversation.changed') handle(event);
    });
    const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
    const conversations = call('GET', 'conversations').data as ConversationWithMembers[];
    const dm = conversations.find((conversation) => conversation.kind === 'direct')!;
    useStore.setState({ conversations, loadedMsgs: { [dm.id]: true } });
    /** What a reload or a setup.changed event reads: the step, the conversations and the providers. */
    const sync = () => {
      setup.state = call('GET', 'setup').data as SetupState;
      setup.providers = call('GET', 'setup/providers').data as SetupProviders;
      useStore.setState({ conversations: call('GET', 'conversations').data as ConversationWithMembers[] });
    };
    const render = () => {
      Object.assign(initial, useStore.getState(), { activeId: dm.id });
      return renderToStaticMarkup(createElement(MessagePane));
    };
    sync();
    run({ call, dm, render, sync });
  } finally {
    Object.assign(setup, originalSetup);
    Object.assign(initial, original);
    useStore.setState(original, true);
    vi.useRealTimers();
  }
}

const workCards = (html: string) => html.match(/>What do you mostly work on\?<\/h2>/g) ?? [];

it.each([
  { action: 'sending a name', userReply: 'My name is Avery', prompt: firstChatWorkPrompt('Avery') },
  { action: 'skipping the name', userReply: 'I’ll share my name later.', prompt: firstChatWorkPrompt() },
])('shows Oscar typing before asking about work after $action in demo onboarding', ({ action, userReply, prompt }) => {
  withDemoPane(({ call, dm, render, sync }) => {
    const reply = action === 'skipping the name'
      ? call('POST', 'setup/advance', { step: 'name' })
      : call('POST', `conversations/${dm.id}/messages`, { text: userReply });
    expect(reply.status).toBe(200);
    sync();

    vi.advanceTimersByTime(1_999);
    const typing = render();
    expect(typing).toContain(userReply);
    expect(typing).toContain('aria-label="Oscar is typing"');
    expect(typing).not.toContain('What do you mostly work on?');
    expect(workCards(typing)).toHaveLength(0);

    vi.advanceTimersByTime(1);
    const replied = render();
    expect(replied).not.toContain('aria-label="Oscar is typing"');
    expect(replied).toContain(prompt);
    expect(replied).not.toContain('How should I call you?');
  });
});

it('shows one work card under the work prompt, with three options, Skip, and Continue off until one is picked', () => {
  withDemoPane(({ call, render, sync }) => {
    call('POST', 'setup/advance', { step: 'name' });
    sync();
    vi.advanceTimersByTime(2_000);
    const html = render();
    expect(workCards(html)).toHaveLength(1);
    expect(html.indexOf('No problem. What do you mostly work on?')).toBeLessThan(html.indexOf('>What do you mostly work on?</h2>'));
    const card = html.slice(html.indexOf('>What do you mostly work on?</h2>'));
    expect([...card.matchAll(/class="qc-label">([^<]+)</g)].map(([, label]) => label))
      .toEqual(['Build websites or apps', 'Make presentation slides', 'Generate images and videos']);
    expect(card.match(/class="[^"]*qc-row/g)).toHaveLength(3);
    expect(card).toMatch(/<button[^>]*>Skip<\/button>/);
    expect(card).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
    // As after a reload: still one card.
    sync();
    expect(workCards(render())).toHaveLength(1);
  });
});

it('offers the team for slides, marking 2D Artist as needing Codex', () => {
  withDemoPane(({ call, render, sync }) => {
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['slides'] });
    sync();
    vi.advanceTimersByTime(2_000);
    const html = render();
    expect(workCards(html)).toHaveLength(0);
    expect(html).toContain('I make presentation slides.');
    expect(html).toContain('Here are the agents I’d suggest for your work.');
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toMatch(/<input[^>]*aria-label="Ppt Designer"[^>]*>/);
    expect(html).not.toMatch(/<input(?=[^>]*disabled="")[^>]*aria-label="Ppt Designer"/);
    expect(html).toMatch(/<input(?=[^>]*checked="")[^>]*aria-label="Ppt Designer"/);
    const artist = html.slice(html.indexOf('aria-label="2D Artist"') - 300, html.indexOf('</li>', html.indexOf('aria-label="2D Artist"')));
    expect(artist).toMatch(/<input(?![^>]*checked)(?=[^>]*disabled="")[^>]*aria-label="2D Artist"/);
    // A warning pill by the name, the row faded, and Connect in the row itself.
    expect(artist).toMatch(/class="pill warn[^"]*">.*Needs Codex<\/span>/);
    expect(artist).toContain('team-dim');
    expect(artist).toMatch(/<button[^>]*>Connect Codex<\/button>/);
    expect(html.match(/Needs Codex/g)).toHaveLength(1);
    expect(html).not.toContain('hint-box');
    expect(html).toMatch(/<button(?![^>]*disabled)[^>]*>Add 1 agent<\/button>/);

    // Once Codex is connected, 2D Artist turns on and ticks itself.
    call('POST', 'setup/providers/codex/connect');
    vi.advanceTimersByTime(1_500);
    sync();
    const connected = render();
    expect(connected).not.toContain('Needs Codex');
    expect(connected).not.toContain('Connect Codex');
    expect(connected).toMatch(/<input(?=[^>]*checked="")(?![^>]*disabled)[^>]*aria-label="2D Artist"/);
    expect(connected).toMatch(/<button(?![^>]*disabled)[^>]*>Add 2 agents<\/button>/);
  });
});

it('ends the guided chat with the closing message and no card after the team answer', () => {
  withDemoPane(({ call, render, sync }) => {
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', 'setup/advance', { step: 'work', work: ['slides'] });
    expect(call('POST', 'setup/advance', { step: 'team', starterNames: ['Ppt Designer'] }).status).toBe(200);
    sync();
    vi.advanceTimersByTime(2_000);
    sync();
    vi.advanceTimersByTime(2_000);
    const html = render();
    const [first, next] = firstChatClosing(true, []);
    expect(html).toContain('Add 1 agent to my team.');
    expect(html.lastIndexOf('Add 1 agent to my team.')).toBeLessThan(html.indexOf(first));
    expect(html.indexOf(first)).toBeLessThan(html.indexOf(next));
    expect(workCards(html)).toHaveLength(0);
    expect(html).not.toContain('How should I call you?');
    expect(html).not.toContain('Select an option');
    expect(html).not.toContain('type="checkbox"');
    // The compact team card: Ppt Designer added, 2D Artist offers Connect Codex in its row instead of Add.
    expect(html.match(/>Added<\/button>/g)).toHaveLength(1);
    expect(html).toContain('Needs Codex');
    expect(html).toMatch(/<button[^>]*>Connect Codex<\/button>/);
    expect(html).not.toContain('aria-label="Add 2D Artist"');
    const messages = call('GET', 'conversations').data as ConversationWithMembers[];
    expect(messages.find((c) => c.isMain)?.members.map(({ name }) => name)).toEqual(['Oscar', 'Ppt Designer']);
  });
});

it('shows project team suggestions only inside the selectable chat card', () => {
  const initial = useStore.getInitialState();
  const original = { ...initial };
  const general = { id: 'hk-artists', title: 'hk-artists', kind: 'group', workspaceId: 'project', branch: null, taskId: null, mode: 'discuss', members: [] } as unknown as ConversationWithMembers;
  const card = {
    id: 'proposal', conversationId: general.id, sender: 'agent', kind: 'chat', agentId: 'manager', createdAt: '2026-12-11T09:01:00Z',
    text: 'Suggested team', blocks: [{ type: 'team_proposal', sourceMessageId: 'request', agents: [
      { id: 'design', name: 'UX/UI Designer', reason: 'Design the collection screen.' },
      { id: 'build', name: 'Developer', reason: 'Build the collection screen.' },
    ] }],
  } as Message;
  const render = (list: Message[]) => {
    Object.assign(initial, { activeId: general.id, conversations: [general], loadedMsgs: { [general.id]: true }, messages: { [general.id]: list } });
    return renderToStaticMarkup(createElement(MessagePane));
  };
  try {
    const pending = render([card]);
    expect(pending).toContain('guided-team');
    expect(pending.match(/UX\/UI Designer/g)).toHaveLength(2); // one visible label and one checkbox name
    expect(pending.match(/type="checkbox"/g)).toHaveLength(2);
    expect(pending).toContain('Use selected team');
    const decision = {
      ...card, id: 'decision', sender: 'user', text: 'Use the selected team for this work.', agentId: null, createdAt: '2026-12-11T09:02:00Z',
      blocks: [{ type: 'team_decision', proposalId: card.id, agentIds: ['build'] }],
    } as Message;
    const selected = render([card, decision]);
    expect(selected).not.toContain('Use selected team');
    expect(selected.match(/>Selected<\/span>/g)).toHaveLength(1);
  } finally {
    Object.assign(initial, original);
  }
});

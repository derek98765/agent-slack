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
import { firstChatClosing, firstChatTeamOffer, firstChatWorkPrompt, type Agent, type SetupProviders } from 'shared';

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

  it('ends setup with the closing message for "I’ll decide later"', () => {
    const { call, texts } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    expect(call('POST', 'setup/advance', { step: 'work', work: ['later', 'build'] }).status).toBe(400);
    expect(call('POST', 'setup/advance', { step: 'work', work: ['later'] }).data).toMatchObject({ guidedStep: null });
    expect(texts().slice(-2)).toEqual(['user: I’ll decide later.', `agent: ${firstChatClosing(false, [])}`]);
  });

  it('takes a typed work answer and a typed team answer, leaving out agents that need Codex', () => {
    const { call, dm, texts, state } = guidedDemo();
    call('POST', 'setup/advance', { step: 'name' });
    call('POST', `conversations/${dm.id}/messages`, { text: 'slides and videos' });
    expect(texts().slice(-2)).toEqual(['user: slides and videos', `agent: ${firstChatTeamOffer(['Ppt Designer', '2D Artist', 'Video Animator'])}`]);
    expect(state().guidedStep).toBe('team');
    call('POST', `conversations/${dm.id}/messages`, { text: 'add all' });
    expect(texts().slice(-2)).toEqual(['user: add all', `agent: ${firstChatClosing(true, ['2D Artist'])}`]);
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

it('team demo: the three starters are Design Engineer, Visual Designer and QA Reviewer', () => {
  const { handle } = createTeamBackend(() => {}, 1);
  const agents = handle('GET', new URL('agents', base), {}).data as Agent[];
  expect(agents.filter((agent) => !agent.admin).map(({ id, name }) => [id, name]))
    .toEqual([['design', 'Design Engineer'], ['visual', 'Visual Designer'], ['qa', 'QA Reviewer']]);
});

it.each([
  { action: 'sending a name', userReply: 'My name is Avery' },
  { action: 'skipping the name', userReply: 'I’ll share my name later. Can you introduce me to the team first?' },
])('shows Oscar typing before suggesting agents after $action in demo onboarding', ({ action, userReply }) => {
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
    const url = new URL('http://localhost/api/conversations');
    const conversations = backend('GET', url, {}).data as ConversationWithMembers[];
    const dm = conversations.find((conversation) => conversation.kind === 'direct')!;
    useStore.setState({ conversations, loadedMsgs: { [dm.id]: true } });
    const render = () => {
      Object.assign(initial, useStore.getState(), { activeId: dm.id });
      return renderToStaticMarkup(createElement(MessagePane));
    };
    const reply = action === 'skipping the name'
      ? backend('POST', new URL('/api/setup/advance', url), { step: 'name' })
      : backend('POST', new URL(`/api/conversations/${dm.id}/messages`, url), { text: userReply });
    expect(reply.status).toBe(200);
    setup.state = { page: 'app', guidedStep: 'team', conversationId: dm.id, chiefEngine: 'claude' };

    vi.advanceTimersByTime(1_999);
    const typing = render();
    expect(typing).toContain(userReply);
    expect(typing).toContain('aria-label="Oscar is typing"');
    expect(typing).not.toContain('Here are 3 agents');

    vi.advanceTimersByTime(1);
    const replied = render();
    expect(replied).not.toContain('aria-label="Oscar is typing"');
    expect(replied).toContain('Here are 3 agents I’d suggest starting with.');
    expect(replied.indexOf('Select to add agent(s) to team.')).toBeLessThan(replied.indexOf('Design Engineer'));
    expect(replied.match(/type="checkbox"/g)).toHaveLength(3);
    expect(replied.match(/<input[^>]*checked=""[^>]*>/g)).toHaveLength(3);
    expect(replied).not.toContain('Select all');
    expect(replied.indexOf('Skip for now')).toBeLessThan(replied.indexOf('View other agents'));
    expect(replied).toContain('View other agents');
    expect(replied).toMatch(/<button(?![^>]*disabled)[^>]*>Add 3 agents/);
    expect(replied).not.toContain('Not now');

    const confirmation = backend('POST', new URL('/api/setup/advance', url), { step: 'team', starterNames: ['Design Engineer', 'QA Reviewer'] });
    expect(confirmation.data).toMatchObject({ guidedStep: 'task' });
    setup.state = confirmation.data as SetupState;
    const beforePrompt = render();
    expect(beforePrompt).toContain('Add 2 agents to my team.');
    expect(beforePrompt).toContain('aria-label="Oscar is typing"');
    expect(beforePrompt).not.toContain('Next, what would you like to begin with?');
    expect(beforePrompt).toContain('aria-label="Add Visual Designer"');
    expect(beforePrompt.match(/>Added<\/button>/g)).toHaveLength(2);
    vi.advanceTimersByTime(2_000);
    const afterPrompt = render();
    expect(afterPrompt).toContain('Looks good.');
    expect(afterPrompt).toContain('Next, what would you like to begin with?');
    expect(afterPrompt).toContain('>Select an option</h2>');
    expect(afterPrompt.indexOf('Next, what would you like to begin with?')).toBeLessThan(afterPrompt.indexOf('Select an option'));
    expect(afterPrompt.match(/class="[^"]*qc-row/g)).toHaveLength(3);
    expect(afterPrompt).toContain('Start a new project');
    expect(afterPrompt).toContain('Continue on existing project');
    expect(afterPrompt).toContain('Just chatting');
    expect(afterPrompt).not.toContain('>Continue</button>');
    const updated = backend('GET', url, {}).data as ConversationWithMembers[];
    expect(updated.find((conversation) => conversation.isMain)?.members.map(({ name }) => name)).toEqual(['Oscar', 'Design Engineer', 'QA Reviewer']);
    expect(backend('POST', new URL('/api/setup/starter-agent', url), { name: 'Visual Designer' }).status).toBe(200);
    const afterAdd = render();
    expect(afterAdd).not.toContain('aria-label="Add Visual Designer"');
    expect(afterAdd.match(/>Added<\/button>/g)).toHaveLength(3);
  } finally {
    Object.assign(setup, originalSetup);
    Object.assign(initial, original);
    useStore.setState(original, true);
    vi.useRealTimers();
  }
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

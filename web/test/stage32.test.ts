// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { answerLines, checkReply, optionLabel, questionMessageText, type Message, type QuestionBlock, type QuestionItem, type QuestionReply } from 'shared';
import { emptyDraft, isAnswered, pick, pinnedQuestionIds, replyFrom, setOtherText } from '../src/questions.ts';
import { headline } from '../src/activity.ts';
import { summarizeCalls } from '../src/format.ts';
import QuestionCard from '../src/components/QuestionCard.tsx';
import { useStore } from '../src/store.ts';

const single: QuestionItem = {
  question: 'Which date library?', header: 'Library', multiSelect: false,
  options: [{ label: 'date-fns (Recommended)', description: 'Small' }, { label: 'Moment', description: 'Big' }],
};
const multi: QuestionItem = {
  question: 'Which pages need dark mode?', header: '', multiSelect: true,
  options: [{ label: 'Settings', description: '' }, { label: 'Chat', description: '' }, { label: 'Board', description: '' }],
};

describe('stage 32: the question card', () => {
  it('single choice keeps one pick; Other replaces it', () => {
    let d = emptyDraft([single]);
    d = pick(d, 0, 0, single);
    d = pick(d, 0, 1, single);
    expect(d[0]).toEqual({ selected: ['Moment'], otherOn: false, otherText: '' });
    d = pick(d, 0, 2, single); // Other
    expect(d[0].selected).toEqual([]);
    expect(isAnswered(d[0])).toBe(false); // Other with no text isn't an answer yet
    d = setOtherText(d, 0, ' Luxon ');
    expect(replyFrom(d)).toEqual({ answers: [{ selected: [], other: 'Luxon' }] });
  });

  it('multi-select toggles, keeps the options in order, and adds Other text', () => {
    let d = emptyDraft([multi]);
    d = pick(d, 0, 2, multi);
    d = pick(d, 0, 0, multi);
    d = pick(d, 0, 1, multi);
    d = pick(d, 0, 1, multi); // off again
    d = pick(d, 0, 3, multi); // Other on
    d = setOtherText(d, 0, 'Login');
    expect(replyFrom(d)).toEqual({ answers: [{ selected: ['Settings', 'Board'], other: 'Login' }] });
  });

  it('Submit waits for every question', () => {
    let d = emptyDraft([single, multi]);
    d = pick(d, 0, 0, single);
    expect(replyFrom(d)).toBeNull();
    d = pick(d, 1, 1, multi);
    expect(replyFrom(d)).not.toBeNull();
  });

  it('shows "(Recommended)" as a tag and the answered summary one line per question', () => {
    expect(optionLabel('date-fns (Recommended)')).toEqual({ text: 'date-fns', recommended: true });
    expect(optionLabel('Moment')).toEqual({ text: 'Moment', recommended: false });
    const reply = { answers: [{ selected: ['date-fns (Recommended)'], other: null }, { selected: ['Chat'], other: 'the whole login flow, including reset' }] };
    expect(answerLines([single, multi], reply)).toEqual(['Library: date-fns', 'Which pages need dark mode?: Chat, the whole login flow, including reset']);
    expect(answerLines([single, multi], { decide: true })).toEqual(['Library: Let the agent decide', 'Which pages need dark mode?: Let the agent decide']);
    expect(questionMessageText('', { questions: [single], reply: { answers: [{ selected: ['Moment'], other: null }] } })).toContain('Answer:\nLibrary: Moment');
  });

  it('checks replies like the server does', () => {
    expect(checkReply([single], { answers: [{ selected: ['Nope'], other: null }] })).toMatch(/no such option/);
    expect(checkReply([single], { answers: [{ selected: ['Moment'], other: 'x' }] })).toMatch(/pick one/);
    expect(checkReply([single], { answers: [{ selected: [], other: '  ' }] })).toMatch(/answer/);
    expect(checkReply([multi], { answers: [{ selected: ['Chat', 'Board'], other: 'x' }] })).toBeNull();
    expect(checkReply([single, multi], { decide: true })).toBeNull();
  });

  it('keeps the prompts and original numbers of saved choices, including multiple picks and custom text', () => {
    const block: QuestionBlock = { type: 'question', status: 'answered', questions: [single, multi], reply: { answers: [
      { selected: ['Moment'], other: null },
      { selected: ['Settings', 'Board'], other: 'Login too' },
    ] } };
    const markup = renderToStaticMarkup(createElement(QuestionCard, { messageId: 'q1', block }));
    expect(markup).toContain('Which date library?');
    expect(markup).toContain('Which pages need dark mode?');
    expect(markup).toContain('<span class="qc-key">2</span><span>Moment</span>');
    expect(markup).toContain('<span class="qc-key">1</span><span>Settings</span>');
    expect(markup).toContain('<span class="qc-key">3</span><span>Board</span>');
    expect(markup).toContain('Login too');
    expect(markup).not.toMatch(/date-fns|>Chat<|<button/);
  });

  it.each([
    { role: 'radio', question: single, picks: [1], expected: ['2Moment'] },
    { role: 'checkbox', question: multi, picks: [2, 0], expected: ['1Settings', '3Board'] },
  ])('renders only the submitted $role choices', async ({ role, question, picks, expected }) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const previousAnswer = useStore.getState().answerQuestion;
    const submit = vi.fn(async (_messageId: string, reply: QuestionReply) => {
      render({ status: 'answered', reply });
      return true;
    });
    const render = (state: Pick<QuestionBlock, 'status' | 'reply'>) => root.render(createElement(QuestionCard, {
      messageId: 'q1', block: { type: 'question', questions: [question], ...state },
    }));
    const options = () => host.querySelectorAll<HTMLButtonElement>(`[role="${role}"]`);
    useStore.setState({ answerQuestion: submit });

    try {
      await act(() => render({ status: 'open', reply: null }));
      expect(options()).toHaveLength(question.options.length);
      for (const index of picks) await act(async () => { options()[index].click(); });
      if (question.multiSelect) {
        expect(submit).not.toHaveBeenCalled();
        expect(options()).toHaveLength(question.options.length);
        expect([...options()].map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false', 'true']);
        const submitButton = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Submit');
        expect(submitButton).toBeDefined();
        await act(async () => { submitButton!.click(); });
      }
      expect(submit).toHaveBeenCalledTimes(1);
      expect(options()).toHaveLength(0);
      expect([...host.querySelectorAll('.qc-answer')].map((item) => item.textContent)).toEqual(expected);
    } finally {
      await act(() => root.unmount());
      useStore.setState({ answerQuestion: previousAnswer });
      vi.unstubAllGlobals();
    }
  });

  it('pins a waiting question, and an open one until the user posts after it', () => {
    const q = (status: QuestionBlock['status']): Message['blocks'] => [{ type: 'question', questions: [single], status, reply: null }];
    const msgs = [
      { id: 'a', sender: 'agent' as const, blocks: q('open') },
      { id: 'u', sender: 'user' as const, blocks: [] },
      { id: 'b', sender: 'agent' as const, blocks: q('waiting') },
      { id: 'c', sender: 'agent' as const, blocks: q('open') },
      { id: 'd', sender: 'agent' as const, blocks: q('answered') },
      { id: 'e', sender: 'agent' as const, blocks: q('orphaned') },
    ];
    expect(pinnedQuestionIds(msgs)).toEqual(['b', 'c']);
  });

  it('says "has a question" in Activity and notifications, and "Asked 1 question" for the tool call', () => {
    const item = { id: '1', kind: 'ask' as const, conversationId: 'c', messageId: 'm', approvalId: null, taskId: null, workspaceId: null, agentId: 'a', text: '', read: false, createdAt: '' };
    expect(headline(item, 'Frontend Engineer', null)).toBe('Frontend Engineer has a question');
    expect(summarizeCalls([{ use: { type: 'tool_use', id: 't', name: 'AskUserQuestion', input: {} } }])).toBe('Asked 1 question');
  });
});

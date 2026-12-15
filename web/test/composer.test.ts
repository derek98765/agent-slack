// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import type { ConversationWithMembers } from 'shared';
import { api } from '../src/api.ts';
import MessagePane from '../src/components/MessagePane.tsx';
import { useComposerDrafts } from '../src/composer.ts';
import { composerExtensions, normalizeHref, toMarkdown, type ComposerKeys } from '../src/editor.ts';
import { useStore } from '../src/store.ts';

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

function make(content: string | JSONContent = '', keys?: ComposerKeys) {
  const e = new Editor({
    element: document.createElement('div'),
    extensions: composerExtensions({ keys }),
    content,
    ...(typeof content === 'string' ? { contentType: 'markdown' as const } : {}),
  });
  editors.push(e);
  return e;
}

const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform);
/** Presses a key the way ProseMirror sees it; `mod` is Cmd on a Mac, Ctrl elsewhere. */
function press(e: Editor, key: string, mods: { shift?: boolean; mod?: boolean; alt?: boolean } = {}) {
  const ev = new KeyboardEvent('keydown', {
    key, shiftKey: !!mods.shift, altKey: !!mods.alt, metaKey: !!mods.mod && mac, ctrlKey: !!mods.mod && !mac, bubbles: true, cancelable: true,
  });
  e.view.dom.dispatchEvent(ev);
}
/** Types text through the input rules, one character at a time, like a keyboard does. */
function type(e: Editor, text: string) {
  for (const ch of text) {
    const { from, to } = e.state.selection;
    const handled = e.view.someProp('handleTextInput', (f) => f(e.view, from, to, ch, () => e.state.tr.insertText(ch, from, to)));
    if (!handled) e.view.dispatch(e.state.tr.insertText(ch, from, to));
  }
}

describe('markdown round trips', () => {
  it.each([
    ['bold, italic, strike, code', '**b** *i* ~~s~~ `c`'],
    ['a bulleted list', '- one\n- two'],
    ['a numbered list', '1. one\n2. two'],
    ['nested lists', '- a\n  - b\n    1. c\n- d'],
    ['a quote', '> one\n> two'],
    ['a code block with blank lines', '```\nconst a = 1;\n\n\nconst b = 2;\n```'],
    ['a code block with a language', '```ts\nlet x: number;\n```'],
    ['a link', 'see [the docs](https://example.com/a?b=1)'],
    ['paragraphs', 'first\n\nsecond'],
    ['a quote then a reply', '> quoted\n\nmy reply'],
  ])('%s', (_, md) => {
    expect(toMarkdown(make(md))).toBe(md);
  });

  it('sends plain text as typed, not escaped: snake_case, a < b & c, [1]', () => {
    const e = make({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'snake_case, a < b & c, [1], 2 * 3' }] }] });
    expect(toMarkdown(e)).toBe('snake_case, a < b & c, [1], 2 * 3');
  });

  it("drops a link's title, so the browser has none to show in its own tooltip", () => {
    const e = make('see [the docs](https://example.com "Docs") now');
    expect(e.view.dom.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    expect(e.view.dom.querySelector('[title]')).toBeNull();
    e.commands.setContent('<p><a href="https://example.com" title="Docs">docs</a></p>', { contentType: 'html' });
    expect(e.view.dom.querySelector('[title]')).toBeNull();
    expect(toMarkdown(e)).toBe('[docs](https://example.com)');
  });

  it('italic written with underscores comes back with stars (renders the same)', () => {
    expect(toMarkdown(make('_i_'))).toBe('*i*');
  });

  it('sends a mention as plain @Name, next to bold', () => {
    const e = make({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'hi ' },
      { type: 'mention', attrs: { id: 'a1', label: 'Code Reviewer' } },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'now', marks: [{ type: 'bold' }] },
    ] }] });
    expect(toMarkdown(e)).toBe('hi @Code Reviewer **now**');
    expect(e.getText()).toBe('hi @Code Reviewer now');
  });

  it('drops blank lines at the ends and collapses runs of them', () => {
    const e = make({ type: 'doc', content: [
      { type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
      { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'b' }] }, { type: 'paragraph' },
    ] });
    expect(toMarkdown(e)).toBe('a\n\nb');
  });

  it('an empty editor is an empty message', () => {
    expect(toMarkdown(make())).toBe('');
  });
});

describe('Enter and Shift+Enter', () => {
  const setup = (md: string) => {
    const submit = vi.fn();
    let open = false;
    const e = make(md, { submit, menuOpen: () => open });
    e.commands.focus('end');
    return { e, submit, setMenu: (o: boolean) => { open = o; } };
  };

  it('Enter sends and leaves the text alone', () => {
    const { e, submit } = setup('hello');
    press(e, 'Enter');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(toMarkdown(e)).toBe('hello');
  });

  it('Shift+Enter starts a new line instead of sending', () => {
    const { e, submit } = setup('hello');
    press(e, 'Enter', { shift: true });
    type(e, 'world');
    expect(submit).not.toHaveBeenCalled();
    expect(toMarkdown(e)).toBe('hello\n\nworld');
  });

  it('inside a code block Enter adds a line, and Cmd+Enter sends', () => {
    const { e, submit } = setup('```\nx\n```');
    press(e, 'Enter');
    type(e, 'y');
    expect(submit).not.toHaveBeenCalled();
    expect(toMarkdown(e)).toBe('```\nx\ny\n```');
    press(e, 'Enter', { shift: true });
    type(e, 'z');
    expect(toMarkdown(e)).toBe('```\nx\ny\nz\n```');
    press(e, 'Enter', { mod: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('``` then Enter opens a code block instead of sending', () => {
    const { e, submit } = setup('');
    type(e, '```ts');
    press(e, 'Enter');
    expect(submit).not.toHaveBeenCalled();
    expect(e.isActive('codeBlock')).toBe(true);
    type(e, 'x');
    expect(toMarkdown(e)).toBe('```ts\nx\n```');
  });

  it('in a quote, Shift+Enter adds a line, and on an empty line leaves the quote', () => {
    const { e, submit } = setup('> one');
    press(e, 'Enter', { shift: true });
    type(e, 'two');
    press(e, 'Enter', { shift: true });
    press(e, 'Enter', { shift: true });
    type(e, 'after');
    expect(submit).not.toHaveBeenCalled();
    expect(toMarkdown(e)).toBe('> one\n>\n> two\n\nafter');
  });

  it('blank lines left at the end of a quote are not sent', () => {
    const { e } = setup('> one');
    press(e, 'Enter', { shift: true });
    expect(toMarkdown(e)).toBe('> one');
  });

  it.each([['- one', '- one\n- two'], ['1. one', '1. one\n2. two']])('inside a list (%s) Enter sends the message', (md, withTwo) => {
    const { e, submit } = setup(md);
    press(e, 'Enter');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(toMarkdown(e)).toBe(md);
    // Shift+Enter adds an item, not a line inside the same item.
    press(e, 'Enter', { shift: true });
    type(e, 'two');
    expect(toMarkdown(e)).toBe(withTwo);
    expect(e.getJSON().content?.[0].content).toHaveLength(2);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('Shift+Enter on an empty list item leaves the list', () => {
    const { e, submit } = setup('- one');
    press(e, 'Enter', { shift: true });
    type(e, 'two');
    press(e, 'Enter', { shift: true });
    press(e, 'Enter', { shift: true });
    expect(e.isActive('bulletList')).toBe(false);
    type(e, 'after');
    expect(submit).not.toHaveBeenCalled();
    expect(toMarkdown(e)).toBe('- one\n- two\n\nafter');
    press(e, 'Enter');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('Shift+Enter in a nested list adds an item at the same level', () => {
    const { e } = setup('- one\n  - inner');
    press(e, 'Enter', { shift: true });
    type(e, 'inner2');
    expect(toMarkdown(e)).toBe('- one\n  - inner\n  - inner2');
  });

  it('while the @mention list is open, Enter is left for it', () => {
    const { e, submit, setMenu } = setup('hi @Co');
    setMenu(true);
    press(e, 'Enter');
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('formats', () => {
  const selectWord = (e: Editor, word: string) => {
    let at = -1;
    e.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.includes(word)) at = pos + n.text!.indexOf(word); });
    e.commands.setTextSelection({ from: at, to: at + word.length });
  };

  it('a second press takes the format off again', () => {
    const e = make('hello world');
    selectWord(e, 'world');
    e.commands.toggleBold();
    expect(toMarkdown(e)).toBe('hello **world**');
    expect(e.isActive('bold')).toBe(true);
    e.commands.toggleBold();
    expect(toMarkdown(e)).toBe('hello world');
    expect(e.isActive('bold')).toBe(false);
  });

  it('the shortcuts toggle their formats', () => {
    const e = make('hello world', { submit: () => {}, menuOpen: () => false });
    selectWord(e, 'world');
    press(e, 'b', { mod: true });
    press(e, 'i', { mod: true });
    press(e, 'x', { mod: true, shift: true });
    expect(toMarkdown(e)).toBe('hello ***~~world~~***');
    press(e, 'b', { mod: true });
    press(e, 'i', { mod: true });
    press(e, 'x', { mod: true, shift: true });
    press(e, 'e', { mod: true });
    expect(toMarkdown(e)).toBe('hello `world`');
  });

  it('the block shortcuts: lists, quote and code block', () => {
    const e = make('line', { submit: () => {}, menuOpen: () => false });
    e.commands.focus('end');
    press(e, '8', { mod: true, shift: true });
    expect(toMarkdown(e)).toBe('- line');
    press(e, '8', { mod: true, shift: true });
    press(e, '7', { mod: true, shift: true });
    expect(toMarkdown(e)).toBe('1. line');
    press(e, '7', { mod: true, shift: true });
    press(e, '9', { mod: true, shift: true });
    expect(toMarkdown(e)).toBe('> line');
    press(e, '9', { mod: true, shift: true });
    press(e, 'c', { mod: true, alt: true, shift: true });
    expect(toMarkdown(e)).toBe('```\nline\n```');
  });

  it('a format turned on at the caret applies to what is typed next', () => {
    const e = make('a ');
    e.commands.focus('end');
    e.commands.toggleBold();
    expect(e.isActive('bold')).toBe(true);
    type(e, 'bold');
    e.commands.toggleBold();
    type(e, ' plain');
    expect(toMarkdown(e)).toBe('a **bold** plain');
  });

  it('a list or quote button acts on every line the selection touches', () => {
    const e = make('one\n\ntwo\n\nthree');
    e.commands.setTextSelection({ from: 2, to: e.state.doc.content.size - 8 }); // "one" … "two"
    e.commands.toggleBulletList();
    expect(toMarkdown(e)).toBe('- one\n- two\n\nthree');
  });
});

describe('typing markdown', () => {
  it.each([
    ['**x** ', '**x**'],
    ['_x_ ', '*x*'],
    ['`x` ', '`x`'],
    ['~~x~~ ', '~~x~~'],
  ])('%s turns into the format', (typed, md) => {
    const e = make();
    e.commands.focus();
    type(e, typed);
    expect(toMarkdown(e)).toBe(md);
    expect(e.getText()).toBe(typed.replace(/[*_`~]/g, ''));
  });

  it.each([
    ['- ', 'bulletList', '- item'],
    ['1. ', 'orderedList', '1. item'],
    ['> ', 'blockquote', '> item'],
  ])('%s at the start of a line starts a block', (typed, node, md) => {
    const e = make();
    e.commands.focus();
    type(e, typed);
    expect(e.isActive(node)).toBe(true);
    type(e, 'item');
    expect(toMarkdown(e)).toBe(md);
  });

  it('``` starts a code block', () => {
    const e = make();
    e.commands.focus();
    type(e, '``` ');
    expect(e.isActive('codeBlock')).toBe(true);
    type(e, 'x');
    expect(toMarkdown(e)).toBe('```\nx\n```');
  });
});

describe('links', () => {
  it('normalizeHref adds https:// to a bare address and leaves schemes alone', () => {
    expect(normalizeHref(' example.com/a ')).toBe('https://example.com/a');
    expect(normalizeHref('http://x.dev')).toBe('http://x.dev');
    expect(normalizeHref('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(normalizeHref('')).toBe('');
  });

  it('linking selected text keeps the text and sends it as a markdown link', () => {
    const e = make('read this');
    e.commands.setTextSelection({ from: 6, to: 10 });
    e.commands.setLink({ href: 'https://example.com' });
    expect(toMarkdown(e)).toBe('read [this](https://example.com)');
  });
});

describe('conversation drafts', () => {
  async function withChat(run: (chat: {
    open: (id: string) => Promise<void>;
    editor: () => Editor;
    send: () => void;
  }) => Promise<void>) {
    const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previousAct = react.IS_REACT_ACT_ENVIRONMENT;
    react.IS_REACT_ACT_ENVIRONMENT = true;
    const previousMotion = MotionGlobalConfig.skipAnimations;
    MotionGlobalConfig.skipAnimations = true;
    const original = useStore.getState();
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const conversations = ['channel-a', 'channel-b'].map((id) => ({
      id, title: 'general', kind: 'group', mode: 'work', members: [], isMain: true,
    }) as ConversationWithMembers);
    const open = async (activeId: string) => {
      await act(async () => {
        useStore.setState({ conversations, activeId, loadedMsgs: { 'channel-a': true, 'channel-b': true } });
        root.render(createElement(MessagePane));
      });
    };
    const editor = () => host.querySelector<HTMLElement & { editor: Editor }>('.tiptap')!.editor;
    try {
      await run({ open, editor, send: () => host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.click() });
    } finally {
      await act(async () => root.unmount());
      host.remove();
      useStore.setState(original, true);
      useComposerDrafts.setState({}, true);
      localStorage.clear();
      react.IS_REACT_ACT_ENVIRONMENT = previousAct;
      MotionGlobalConfig.skipAnimations = previousMotion;
      vi.restoreAllMocks();
    }
  }

  it('restores formatted drafts separately for channels with the same name, including from disk', async () => {
    await withChat(async ({ open, editor }) => {
      await open('channel-a');
      await act(async () => { editor().commands.setContent('**first draft**', { contentType: 'markdown' }); });
      await open('channel-b');
      expect(editor().getText()).toBe('');
      await act(async () => { editor().commands.insertContent('second draft'); });
      await open('channel-a');
      expect(toMarkdown(editor())).toBe('**first draft**');
      await open('channel-b');
      expect(toMarkdown(editor())).toBe('second draft');
      await act(async () => useComposerDrafts.setState({}, true)); // simulate closing the app's in-memory draft store
      await open('channel-a');
      expect(toMarkdown(editor())).toBe('**first draft**');
    });
  });

  it('restores a failed send to its original conversation and clears that draft after success', async () => {
    await withChat(async ({ open, editor, send }) => {
      let refuse!: (reason: Error) => void;
      const request = vi.spyOn(api, 'send')
        .mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }))
        .mockResolvedValueOnce({ message: {} as Awaited<ReturnType<typeof api.send>>['message'] });
      await open('channel-a');
      await act(async () => { editor().commands.insertContent('original'); });
      await act(async () => { send(); });
      expect(request).toHaveBeenCalledWith('channel-a', 'original', []);
      await open('channel-b');
      await act(async () => { editor().commands.insertContent('other conversation'); });
      await open('channel-a');
      await act(async () => { editor().commands.insertContent('follow-up draft'); refuse(new Error('Try again')); });
      expect(toMarkdown(editor())).toBe('original\n\nfollow-up draft');
      await act(async () => { send(); });
      expect(editor().getText()).toBe('');
      await open('channel-b');
      expect(editor().getText()).toBe('other conversation');
      await open('channel-a');
      expect(editor().getText()).toBe('');
    });
  });
});

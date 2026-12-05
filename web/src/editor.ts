import { Extension, type AnyExtension, type Attribute, type Editor, type JSONContent, type Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Mention from '@tiptap/extension-mention';
import { Placeholder } from '@tiptap/extensions';
import type { SuggestionOptions } from '@tiptap/suggestion';

/** Where the composer's keys go: `submit` sends; `menuOpen` is true while the @mention list is showing (it gets
 *  Enter, Tab and the arrows then). */
export interface ComposerKeys { submit: () => void; menuOpen: () => boolean }

const inCode = (e: Editor) => e.isActive('codeBlock');
const inList = (e: Editor) => e.isActive('listItem');

/** Enter sends, like Slack, from a list too. Inside a code block it adds a line (the default), and Cmd+Enter sends
 *  from anywhere. Shift+Enter starts a new line: a new item in a list (on an empty item it leaves the list), otherwise
 *  a new paragraph, so typing `- ` or `> ` at the start of it still turns into a list or a quote. */
function composerKeys(keys: ComposerKeys) {
  return Extension.create({
    name: 'composerKeys',
    priority: 1000,
    addKeyboardShortcuts() {
      return {
        Enter: ({ editor }) => {
          if (keys.menuOpen() || inCode(editor)) return false;
          // ``` then Enter opens a code block (Tiptap's own rule only fires on ``` then a space).
          const { $from, empty } = editor.state.selection;
          const fence = empty && $from.parent.type.name === 'paragraph' && /^```([\w-]*)$/.exec($from.parent.textContent);
          if (fence && $from.parentOffset === $from.parent.content.size) {
            return editor.chain().deleteRange({ from: $from.start(), to: $from.end() }).setCodeBlock(fence[1] ? { language: fence[1] } : undefined).run();
          }
          keys.submit();
          return true;
        },
        'Mod-Enter': () => { keys.submit(); return true; },
        'Shift-Enter': ({ editor }) => {
          if (inCode(editor)) return editor.commands.newlineInCode();
          if (inList(editor)) return editor.commands.splitListItem('listItem') || editor.commands.liftListItem('listItem');
          // On an empty line in a quote, step out of the quote (like Enter on an empty list item).
          const { $from } = editor.state.selection;
          if (editor.isActive('blockquote') && !$from.parent.content.size) return editor.commands.lift('blockquote');
          return editor.commands.splitBlock();
        },
        // The plan's shortcuts, next to Tiptap's own (Mod-Shift-s strike, Mod-Shift-b quote, Mod-Alt-c code block).
        'Mod-Shift-x': ({ editor }) => editor.commands.toggleStrike(),
        'Mod-Shift-9': ({ editor }) => editor.commands.toggleBlockquote(),
        'Mod-Alt-Shift-c': ({ editor }) => editor.commands.toggleCodeBlock(),
      };
    },
  });
}

export interface ComposerOptions {
  keys?: ComposerKeys;
  placeholder?: () => string;
  /** The mention lists, each with its own `char` and `pluginKey`: `@` agents in a channel, `#` projects in a DM. Without
   *  one there are no mention chips. */
  suggestions?: Omit<SuggestionOptions, 'editor'>[];
}

/** A mention chip's text: its trigger character (`@` for agents, `#` for projects) and the name. */
const mentionText = (attrs: Record<string, unknown> | undefined) => `${(attrs?.mentionSuggestionChar as string | undefined) ?? '@'}${(attrs?.label ?? attrs?.id ?? '') as string}`;

/** The composer's editor: the markdown formats the chat renders, and nothing it can't (no headings, rules or
 *  underline). Mentions are sent as plain `@Name` or `#Project`, so the server reads them like typed text. */
export function composerExtensions({ keys, placeholder, suggestions }: ComposerOptions = {}): AnyExtension[] {
  return [
    StarterKit.extend({
      // A link pasted from a web page can carry a `title`, which the browser would show in its own tooltip (tooltip.tsx).
      addExtensions() {
        return (this.parent?.() ?? []).map((e) => (e.name === 'link' ? (e as Mark).extend({
          addAttributes() { const { title: _, ...rest } = (this.parent?.() ?? {}) as Record<string, Attribute>; return rest; },
        }) : e));
      },
    }).configure({
      heading: false,
      horizontalRule: false,
      underline: false,
      link: { openOnClick: false, autolink: false, linkOnPaste: true, defaultProtocol: 'https' }, // no autolink: it makes text typed after a link join the link
    }),
    Markdown,
    Mention.extend({
      renderMarkdown: (node) => mentionText(node.attrs),
    }).configure({
      HTMLAttributes: { class: 'mention' },
      renderText: ({ node }) => mentionText(node.attrs),
      renderHTML: ({ node }) => ['span', { class: 'mention' }, mentionText(node.attrs)],
      ...(suggestions?.length ? { suggestions } : {}),
    }),
    ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
    ...(keys ? [composerKeys(keys)] : []),
  ];
}

type TextEncoder = { encodeTextForMarkdown?: (text: string) => string };

/** The message as markdown, trimmed, with typed text sent as typed: Tiptap would write `snake\_case` and `a &lt; b`,
 *  and the agents would read that. Like the old textarea, text that looks like markdown renders as markdown.
 *  Empty paragraphs (blank lines typed with Shift+Enter) are left out. */
export function toMarkdown(editor: Editor): string {
  const md = editor.markdown;
  if (!md) return editor.getText().trim();
  (md as unknown as TextEncoder).encodeTextForMarkdown = (text) => text;
  const content = dropBlankLines(editor.getJSON().content ?? []);
  return content.length ? md.serialize({ type: 'doc', content }).trim() : '';
}

/** Leaves out empty paragraphs at the top level and in quotes (a quote left with nothing goes too). */
function dropBlankLines(nodes: JSONContent[]): JSONContent[] {
  return nodes.flatMap((n) => {
    if (n.type === 'paragraph' && !n.content?.length) return [];
    if (n.type !== 'blockquote') return [n];
    const inner = dropBlankLines(n.content ?? []);
    return inner.length ? [{ ...n, content: inner }] : [];
  });
}

/** "https://" in front of an address typed without one (example.com), so the link opens. Mail and other schemes stay. */
export function normalizeHref(url: string): string {
  const u = url.trim();
  if (!u) return '';
  return /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('/') || u.startsWith('#') ? u : `https://${u}`;
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** "⌘⇧X" on a Mac, "Ctrl+Shift+X" elsewhere, for a toolbar tooltip. `keys` like "Mod-Shift-x". */
export function shortcutLabel(keys: string): string {
  const parts = keys.split('-');
  const key = parts.pop()!.toUpperCase();
  if (mac) return parts.map((p) => ({ Mod: '⌘', Shift: '⇧', Alt: '⌥' })[p] ?? p).join('') + key;
  return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p)), key].join('+');
}

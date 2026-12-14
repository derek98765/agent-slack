import { Button, IconButton, Pill, TextField } from './ui/Controls.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { mentionedProject, type Agent, type ConversationMode, type WorkspaceInfo } from 'shared';
import { useStore } from '../store.ts';
import MentionPopover, { ProjectMentionPopover } from './MentionPopover.tsx';
import { fixFolderBeforeMove, refreshProjects } from '../dmProject.ts';
import Icon from './Icon.tsx';
import EmojiPicker from './EmojiPicker.tsx';
import { composer, getComposerDraft, quoteText, updateComposerDraft, useComposerDrafts } from '../composer.ts';
import { composerExtensions, normalizeHref, shortcutLabel, toMarkdown } from '../editor.ts';
import { toMessageDataUrl } from '../image.ts';
import { imageMenu } from '../menus.ts';
import { openMenuAt } from '../menu.tsx';
import { lockedModesFor, ModeMenu, modesFor } from './ModeSwitch.tsx';

/** `mode`/`onMode`: the conversation's mode, picked in the bottom bar, immediately left of Send: Build / Discuss / Plan in a work
 *  channel, Build / Plan in a DM, none in a discussion. `projects`: in a DM, the projects a `#` mention can move it to. */
interface Props {
  conversationId: string;
  name: string;
  members: Agent[];
  isGroup: boolean;
  branch?: { name: string; worktreePath: string | null };
  mode?: ConversationMode;
  onMode?: (mode: ConversationMode) => void;
  /** A project planning channel: read-only, so the mode menu greys out Build. */
  planning?: boolean;
  projects?: WorkspaceInfo[];
}

/** The "@channel" row of the mention list: not a member, but it mentions all of them (the server expands it). */
export const CHANNEL_MENTION = { id: 'channel', name: 'channel', persona: 'Notify everyone in this channel' } as Agent;

/** A mention list while it's open: `@` agents or `#` projects, who matches, and how to put the chosen one in. */
type MentionState =
  | { kind: 'agent'; candidates: Agent[]; pick: (a: Agent) => void; from: number }
  | { kind: 'project'; candidates: WorkspaceInfo[]; pick: (w: WorkspaceInfo) => void; from: number };

const AGENT_KEY = new PluginKey('mention-agent');
const PROJECT_KEY = new PluginKey('mention-project');

type Format = { name: string; label: string; icon: Parameters<typeof Icon>[0]['name']; keys: string; active: string; run: (e: Editor) => boolean };

const chain = (e: Editor) => e.chain().focus();
const FORMATS: (Format | 'sep' | 'link')[] = [
  { name: 'Bold', label: 'Bold', icon: 'bold', keys: 'Mod-b', active: 'bold', run: (e) => chain(e).toggleBold().run() },
  { name: 'Italic', label: 'Italic', icon: 'italic', keys: 'Mod-i', active: 'italic', run: (e) => chain(e).toggleItalic().run() },
  { name: 'Strikethrough', label: 'Strikethrough', icon: 'strike', keys: 'Mod-Shift-x', active: 'strike', run: (e) => chain(e).toggleStrike().run() },
  'sep',
  'link',
  { name: 'Numbered list', label: 'Numbered list', icon: 'list-ol', keys: 'Mod-Shift-7', active: 'orderedList', run: (e) => chain(e).toggleOrderedList().run() },
  { name: 'Bulleted list', label: 'Bulleted list', icon: 'list-ul', keys: 'Mod-Shift-8', active: 'bulletList', run: (e) => chain(e).toggleBulletList().run() },
  'sep',
  { name: 'Quote', label: 'Quote', icon: 'quote', keys: 'Mod-Shift-9', active: 'blockquote', run: (e) => chain(e).toggleBlockquote().run() },
  { name: 'Code', label: 'Inline code', icon: 'code', keys: 'Mod-e', active: 'code', run: (e) => chain(e).toggleCode().run() },
  { name: 'Code block', label: 'Code block', icon: 'code-block', keys: 'Mod-Alt-Shift-c', active: 'codeBlock', run: (e) => chain(e).toggleCodeBlock().run() },
];
/** A caret right after a link isn't in it (typing there doesn't extend it), so the link box adds a new one there. */
function inLink(e: Editor): boolean {
  const { empty, $from } = e.state.selection;
  if (!empty) return e.isActive('link');
  const link = e.schema.marks.link;
  return !!($from.nodeBefore && link.isInSet($from.nodeBefore.marks) && $from.nodeAfter && link.isInSet($from.nodeAfter.marks));
}
const ACTIVE = [...FORMATS.flatMap((f) => (typeof f === 'object' ? [f.active] : [])), 'link'];

export default function Composer({ conversationId, name, members, isGroup, branch, mode, onMode, planning, projects }: Props) {
  const [mention, setMention] = useState<MentionState | null>(null);
  const [selected, setSelected] = useState(0);
  const [initialDraft] = useState(() => getComposerDraft(conversationId));
  const draft = useComposerDrafts((s) => s[conversationId]) ?? initialDraft;
  const { images, sending } = draft;
  const appliedContent = useRef(initialDraft.content);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const emojiBtn = useRef<HTMLButtonElement>(null);
  const { send, error } = useStore();
  // You can always send: a message sent while an agent works waits in the queue for its next turn (DMs and channels).
  const placeholder = isGroup ? `Message ${name} (use @ to mention an agent)` : projects ? `Message ${name} (use # to move to a project)` : `Message ${name}`;

  // The editor is made once; these refs let its key handlers and the mention list see the latest props and state.
  const latest = useRef({ members, isGroup, projects, placeholder, submit: () => {}, mention, selected, dismissedAt: -1 });
  latest.current = { ...latest.current, members, isGroup, projects, placeholder, mention, selected };

  const candidates = mention?.candidates ?? [];
  // Candidates can shrink under the highlight (a member removed meanwhile): keep it on a real row.
  const sel = Math.min(selected, Math.max(0, candidates.length - 1));

  const addImages = (files: File[]) => {
    for (const f of files.filter((f) => f.type.startsWith('image/'))) {
      toMessageDataUrl(f).then((url) => updateComposerDraft(conversationId, (current) => ({ ...current, images: [...current.images, url] })))
        .catch(() => { /* not a readable image */ });
    }
  };
  const removeImage = (index: number) => updateComposerDraft(conversationId, (current) => ({
    ...current, images: current.images.filter((_, i) => i !== index),
  }));

  /** One mention list (`@` agents, `#` projects): what matches the typed text, and the popover's keys. */
  const mentionList = <T,>(char: string, pluginKey: PluginKey, find: (q: string) => T[], open: (p: SuggestionProps<T>) => MentionState): Omit<SuggestionOptions<T>, 'editor'> => ({
    char, pluginKey,
    allowSpaces: true, // "@Code Rev" can still complete to "Code Reviewer"; "@Rev done" matches nobody and closes
    items: ({ query }) => find(query.toLowerCase()),
    render: () => {
      let shown: SuggestionProps<T> | null = null; // the list's latest state, for a refresh that lands after it
      const show = (p: SuggestionProps<T>) => {
        shown = p;
        const hidden = latest.current.dismissedAt === p.range.from || !p.items.length;
        setMention(hidden ? null : open(p));
      };
      return {
        onStart: (p) => {
          setSelected(0); show(p);
          // The projects are reloaded as the `#` list opens: when they land, the open list shows them (a folder gone missing).
          if (char === '#') void refreshProjects().then(() => { if (shown) show({ ...shown, items: find(shown.query.toLowerCase()) }); });
        },
        onUpdate: (p) => { setSelected(0); show(p); },
        onExit: () => { shown = null; setMention(null); latest.current.dismissedAt = -1; },
        onKeyDown: ({ event }) => {
          const { mention, selected } = latest.current;
          const n = mention?.candidates.length ?? 0;
          if (!mention || !n) return false;
          if (event.key === 'ArrowDown') { setSelected((s) => (Math.min(s, n - 1) + 1) % n); return true; }
          if (event.key === 'ArrowUp') { setSelected((s) => (Math.min(s, n - 1) - 1 + n) % n); return true; }
          if (event.key === 'Enter' || event.key === 'Tab') { pickAt(mention, Math.min(selected, n - 1)); return true; }
          if (event.key === 'Escape') { latest.current.dismissedAt = mention.from; setMention(null); return true; }
          return false;
        },
      };
    },
  });

  const editor = useEditor({
    content: initialDraft.content,
    onUpdate: ({ editor }) => {
      const content = editor.isEmpty ? null : editor.getJSON();
      appliedContent.current = content;
      updateComposerDraft(conversationId, (current) => ({ ...current, content }));
    },
    extensions: composerExtensions({
      placeholder: () => latest.current.placeholder,
      keys: { submit: () => latest.current.submit(), menuOpen: () => (latest.current.mention?.candidates.length ?? 0) > 0 },
      suggestions: [
        mentionList<Agent>('@', AGENT_KEY, (q) => {
          const { isGroup, members } = latest.current;
          if (!isGroup) return [];
          const found = members.filter((m) => m.name.toLowerCase().startsWith(q));
          return 'channel'.startsWith(q) ? [...found, CHANNEL_MENTION] : found;
        }, (p) => ({ kind: 'agent', candidates: p.items, from: p.range.from, pick: (a) => p.command({ id: a.id, label: a.name }) })),
        // A DM's `#project`: the server moves the DM there before the turn (stage 47).
        // From the store, not the prop: a refresh that just landed is there before the next render.
        mentionList<WorkspaceInfo>('#', PROJECT_KEY, (q) => (latest.current.projects ? useStore.getState().workspaces : [])
          .filter((w) => w.name.toLowerCase().startsWith(q) || slugOf(w.name).startsWith(q)),
        (p) => ({ kind: 'project', candidates: p.items, from: p.range.from, pick: (w) => p.command({ id: w.id, label: w.name }) })),
      ],
    }),
    editorProps: {
      attributes: { 'aria-label': 'Message', 'aria-multiline': 'true', role: 'textbox' },
      /** Cmd+V with an image on the clipboard (a screenshot, a copied image) attaches it; text pastes as usual. */
      handlePaste: (_view, e) => {
        const files = [...(e.clipboardData?.items ?? [])].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f);
        if (!files.length) return false;
        addImages(files);
        return true;
      },
    },
  });

  // A failed send can restore this draft even if the composer was remounted while it was in flight.
  useLayoutEffect(() => {
    if (editor && !editor.isDestroyed && appliedContent.current !== draft.content) {
      appliedContent.current = draft.content;
      editor.commands.setContent(draft.content, { emitUpdate: false });
    }
  }, [editor, draft.content]);

  // Toolbar state: which formats are on at the caret, and whether there's anything to send.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      active: Object.fromEntries(ACTIVE.map((a) => [a, e ? (a === 'link' ? inLink(e) : e.isActive(a)) : false])) as Record<string, boolean>,
      empty: e?.isEmpty ?? true,
    }),
  });

  const submit = async () => {
    const pending = getComposerDraft(conversationId);
    if (!editor || pending.sending) return;
    const attachments = pending.images;
    const t = toMarkdown(editor);
    if (!t && !attachments.length) return;
    const doc = editor.state.doc;
    const content = editor.isEmpty ? null : editor.getJSON();
    updateComposerDraft(conversationId, (current) => ({ ...current, images: attachments, sending: true }));
    try {
      // Fix a missing #project folder first. If the draft changed during that check, leave it ready to send again.
      if (latest.current.projects && mentionedProject(t, latest.current.projects)) {
        await refreshProjects();
        const ws = mentionedProject(t, useStore.getState().workspaces);
        if (ws && !(await fixFolderBeforeMove(ws))) return;
        if (editor.isDestroyed || useStore.getState().activeId !== conversationId || !editor.state.doc.eq(doc)
          || getComposerDraft(conversationId).images !== attachments) return;
      }
      editor.commands.clearContent(false);
      appliedContent.current = null;
      updateComposerDraft(conversationId, (current) => ({ ...current, content: null, images: [] }));
      if (!(await send(t, attachments, conversationId))) {
        // Restore the submitted draft ahead of anything typed while it was sending, in the same conversation.
        updateComposerDraft(conversationId, (current) => {
          const restored: JSONContent | null = content && current.content
            ? { type: 'doc', content: [...(content.content ?? []), ...(current.content.content ?? [])] }
            : content ?? current.content;
          return { ...current, content: restored, images: [...attachments, ...current.images] };
        });
      }
    } finally {
      updateComposerDraft(conversationId, (current) => ({ ...current, sending: false }));
    }
  };
  latest.current.submit = () => void submit();

  // A new placeholder (another conversation) only shows once the editor redraws.
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta('placeholder', placeholder)); }, [editor, placeholder]);

  /** Types `@` at the caret (with a space before it when needed) so the mention list opens straight away. */
  const startMention = () => {
    if (!editor) return;
    const { from } = editor.state.selection;
    const before = editor.state.doc.textBetween(Math.max(0, from - 1), from, '\n', ' ');
    latest.current.dismissedAt = -1;
    chain(editor).insertContent(from > 1 && before && !/\s/.test(before) ? ' @' : '@').run();
  };

  const insertEmoji = (emoji: string) => { setEmojiOpen(false); editor && chain(editor).insertContent(emoji).run(); };

  // A message's Reply and an agent menu's Mention put text here.
  useEffect(() => {
    if (!editor) return;
    composer.quote = (quoted) => {
      editor.commands.insertContentAt(0, quoteText(quoted), { contentType: 'markdown' });
      // Leave a line under the quote to type the reply on.
      const first = editor.state.doc.firstChild;
      if (editor.state.doc.childCount === 1 || editor.state.doc.child(1).type.name !== 'paragraph') editor.commands.insertContentAt(first!.nodeSize, { type: 'paragraph' });
      requestAnimationFrame(() => editor.commands.focus('end'));
    };
    composer.mention = (agentName) => {
      const agent = latest.current.members.find((m) => m.name === agentName);
      const text = editor.getText();
      const pre = text && !/\s$/.test(text) ? ' ' : '';
      editor.chain().focus('end').insertContent(pre).insertContent(agent
        ? [{ type: 'mention', attrs: { id: agent.id, label: agent.name } }, { type: 'text', text: ' ' }]
        : `@${agentName} `).run();
      requestAnimationFrame(() => editor.commands.focus('end'));
    };
    composer.focus = () => { editor.commands.focus('end'); };
    return () => { composer.quote = null; composer.mention = null; composer.focus = null; };
  }, [editor]);

  const empty = state?.empty ?? true;
  return (
    <div className="shrink-0 relative">
      {error && <div className="text-xs px-5 pb-1 text-danger">{error}</div>}
      {mention?.kind === 'project'
        ? <ProjectMentionPopover candidates={mention.candidates} selected={sel} onPick={(w) => mention.pick(w)} />
        : <MentionPopover candidates={mention?.kind === 'agent' ? mention.candidates : []} selected={sel} onPick={(a) => mention?.kind === 'agent' && mention.pick(a)} />}
      <div className="composer">
        <div className="composer-tools" role="toolbar" aria-label="Formatting">
          {FORMATS.map((f, i) => f === 'sep' ? <span key={i} className="composer-sep" /> : f === 'link' ? (
            <LinkButton key={i} editor={editor} active={!!state?.active.link} open={linkOpen} setOpen={setLinkOpen} />
          ) : (
            <IconButton key={i} type="button" data-tip={`${f.name} (${shortcutLabel(f.keys)})`} aria-label={f.label}
              aria-pressed={!!state?.active[f.active]} onMouseDown={(e) => e.preventDefault()} onClick={() => editor && f.run(editor)}>
              <Icon name={f.icon} size={14} />
            </IconButton>
          ))}
        </div>
        <EditorContent editor={editor} className="composer-input" />
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pb-2">
            {images.map((src, i) => (
              <div key={i} className="composer-thumb" onContextMenu={(e) => openMenuAt(e, imageMenu(src, `image-${i + 1}.png`, () => removeImage(i)))}>
                <img src={src} alt={`Pasted image ${i + 1}`} />
                <Button appearance="plain" type="button" aria-label={`Remove image ${i + 1}`} data-tip="Remove" onClick={() => removeImage(i)}>×</Button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-bar">
          <input ref={file} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addImages([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <IconButton className="composer-plus" data-tip="Attach an image" aria-label="Attach an image" onClick={() => file.current?.click()}><Icon name="plus" size={16} /></IconButton>
          <span className="relative inline-flex">
            <IconButton ref={emojiBtn} data-tip="Emoji" aria-label="Emoji" aria-haspopup="true" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((o) => !o)}><Icon name="smile" size={16} /></IconButton>
            {emojiOpen && <EmojiPicker anchor={emojiBtn} onPick={insertEmoji} onClose={() => setEmojiOpen(false)} />}
          </span>
          {isGroup && <IconButton data-tip="Mention" aria-label="Mention an agent" onMouseDown={(e) => e.preventDefault()} onClick={startMention}><Icon name="at" size={16} /></IconButton>}
          {branch && (
            <Pill className="framed ml-1" role="group" aria-label="Current branch" tabIndex={0}
              data-tip={`Branch: ${branch.name}${branch.worktreePath ? `\nWorktree: ${branch.worktreePath}` : ''}`}>
              <Icon name="branch" size={12} className="shrink-0" />
              <span className="shrink-0 font-bold">Branch</span>
              <span className="min-w-0 truncate font-mono">{branch.name}</span>
            </Pill>
          )}
          {mode && onMode && <ModeMenu value={mode} onChange={onMode} modes={modesFor(isGroup ? 'group' : 'direct')} dm={!isGroup} locked={lockedModesFor(!!planning)} planning={!!planning} />}
          <Button appearance="plain" className="send-btn" aria-label="Send" data-tip="Send" onClick={() => void submit()} disabled={sending || (empty && !images.length)}><Icon name="send" size={14} filled /></Button>
        </div>
      </div>
    </div>
  );
}

/** Picks row `i` of an open mention list, whichever kind it is. */
function pickAt(m: MentionState, i: number): void {
  if (m.kind === 'agent') m.pick(m.candidates[i]); else m.pick(m.candidates[i]);
}

/** The same slug the server makes from a name, so `#hello-minds` finds "Hello Minds". */
const slugOf = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The link button and its small address box. With text selected it links that text; otherwise it puts the address in
 *  as the text. Inside a link it edits that link's address, or removes it. */
function LinkButton({ editor, active, open, setOpen }: { editor: Editor | null; active: boolean; open: boolean; setOpen: (o: boolean) => void }) {
  const [href, setHref] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open, setOpen]);

  const toggle = () => {
    if (!editor) return;
    if (!open) setHref(active ? (editor.getAttributes('link').href as string) ?? '' : '');
    setOpen(!open);
  };
  // Back to the message, with the caret after the link, once the box has gone.
  const close = () => { setOpen(false); requestAnimationFrame(() => editor?.commands.focus()); };
  const apply = () => {
    const url = normalizeHref(href);
    if (!editor || !url) return close();
    const { empty } = editor.state.selection;
    if (active) chain(editor).extendMarkRange('link').setLink({ href: url }).run();
    else if (!empty) chain(editor).setLink({ href: url }).run();
    else chain(editor).insertContent([{ type: 'text', text: href.trim(), marks: [{ type: 'link', attrs: { href: url } }] }, { type: 'text', text: ' ' }]).run();
    editor.commands.setTextSelection(editor.state.selection.to);
    close();
  };
  const remove = () => { if (editor) chain(editor).extendMarkRange('link').unsetLink().run(); close(); };

  return (
    <span className="relative inline-flex" ref={box}>
      <IconButton type="button" data-tip="Link" aria-label="Link" aria-pressed={active} aria-haspopup="dialog" aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
        <Icon name="link" size={14} />
      </IconButton>
      {open && (
        <div className="link-box" role="dialog" aria-label="Add a link">
          <TextField appearance="inline" autoFocus type="text" value={href} placeholder="Paste or type a link" aria-label="Link address"
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } if (e.key === 'Escape') { e.preventDefault(); close(); } }} />
          {active && <Button compact type="button" onClick={remove}>Remove</Button>}
          <Button appearance="primary" compact type="button" disabled={!href.trim()} onClick={apply}>Save</Button>
        </div>
      )}
    </span>
  );
}

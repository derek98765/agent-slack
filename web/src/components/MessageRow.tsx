import { Button, Pill, TextArea } from './ui/Controls.tsx';
import { memo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { cleanupOf, firstChatRoster, planOf, questionOf, sameAgentName, sessionReviewOf, splitAttachments, taskOfferOf, type Agent } from 'shared';
import CleanupCard from './CleanupCard.tsx';
import SessionReviewCard from './SessionReviewCard.tsx';
import { formatTime, imagePaths, isSpoken, messageParts, splitRoutingLines, type GroupItem, type MessageGroup, type Part } from '../format.ts';
import { boldMentions } from '../mentions.ts';
import { useStore } from '../store.ts';
import { AgentAvatar, UserAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import WsTag from './WsTag.tsx';
import FileCards from './FileCards.tsx';
import { useViewer } from '../files.ts';
import ToolCallGroup from './ToolCallRow.tsx';
import QuestionCard from './QuestionCard.tsx';
import PlanCard from './PlanCard.tsx';
import PreviewCard from './PreviewCard.tsx';
import TaskOfferCard from './TaskOfferCard.tsx';
import MessageActions, { ReactionPill } from './MessageActions.tsx';
import { openMenuAt, type MenuSpec } from '../menu.tsx';
import { agentMenu, codeMenu, imageMenu, imageName, linkMenu, messageMenu, selectionIn } from '../menus.ts';
import { ProjectTeamCard, StarterTeamCard } from './GuidedSetup.tsx';

/** Images an agent made or mentioned (screenshots included): a file that cannot be served (deleted, out of reach) simply
 *  does not show. Clicking one opens the lightbox, with arrows between them. */
function AgentImages({ paths, conversationId }: { paths: string[]; conversationId: string }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const show = useViewer((s) => s.show);
  const shown = paths.filter((p) => !hidden.has(p)).map((p) => ({ path: p, src: `/api/local-image?conv=${encodeURIComponent(conversationId)}&path=${encodeURIComponent(p)}`, name: p.split('/').pop() ?? p }));
  if (!shown.length) return null;
  return <ImageStrip images={shown} onOpen={(i) => show({ kind: 'images', images: shown, index: i })} onError={(p) => setHidden((h) => new Set(h).add(p))} />;
}

/** Thumbnails of a fixed size: a landscape rectangle for a wide image, a square for a tall or square one. */
function ImageStrip({ images, onOpen, onError }: { images: { path: string; src: string; name: string }[]; onOpen: (i: number) => void; onError?: (path: string) => void }) {
  const [wide, setWide] = useState<Set<string>>(new Set());
  return (
    <div className="msg-images">
      {images.map((img, i) => (
        <Button appearance="plain" key={img.path} className="msg-image" onClick={() => onOpen(i)} data-tip={img.path} aria-label={`Open ${img.name}`}>
          <img src={img.src} alt={img.name} className={wide.has(img.path) ? 'wide' : ''} onError={() => onError?.(img.path)}
            onLoad={(e) => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w > h) setWide((s) => new Set(s).add(img.path)); }} />
        </Button>
      ))}
    </div>
  );
}

/** A brief the app posted when a task card moved: its first line as a card, the rest (what the PM read) behind a toggle. */
function TaskBrief({ text, memberNames }: { text: string; memberNames: string[] }) {
  const [open, setOpen] = useState(false);
  const conv = useStore((s) => s.conversations.find((c) => c.id === s.activeId));
  const openTask = useStore((s) => s.openTask);
  const [first, ...rest] = text.split('\n');
  const m = /^Moved to ([^:]+): (.*)$/.exec(first);
  return (
    <div className="task-brief">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <Pill className="framed">{m ? `Moved to ${m[1]}` : 'Task'}</Pill>
        <span className="font-black min-w-0">{m ? m[2] : first}</span>
        {conv?.taskId && conv.workspaceId && <Button appearance="plain" className="task-link text-ui" onClick={() => void openTask(conv.taskId!, conv.workspaceId!)}>Open task</Button>}
        {rest.join('').trim() && <Button appearance="link" className="quiet text-xs ml-auto text-ink-muted" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide brief' : 'Show brief'}</Button>}
      </div>
      {open && <div className="mt-2 text-ui"><Markdown text={rest.join('\n').trim()} memberNames={memberNames} /></div>}
    </div>
  );
}

/** A PM question for the user: a card that says "Waiting for you" with a reply box until the user posts anything in the
 *  conversation after it. The reply is an ordinary message, so it goes to the PM (or whoever it @mentions). */
function AskCard({ text, waiting, memberNames }: { text: string; waiting: boolean; memberNames: string[] }) {
  const send = useStore((s) => s.send);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const submit = async () => {
    const t = reply.trim();
    if (!t || sending) return;
    setSending(true);
    if (await send(t)) setReply('');
    setSending(false);
  };
  return (
    <div className={`ask-card ${waiting ? '' : 'answered'}`}>
      <div className="qc-meta">
        <span>Question for you</span>
        <Pill className={`${waiting ? 'accent' : ''}`}>{waiting ? 'Waiting for you' : <><Icon name="check" size={11} />Answered</>}</Pill>
      </div>
      <Markdown text={text} memberNames={memberNames} />
      {waiting && (
        <div className="ask-reply">
          <TextArea appearance="inline" rows={1} value={reply} placeholder="Reply…" aria-label="Reply to the question" onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }} />
          <Button appearance="primary" compact disabled={!reply.trim() || sending} onClick={() => void submit()}>Reply</Button>
        </div>
      )}
    </div>
  );
}

/** An orchestrator's assignments, one compact row per agent (a 📢: it announces the task, then the agent's
 *  face and name); any other line (who does what, said to the user first) as a short message of its own. */
export function RoutingLines({ text, memberNames }: { text: string; memberNames: string[] }) {
  const agents = useStore((s) => s.agents);
  return (
    <div className="space-y-1">
      {splitRoutingLines(text, memberNames).map((l, i) =>
        'to' in l ? (
          <div key={i} className="route-chip">
            <div className="route-chip-head">
              <span className="route-chip-icon" aria-hidden>📢</span>
              <AgentAvatar agent={agents.find((a) => sameAgentName(a.name, l.to))} size={32} badge={false} className="msg-avatar route-chip-face" />
              <b>{l.to}</b>
            </div>
            <div className="route-chip-task"><InlineMarkdown text={l.task} /></div>
          </div>
        ) : 'then' in l ? (
          <div key={i} className="text-2xs uppercase tracking-wide pl-1 text-ink-muted">then</div>
        ) : (
          <div key={i} className="pb-2"><InlineMarkdown text={l.text} /></div>
        ),
      )}
    </div>
  );
}

// Made once: a new list each render would make react-markdown build its pipeline anew.
const REMARK = [remarkGfm];
const HIGHLIGHT = [rehypeHighlight];
const NO_PLUGINS: never[] = [];
const INLINE = { p: ({ children }: { children?: React.ReactNode }) => <>{children}</> };
/** A fenced or indented code block. Only text with one gets the highlighter, which loads every language it knows each time it runs. */
const CODE_BLOCK = /```|~~~|^(?: {4}|\t)\S/m;

/** One line of markdown (bold, code, links) without a wrapping paragraph, for routing chips and their notes. */
const InlineMarkdown = memo(function InlineMarkdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={REMARK} components={INLINE}>{text}</ReactMarkdown>;
});

/** Parsed again only when its text or the names it bolds change: a chat re-renders while agents stream. */
const Markdown = memo(function Markdown({ text, memberNames }: { text: string; memberNames: string[] }) {
  const me = useStore((s) => s.profile.displayName);
  return <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={CODE_BLOCK.test(text) ? HIGHLIGHT : NO_PLUGINS}>{boldMentions(text, [...memberNames, me, 'channel'])}</ReactMarkdown>;
}, (a, b) => a.text === b.text && sameList(a.memberNames, b.memberNames));

function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((x, i) => x === b[i]);
}

function PartView({ part, memberNames }: { part: Part; memberNames: string[] }) {
  if (part.kind === 'tools') return <ToolCallGroup calls={part.calls} steps={part.steps} />;
  // A progress update (stage 38): the plan reads as the agent's own text; a step done is one line with a check.
  if (part.kind === 'update' && part.update === 'done') {
    return <div className="update-done"><Icon name="check-circle" size={13} /><span><InlineMarkdown text={part.text} /></span></div>;
  }
  if (part.kind === 'update') return <div className="update-plan"><Markdown text={part.text} memberNames={memberNames} /></div>;
  return <Markdown text={part.text} memberNames={memberNames} />;
}

interface Props {
  group: MessageGroup; item: GroupItem; first: boolean; agent?: Agent; highlighted: boolean; memberNames?: string[];
  /** For a PM question: nothing from the user has come after it yet. */
  waiting?: boolean;
  /** For a question with options or a plan: the card is pinned above the message box, so this copy only shows a preview. */
  pinned?: boolean;
  /** Another message of the same sender follows right under it, in the same group. */
  continues?: boolean;
  teamSetupId?: string;
  starterMembers?: Agent[];
  activeTeamProposalId?: string;
  chosenProjectTeam?: string[];
  onActivity?: (button: HTMLButtonElement) => void;
  /** Addresses of the pages a preview card in this chat opens (stage 58). */
  previewed?: ReadonlySet<string>;
  /** In a DM, the project this reply ran in (id null: No project), shown next to the agent's name (stage 47). */
  project?: { id: string | null };
}

/** The project a DM reply ran in, after its name: the project's 16px logo and name, or "No project". */
function ReplyProject({ id }: { id: string | null }) {
  // A project's tag is the shared one (nothing for a project removed since); No project has no logo, so a folder.
  if (id) return <WsTag id={id} className="msg-project" />;
  return <span className="ws-tag msg-project"><Icon name="folder" size={13} /><span>No project</span></span>;
}

/** One message as rows: a reply is one row per paragraph (tool calls between them), plain text like Slack's, with its
 *  sentences spaced as separate short messages; only the live thinking / typing indicator is a bubble. Name and time go on the first row of the group, the cost and the
 *  user's 👍 or 💩 on the last row of the message. */
function MessageRow({ group, item, first, agent, highlighted, memberNames = [], waiting = false, pinned = false, onActivity, project, teamSetupId, starterMembers, activeTeamProposalId, chosenProjectTeam, continues, previewed }: Props) {
  const profile = useStore((s) => s.profile);
  const openAgent = useStore((s) => s.openAgent);
  const activeId = useStore((s) => s.activeId);
  const cwd = useStore((s) => (s.activeId ? s.targets[s.activeId]?.cwd ?? null : null));
  const conversations = useStore((s) => s.conversations);
  const wrap = useRef<HTMLDivElement>(null);
  const mine = group.sender === 'user';
  const name = mine ? profile.displayName : agent?.name ?? 'Agent';
  const cost = item.costUsd != null ? <span className="msg-time">${item.costUsd.toFixed(3)}</span> : null;
  const attached = mine ? splitAttachments(item.text || item.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n\n')) : null;
  // A question with options (or a plan): what the agent wrote around it, then the card (a Claude question or plan
  // has no text of its own).
  const question = questionOf(item);
  const plan = planOf(item);
  const cleanup = cleanupOf(item);
  const review = sessionReviewOf(item);
  const task = taskOfferOf(item);
  const preview = item.blocks.find((block) => block.type === 'preview');
  const qParts = question || plan || review || task ? messageParts(item.blocks) : [];
  const messageId = item.messageId ?? item.id; // a later piece of a split reply acts on the whole message
  const isLive = item.liveText !== undefined;
  const conv = conversations.find((c) => c.id === activeId);
  const inChannel = conv?.kind === 'group';
  const roster = !mine && !isLive ? firstChatRoster(item.text) : null;
  const proposedTeam = group.sender === 'agent' && !isLive ? item.blocks.find((block) => block.type === 'team_proposal') : undefined;
  const messageRows: Part[] = proposedTeam ? [{ kind: 'text', key: 'team', text: '' }] : attached
    ? [{ kind: 'text', key: 'all', text: attached.text }]
    : question || plan || review || task ? (qParts.length ? qParts : [{ kind: 'text', key: 'question', text: '' }])
    : item.kind === 'routing' || item.kind === 'ask'
      ? [{ kind: 'text', key: 'all', text: item.text || item.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n\n') }]
      // In a channel the chat is for what agents say: their first reply to a request, results, questions. Steps done and
      // tool calls stay in their activity and Team view, and so does the Manager's plan: it says who does what itself.
      : messageParts(item.blocks, item.liveText, !item.cont).filter((part) => !inChannel || part.kind === 'text' || (isSpoken(part) && group.agentId !== conv?.orchestratorId));
  const parts = roster?.suggested
    ? messageRows.filter((part) => part.kind !== 'text' || part.text !== roster.question)
    : messageRows;
  if (!parts.length && preview) parts.push({ kind: 'text', key: 'preview', text: '' });
  if (!parts.length) return null;
  // A paragraph of the message above it sits right under it; a short message of its own gets a message's space (stage 57).
  const joins = (i: number) => { const part = parts[i]; return !roster && isSpoken(part) && !!part.joined && isSpoken(parts[i - 1]); };
  const teamList = roster && !roster.suggested && <ul className="first-chat-team" role="list">
    {roster.agents.map(({ name, role }) => {
      const teammate = conversations.find((dm) => dm.kind === 'direct' && dm.members[0] && sameAgentName(dm.members[0].name, name))?.members[0];
      return <li key={name}>
        <AgentAvatar agent={teammate} size={29} badge={false} />
        <div><strong>{name}</strong><div className="text-ui text-ink-muted">{role}</div></div>
      </li>;
    })}
  </ul>;
  const shownText = attached ? attached.text : item.text || item.blocks.map((b) => (b.type === 'text' ? b.text : '')).filter(Boolean).join('\n\n');
  const msgItems = (selection: string): MenuSpec => (isLive ? [] : messageMenu(shownText, selection));
  const members = conv?.members ?? [];
  const actsOn = !isLive && conv ? { conversationId: conv.id, messageId, readOnly: !!conv.archivedAt } : null;

  /** Right-click: a link, an image, a code block or an @mention gets its own menu; anything else the message's. */
  const onContextMenu = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const selection = selectionIn(wrap.current);
    const link = t.closest('a[href]') as HTMLAnchorElement | null;
    const img = t.closest('img') as HTMLImageElement | null;
    const pre = t.closest('pre');
    const strong = t.closest('strong');
    const mentioned = strong?.textContent?.startsWith('@') ? members.find((m) => `@${m.name}` === strong.textContent) : undefined;
    if (img) return openMenuAt(e, imageMenu(img.currentSrc || img.src, imageName(img.currentSrc || img.src)));
    if (selection) return openMenuAt(e, msgItems(selection));
    if (link) return openMenuAt(e, [...linkMenu(link.getAttribute('href') ?? link.href), 'sep', ...msgItems('')]);
    if (pre) return openMenuAt(e, [...codeMenu(pre.innerText), 'sep', ...msgItems('')]);
    if (mentioned) return openMenuAt(e, agentMenu(mentioned));
    openMenuAt(e, msgItems(''));
  };

  return (
    <div id={`msg-${item.id}`} ref={wrap} className={`msg-wrap${highlighted ? ' highlight' : ''}`} onContextMenu={onContextMenu}>
      {parts.map((part, i) => {
        const head = first && i === 0;
        const last = i === parts.length - 1;
        const next = joins(i + 1) ? ' text-followed' : (last ? continues : isSpoken(part) && isSpoken(parts[i + 1])) ? ' msg-followed' : '';
        return (
          <div key={part.key} className={`msg-row${head ? '' : ' cont'}${joins(i) ? ' text-continuation' : ''}${next}`}>
            {head
              ? (mine ? <UserAvatar profile={profile} /> : agent
                ? <Button appearance="plain" className="self-start" onClick={() => openAgent(agent.id)} onContextMenu={(e) => openMenuAt(e, agentMenu(agent))} data-tip={`View ${agent.name}'s page`} aria-label={`View ${agent.name}'s page`}><AgentAvatar agent={agent} /></Button>
                : <AgentAvatar agent={agent} />)
              : <div className="hover-time">{i === 0 ? formatTime(item.createdAt) : ''}</div>}
            <div className="msg-body">
              {head && (
                <div className="font-black leading-tight mb-0.5">
                  {!mine && agent ? <Button appearance="plain" className="agent-link font-black" onClick={() => openAgent(agent.id)} onContextMenu={(e) => openMenuAt(e, agentMenu(agent))}>{name}</Button> : name}
                  {project && <ReplyProject id={project.id} />}
                  <span className="msg-time">{formatTime(item.createdAt)}</span>
                  {last && cost}
                </div>
              )}
              {proposedTeam
                ? <ProjectTeamCard proposal={proposedTeam} messageId={messageId} picked={chosenProjectTeam}
                    conversationId={messageId === activeTeamProposalId && !conv?.archivedAt ? conv?.id : undefined} />
                : item.kind === 'routing'
                ? <RoutingLines text={item.text} memberNames={memberNames} />
                : item.kind === 'ask' && !question && !plan && !review
                  ? <AskCard text={item.text} waiting={waiting} memberNames={memberNames} />
                  : item.kind === 'task'
                    ? <TaskBrief text={item.text} memberNames={memberNames} />
                    : roster && part.kind === 'text' && part.text === roster.markdown
                      ? (roster.suggested ? <StarterTeamCard agents={roster.agents} conversationId={teamSetupId} starterMembers={starterMembers} /> : teamList)
                      : <PartView part={part} memberNames={memberNames} />}
              {last && question && <QuestionCard messageId={item.id} block={question} preview={pinned} />}
              {last && plan && <PlanCard messageId={item.id} block={plan} preview={pinned} />}
              {last && task && conv && <TaskOfferCard messageId={messageId} block={task} conv={conv} />}
              {last && preview && <PreviewCard messageId={messageId} block={preview} />}
              {last && cleanup &&<CleanupCard messageId={messageId} block={cleanup} />}
              {last && review && <SessionReviewCard messageId={messageId} review={review} />}
              {last && attached && attached.images.length > 0 && (() => {
                const imgs = attached.images.map((p) => ({ path: p, src: `/api/uploads/${p.split('/').pop()}`, name: 'Attached image' }));
                return <ImageStrip images={imgs} onOpen={(i) => useViewer.getState().show({ kind: 'images', images: imgs, index: i })} />;
              })()}
              {last && !mine && activeId && item.liveText === undefined && (
                <>
                  <AgentImages paths={imagePaths(item.blocks, cwd)} conversationId={activeId} />
                  {/* A suggested task only names the files it would change. A page with a preview card opens from that one. */}
                  {!task && <FileCards blocks={item.blocks} cwd={cwd} conversationId={activeId} pages={previewed} />}
                </>
              )}
              {last && actsOn && item.reaction && !item.more && <ReactionPill {...actsOn} reaction={item.reaction} />}
              {!head && last && cost}
            </div>
          </div>
        );
      })}
      {actsOn && <MessageActions {...actsOn} reaction={item.reaction ?? null} text={shownText} selection={() => selectionIn(wrap.current)} onActivity={onActivity} />}
    </div>
  );
}

/** The chat rebuilds its groups and items on every render (`groupMessages`), so they are compared by what a row reads.
 *  A prop with no rule here must be the same value: a new prop is safe until it gets one. */
const SAME: { [K in keyof Props]?: (a: Props[K], b: Props[K]) => boolean } = {
  group: (a, b) => a.sender === b.sender && a.agentId === b.agentId,
  item: (a, b) => a === b || (a.id === b.id && a.kind === b.kind && a.text === b.text && sameList(a.blocks, b.blocks)
    && a.createdAt === b.createdAt && a.costUsd === b.costUsd && a.liveText === b.liveText && a.reaction === b.reaction
    && a.messageId === b.messageId && a.cont === b.cont && a.more === b.more),
  memberNames: sameList,
  starterMembers: sameList,
  chosenProjectTeam: sameList,
  previewed: (a, b) => a === b || (!!a && !!b && a.size === b.size && [...a].every((path) => b.has(path))),
  project: (a, b) => a?.id === b?.id && !a === !b,
};

function sameRowProps(a: Props, b: Props): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Props)[]);
  for (const key of keys) {
    const same = SAME[key] as ((x: unknown, y: unknown) => boolean) | undefined;
    if (!(same ? same(a[key], b[key]) : Object.is(a[key], b[key]))) return false;
  }
  return true;
}

/** Only a row whose message changed renders again while agents stream. */
export default memo(MessageRow, sameRowProps);

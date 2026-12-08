import { useEffect, useRef, type KeyboardEvent } from 'react';
import { USAGE_PERIODS, type UsageOverview } from 'shared';
import { Button, Tabs } from './ui/Controls.tsx';
import { useStore } from '../store.ts';
import { useUsage } from '../usage.ts';
import { SettingsGroup } from './SettingsModal.tsx';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import WsTag from './WsTag.tsx';

const ROWS = 10;
const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);
const replies = (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'}`;

/** Weekly, Monthly or All time. A radio group: Tab reaches the picked one, the arrow keys, Home and End pick another. */
function PeriodSwitch() {
  const period = useUsage((s) => s.period);
  const setPeriod = useUsage((s) => s.setPeriod);
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const at = USAGE_PERIODS.findIndex((p) => p.id === period), n = USAGE_PERIODS.length;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at + n - 1) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setPeriod(USAGE_PERIODS[to].id);
    group.current?.querySelectorAll('button')[to].focus();
  };
  return (
    <Tabs appearance="segmented" ref={group} className="shrink-0" role="radiogroup" aria-label="Period" onKeyDown={onKeyDown}>
      {USAGE_PERIODS.map((p) => (
        <Button appearance="plain" key={p.id} type="button" role="radio" aria-checked={period === p.id} tabIndex={period === p.id ? 0 : -1} onClick={() => setPeriod(p.id)}>{p.label}</Button>
      ))}
    </Tabs>
  );
}

/** The Usage section of Account settings (every project, `workspaceId` null) or of a project's settings: what the agents'
 *  replies cost over a period, how many there were and how many tasks were finished, then where the money went. Only the
 *  latest period counts; while another one loads, the figures on show keep saying what they cover. */
export default function UsageStats({ workspaceId = null }: { workspaceId?: string | null }) {
  const period = useUsage((s) => s.period);
  const scope = useUsage((s) => s.scope);
  const loaded = useUsage((s) => s.stats);
  const failed = useUsage((s) => s.statsFailed);
  const workspace = useStore((s) => (workspaceId ? s.workspaces.find((w) => w.id === workspaceId) : undefined));
  useEffect(() => { useUsage.getState().setScope(workspaceId); }, [workspaceId]);
  // Another scope's figures are never shown here, not even for a moment.
  const stats = scope === workspaceId ? loaded : null;
  const shown = USAGE_PERIODS.find((p) => p.id === (stats?.period ?? period))!;
  const help = workspaceId
    ? `What the agents’ replies cost in ${workspace?.name ?? 'this project'}: its channels, and the DM replies that ran in it. Tasks finished on its board.`
    : 'What the agents’ replies cost in every project and DM, how many there were, and how many tasks were finished.';
  return (
    <div className="usage" aria-busy={!failed && stats?.period !== period}>
      <SettingsGroup label="Usage" help={help}>
        <div className="usage-period">
          <PeriodSwitch />
          <span className="text-ui text-ink-muted" role="status">{shown.covers}</span>
        </div>
        {stats ? <Figures stats={stats} />
          : failed ? <p className="usage-empty" role="alert">Couldn't load the usage.<Button appearance="link" onClick={() => void useUsage.getState().loadStats()}>Try again</Button></p>
          : <SkelBox label="Loading usage…"><div className="usage-figures" aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="usage-figure"><Skeleton h={12} w={54} /><Skeleton h={20} w={65} className="mt-2" /><Skeleton h={11} w={81} className="mt-2" /></div>)}</div></SkelBox>}
      </SettingsGroup>
      {stats && (
        <SettingsGroup label="Cost by channel" help={workspaceId ? 'The costliest first. DM replies that ran here are one row.' : 'The costliest first. Every DM together is one row.'}>
          <ByChannel stats={stats} covers={shown.covers} scoped={!!workspaceId} />
        </SettingsGroup>
      )}
    </div>
  );
}

function Figures({ stats }: { stats: UsageOverview }) {
  const cells = [
    { label: 'Cost', value: usd(stats.usd), sub: stats.usd ? `${usd(stats.usd / stats.replies)} per reply` : 'nothing spent' },
    { label: 'Replies', value: stats.replies, sub: 'from agents' },
    { label: 'Tasks finished', value: stats.finishedTasks, sub: 'moved to Done' },
  ];
  return (
    <div className="usage-figures">
      {cells.map((c) => (
        <div key={c.label} className="usage-figure">
          <span className="usage-figure-label">{c.label}</span>
          <span className="usage-figure-num">{c.value}</span>
          <span className="usage-figure-sub">{c.sub}</span>
        </div>
      ))}
    </div>
  );
}

function ByChannel({ stats, covers, scoped }: { stats: UsageOverview; covers: string; scoped: boolean }) {
  const openConversation = useStore((s) => s.openConversation);
  const closePanel = useStore((s) => s.closePanel);
  const closeAccount = useStore((s) => s.closeAccount);
  // Opening a channel leaves the settings for it.
  const open = (id: string) => { closePanel(); closeAccount(); void openConversation(id); };
  // The DMs are one row among the channels.
  const places: (Partial<UsageOverview['channels'][number]> & { usd: number; replies: number })[] =
    [...stats.channels, ...(stats.direct.replies ? [stats.direct] : [])].sort((a, b) => b.usd - a.usd || b.replies - a.replies);
  const max = places[0]?.usd ?? 0;
  if (!places.length) return <p className="usage-empty">{stats.period === 'all' ? 'No replies yet.' : `No replies in the ${covers.toLowerCase()}.`}</p>;
  return (
    <>
      <ul className="cost-list">
        {places.slice(0, ROWS).map((c) => (
          <li key={c.conversationId ?? 'direct'} className="cost-row" data-tip={`${c.title ? `#${c.title}` : 'Direct messages'}: $${c.usd.toFixed(4)} over ${replies(c.replies)}`}>
            <span className="min-w-0">
              {c.conversationId
                ? <Button appearance="link" className="quiet block max-w-full truncate text-left text-sm" onClick={() => open(c.conversationId!)}>#{c.title}{c.archived && <span className="text-ink-muted font-normal"> · archived</span>}</Button>
                : <span className="block truncate text-sm">Direct messages</span>}
              {!scoped && <WsTag id={c.workspaceId} />}
            </span>
            <div className="cost-track"><div className="cost-bar" style={{ width: `${c.usd ? Math.max(2, (c.usd / max) * 100) : 0}%` }} /></div>
            <span className="text-sm font-bold tabular-nums text-right">{usd(c.usd)}</span>
            <span className="text-xs tabular-nums text-right text-ink-muted">{replies(c.replies)}</span>
          </li>
        ))}
      </ul>
      {places.length > ROWS && <p className="text-xs text-ink-muted pt-2">and {places.length - ROWS} more</p>}
    </>
  );
}

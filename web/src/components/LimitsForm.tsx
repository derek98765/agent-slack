import { Button, Card, Pill, TextField } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { adminOf, DISCUSS_ROUNDS_MAX, ENGINES, isDiscussionChannel, type ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';
import { AgentAvatar } from './Avatar.tsx';
import { ask } from '../dialog.tsx';

const slugOf = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'channel';

/** Per-conversation settings. Channels get their branch (a discussion has none, and can be made a task), who
 *  orchestrates (always the admin), the agent-to-agent turn cap and the discussion rounds; every conversation gets the
 *  cost cap. The mode is switched from the composer, not here. */
export default function LimitsForm({ conv }: { conv: ConversationWithMembers }) {
  const updateLimits = useStore((s) => s.updateLimits);
  const spent = useStore((s) => (s.messages[conv.id] ?? []).reduce((sum, m) => sum + (m.costUsd ?? 0), 0));
  const [turns, setTurns] = useState(String(conv.maxAgentTurns));
  const [cost, setCost] = useState(conv.maxCostUsd?.toString() ?? '');
  const [branch, setBranch] = useState(conv.branch ?? '');
  const [rounds, setRounds] = useState(String(conv.discussRounds));
  const ws = useStore((s) => s.workspaces.find((w) => w.id === conv.workspaceId));
  const target = useStore((s) => s.targets[conv.id]);
  // A change from another tab (or from Members) updates the fields the user hasn't touched here; their own edits stay.
  const shown = {
    turns: String(conv.maxAgentTurns), cost: conv.maxCostUsd?.toString() ?? '', branch: conv.branch ?? '',
    rounds: String(conv.discussRounds),
  };
  const seen = useRef(shown);
  useEffect(() => {
    const prev = seen.current;
    setTurns((v) => (v === prev.turns ? shown.turns : v));
    setCost((v) => (v === prev.cost ? shown.cost : v));
    setBranch((v) => (v === prev.branch ? shown.branch : v));
    setRounds((v) => (v === prev.rounds ? shown.rounds : v));
    seen.current = shown;
  }, [shown.turns, shown.cost, shown.branch, shown.rounds]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const talk = isDiscussionChannel(conv);
  const admin = adminOf(conv.members);
  const [making, setMaking] = useState(false);
  const hasBranchSettings = conv.kind === 'group' && !conv.isMain && !talk;
  const branchChanged = hasBranchSettings && (branch.trim() || null) !== conv.branch;
  const dirty = turns !== String(conv.maxAgentTurns) || cost !== (conv.maxCostUsd?.toString() ?? '')
    || branchChanged || rounds !== String(conv.discussRounds);
  const makeTask = async () => {
    setMaking(true); setError(null);
    try { await api.makeTask(conv.id); await useStore.getState().refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setMaking(false); }
  };

  /** An error to show, '' if the user backed out of the branch change, or null to go ahead. */
  const check = async (): Promise<string | null> => {
    const budget = parseBudget(cost);
    if ('error' in budget) return budget.error.replace('Max budget', 'Max cost');
    const n = Number(turns.trim());
    if (conv.kind === 'group' && (!Number.isInteger(n) || n < 0 || n > 100)) return 'Max agent-to-agent turns must be a whole number from 0 to 100';
    const r = Number(rounds.trim());
    if (conv.kind === 'group' && (!Number.isInteger(r) || r < 1 || r > DISCUSS_ROUNDS_MAX)) return `Discussion rounds must be a whole number from 1 to ${DISCUSS_ROUNDS_MAX}`;
    if (branchChanged && !(await ask({ title: 'Change the branch?', confirmLabel: 'Change branch', body: 'The agents move to another worktree and start fresh Claude sessions (they re-read the channel history).' }))) return '';
    return null;
  };
  const persist = async () => {
    const budget = parseBudget(cost) as { value: number | null };
    await updateLimits(conv.id, conv.kind === 'group'
      ? {
        maxAgentTurns: Number(turns.trim()), maxCostUsd: budget.value, discussRounds: Number(rounds.trim()),
        ...(branchChanged ? { branch: branch.trim() || null } : {}),
      }
      : { maxCostUsd: budget.value });
  };
  const grouped = useSaver(`limits-${conv.id}`, { dirty, check, save: persist });

  const save = async () => {
    setError(null); setStatus('');
    const problem = await check();
    if (problem !== null) { if (problem) setError(problem); return; }
    setSaving(true);
    try { await persist(); setStatus('Saved'); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const billingNote = [
    ...[...new Set(conv.members.map((m) => ENGINES[m.engine]).filter((f) => f.billing))].map((f) => `${f.short} agents bill ${f.billing} and aren't counted.`),
    ...(conv.members.some((m) => m.engine === 'minds') ? ['Minds use their own cognition and aren\'t counted.'] : []),
  ].join(' ');

  return (
    <>
      {conv.kind === 'group' && talk && (
        <Card appearance="details">
          <div className="details-card-title">{conv.workspaceId ? 'Branch' : 'Project'}</div>
          {conv.workspaceId ? (
            <>
              <div className="text-ui text-ink-muted">This is a discussion: it has no task card and no branch, so agents talk here but don't work on the code.</div>
              <div className="mt-3"><Button disabled={making || !!conv.archivedAt} onClick={() => void makeTask()}>{making ? 'Making it a task…' : 'Make this a task'}</Button></div>
            </>
          ) : (
            <div className="text-ui text-ink-muted">This channel has no project: no folder, branch or task card. Agents talk here in their own empty folder.</div>
          )}
        </Card>
      )}
      {hasBranchSettings && (
        <Card appearance="details">
          <div className="details-card-title">Branch</div>
          {ws?.isGit && (
            <label className="details-field">
              <span className="details-label">Branch in {ws.name}</span>
              <TextField className="mono" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder={`chat/${slugOf(conv.title)}`} aria-label="Branch" spellCheck={false} />
              <span className="hint">Agents work here, never on {ws.branch === 'master' ? 'master' : 'main'}. Leave blank for <code>chat/{slugOf(conv.title)}</code>.</span>
              {target?.mode === 'worktree' && (target.warning
                ? <span className="hint text-danger">{target.warning}</span>
                : <span className="hint mono truncate" data-tip={target.cwd}>Worktree: {target.cwd}</span>)}
            </label>
          )}
          {ws?.missing && <div className="text-ui text-danger wrap-any">The folder of <b>{ws.name}</b> ({ws.path}) was moved or deleted.</div>}
          {ws && !ws.isGit && !ws.missing && <div className="text-ui text-ink-muted"><b className="text-ink">{ws.name}</b> is not a git repo, so agents work straight in <code>{ws.path}</code>.</div>}
          {!ws && <div className="text-ui text-danger">This channel's project no longer exists; agents run in the fallback folder.</div>}
        </Card>
      )}
      {conv.kind === 'group' && (
        <Card appearance="details">
          <div className="details-card-title">Agents</div>
          <div className="details-field">
            <span className="details-label">Orchestrator</span>
            {admin ? (
              <span className="flex items-center gap-2 text-ui"><AgentAvatar agent={admin} size={20} /><b>{admin.name}</b><Pill className="orchestrator">Manager · Orchestrator</Pill></span>
            ) : <span className="text-ui text-danger">There is no Manager in this channel.</span>}
            <span className="hint">The Manager is in every channel and answers messages that don't @mention anyone. To change who, right-click an agent and pick Set as Manager.</span>
          </div>
          <div className="details-grid">
            <label className="details-field">
              <span className="details-label">Discussion rounds</span>
              <TextField value={rounds} onChange={(e) => setRounds(e.target.value)} inputMode="numeric" aria-label="Discussion rounds" />
              <span className="hint">Turns each agent takes in Discuss mode, 1–{DISCUSS_ROUNDS_MAX}.</span>
            </label>
            <label className="details-field">
              <span className="details-label">Max turns per message</span>
              <TextField value={turns} onChange={(e) => setTurns(e.target.value)} inputMode="numeric" aria-label="Max turns per message" />
              <span className="hint">Agent-to-agent replies in Work mode.</span>
            </label>
          </div>
        </Card>
      )}
      <Card appearance="details">
        <div className="details-card-title">
          <span>Cost</span>
          <Pill className="num">${spent.toFixed(2)} spent</Pill>
        </div>
        <label className="details-field">
          <span className="details-label">Cost cap (USD)</span>
          <TextField className="details-short" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="No cap" aria-label="Cost cap (USD)" />
          <span className="hint">Agents stop when this conversation reaches it.{billingNote ? ` ${billingNote}` : ''}</span>
        </label>
        {error && <div className="text-xs text-danger mt-3">{error}</div>}
        {!grouped && (
          <div className="flex gap-2 justify-end items-center mt-4">
            <span className="text-xs mr-auto text-ink-muted">{status}</span>
            <Button appearance="primary" onClick={() => void save()} disabled={saving}>Save</Button>
          </div>
        )}
      </Card>
    </>
  );
}

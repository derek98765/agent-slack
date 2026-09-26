import { useEffect, useRef, useState } from 'react';
import { DISCUSS_ROUNDS_MAX, type ConversationMode, type ConversationWithMembers } from 'shared';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';
import { avatarText } from './Avatar.tsx';
import ModeSwitch, { MODE_HINTS } from './ModeSwitch.tsx';

const slugOf = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'channel';

/** Per-conversation settings. Channels get their branch, mode, orchestrator, the agent-to-agent turn cap and the
 *  discussion rounds; every conversation gets the cost cap. */
export default function LimitsForm({ conv }: { conv: ConversationWithMembers }) {
  const updateLimits = useStore((s) => s.updateLimits);
  const spent = useStore((s) => (s.messages[conv.id] ?? []).reduce((sum, m) => sum + (m.costUsd ?? 0), 0));
  const [turns, setTurns] = useState(String(conv.maxAgentTurns));
  const [cost, setCost] = useState(conv.maxCostUsd?.toString() ?? '');
  const [orchestrator, setOrchestrator] = useState(conv.orchestratorId ?? '');
  const [branch, setBranch] = useState(conv.branch ?? '');
  const [mode, setMode] = useState<ConversationMode>(conv.mode);
  const [rounds, setRounds] = useState(String(conv.discussRounds));
  const ws = useStore((s) => s.workspaces.find((w) => w.id === conv.workspaceId));
  const target = useStore((s) => s.targets[conv.id]);
  // A change from another tab (or from Members) updates the fields the user hasn't touched here; their own edits stay.
  const shown = {
    turns: String(conv.maxAgentTurns), cost: conv.maxCostUsd?.toString() ?? '', orchestrator: conv.orchestratorId ?? '', branch: conv.branch ?? '',
    mode: conv.mode, rounds: String(conv.discussRounds),
  };
  const seen = useRef(shown);
  useEffect(() => {
    const prev = seen.current;
    setTurns((v) => (v === prev.turns ? shown.turns : v));
    setCost((v) => (v === prev.cost ? shown.cost : v));
    setOrchestrator((v) => (v === prev.orchestrator ? shown.orchestrator : v));
    setBranch((v) => (v === prev.branch ? shown.branch : v));
    setMode((v) => (v === prev.mode ? shown.mode : v));
    setRounds((v) => (v === prev.rounds ? shown.rounds : v));
    seen.current = shown;
  }, [shown.turns, shown.cost, shown.orchestrator, shown.branch, shown.mode, shown.rounds]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const branchChanged = conv.kind === 'group' && (branch.trim() || null) !== conv.branch;
  const dirty = turns !== String(conv.maxAgentTurns) || cost !== (conv.maxCostUsd?.toString() ?? '')
    || orchestrator !== (conv.orchestratorId ?? '') || branchChanged || mode !== conv.mode || rounds !== String(conv.discussRounds);

  /** An error to show, '' if the user backed out of the branch change, or null to go ahead. */
  const check = (): string | null => {
    const budget = parseBudget(cost);
    if ('error' in budget) return budget.error.replace('Max budget', 'Max cost');
    const n = Number(turns.trim());
    if (conv.kind === 'group' && (!Number.isInteger(n) || n < 0 || n > 100)) return 'Max agent-to-agent turns must be a whole number from 0 to 100';
    const r = Number(rounds.trim());
    if (conv.kind === 'group' && (!Number.isInteger(r) || r < 1 || r > DISCUSS_ROUNDS_MAX)) return `Discussion rounds must be a whole number from 1 to ${DISCUSS_ROUNDS_MAX}`;
    if (branchChanged && !confirm('Changing the branch moves the agents to another worktree and starts fresh Claude sessions (they re-read the channel history). Continue?')) return '';
    return null;
  };
  const persist = async () => {
    const budget = parseBudget(cost) as { value: number | null };
    await updateLimits(conv.id, conv.kind === 'group'
      ? {
        maxAgentTurns: Number(turns.trim()), maxCostUsd: budget.value, orchestratorId: orchestrator || null, discussRounds: Number(rounds.trim()),
        ...(mode !== conv.mode ? { mode } : {}), ...(branchChanged ? { branch: branch.trim() || null } : {}),
      }
      : { maxCostUsd: budget.value });
  };
  const grouped = useSaver(`limits-${conv.id}`, { dirty, check, save: persist });

  const save = async () => {
    setError(null); setStatus('');
    const problem = check();
    if (problem !== null) { if (problem) setError(problem); return; }
    setSaving(true);
    try { await persist(); setStatus('Saved'); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-5 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[14px] font-black">{conv.kind === 'group' ? 'Branch, mode, orchestrator and limits' : 'Limits'}</div>
      {conv.kind === 'group' && ws && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>
          {ws.isGit ? <>Branch in <b>{ws.name}</b> (blank = <code>chat/{slugOf(conv.title)}</code>; never {ws.branch === 'master' ? 'master' : 'main'})</> : <>Workspace <b>{ws.name}</b> is not a git repo: agents work in <code>{ws.path}</code></>}
          {ws.isGit && <input className="field font-mono text-[14px]" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder={`chat/${slugOf(conv.title)}`} aria-label="Branch" spellCheck={false} />}
          {ws.isGit && target?.mode === 'worktree' && <span className="block mt-1 font-mono text-[12px] truncate" title={target.cwd}>{target.warning ? <span style={{ color: '#E01E5A' }}>{target.warning}</span> : `worktree: ${target.cwd}`}</span>}
        </label>
      )}
      {conv.kind === 'group' && !ws && (
        <div className="text-xs" style={{ color: '#E01E5A' }}>This channel's workspace no longer exists; agents run in the fallback folder.</div>
      )}
      {conv.kind === 'group' && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Orchestrator (handles messages with no @mention)
          <select className="field" value={orchestrator} onChange={(e) => setOrchestrator(e.target.value)} aria-label="Orchestrator">
            <option value="">None</option>
            {conv.members.filter((m) => m.engine === 'claude').map((m) => <option key={m.id} value={m.id}>{`${avatarText(m)} ${m.name}`.trim()}</option>)}
          </select></label>
      )}
      {conv.kind === 'group' && (
        <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          <div className="mb-1">Mode (applies from the next message)</div>
          <ModeSwitch small value={mode} onChange={setMode} />
          <span className="block mt-1">{MODE_HINTS[mode]}</span>
        </div>
      )}
      {conv.kind === 'group' && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Discussion rounds: how many times each agent speaks in Discuss mode (1 to {DISCUSS_ROUNDS_MAX})
          <input className="field" value={rounds} onChange={(e) => setRounds(e.target.value)} inputMode="numeric" aria-label="Discussion rounds" /></label>
      )}
      {conv.kind === 'group' && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Max agent-to-agent turns per message (Work mode)
          <input className="field" value={turns} onChange={(e) => setTurns(e.target.value)} inputMode="numeric" /></label>
      )}
      <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Max cost USD for this conversation (blank = none{conv.members.some((m) => m.engine === 'codex') ? '; Codex agents bill your ChatGPT plan and are not counted' : ''}{conv.members.some((m) => m.engine === 'minds') ? '; Minds use their own cognition and are not counted' : ''})
        <input className="field" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /></label>
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>Spent so far: ${spent.toFixed(3)}</div>
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
      {!grouped && (
        <div className="flex gap-2 justify-end items-center">
          <span className="text-xs mr-auto" style={{ color: 'var(--ink-muted)' }}>{status}</span>
          <button onClick={() => void save()} disabled={saving} className="btn primary">Save</button>
        </div>
      )}
    </div>
  );
}

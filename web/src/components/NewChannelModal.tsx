import { Button, Card, IconButton, Pill, Tabs, TextField } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { Agent } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import Icon from './Icon.tsx';
import { SkelAvatarRow } from './Skeleton.tsx';

export type ChannelKind = 'work' | 'discuss';

/** What each kind of channel is, for the choice's hint. */
export const KIND_HINTS: Record<ChannelKind, string> = {
  work: 'A work channel gets a task card (in In progress) and a branch. The admin hands your messages to the agents, who do the work.',
  discuss: 'A discussion has no card and no branch: the agents take turns giving their view, then the admin sums up. You can make it a task later.',
};

/** The Work channel / Discussion choice: in the new channel modal and the team modal. */
export function ChannelKindSwitch({ value, onChange }: { value: ChannelKind; onChange: (k: ChannelKind) => void }) {
  return (
    <Tabs appearance="segmented" role="group" aria-label="Kind of channel">
      {(['work', 'discuss'] as const).map((k) => (
        <Button appearance="plain" key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} data-tip={KIND_HINTS[k]}>
          {k === 'work' ? 'Work channel' : 'Discussion'}
        </Button>
      ))}
    </Tabs>
  );
}

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'channel';

/** A new channel, laid out like the Details modal: a grey body with a white card per section (Channel, Agents) and a
 *  footer that stays put while the body scrolls. The Channel card picks a work channel (a task card and a branch) or a
 *  discussion. Agents are picked like the Members modal's search results: each row has `+ Add`, which turns into a
 *  pressed `✓ Added` (click again to take it out). The admin is always in, as orchestrator, and isn't in the list. */
export default function NewChannelModal() {
  const { closePanel, createChannel, workspaces, selectedWorkspaceId } = useStore();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const [branch, setBranch] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<ChannelKind>('work');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [admin, setAdmin] = useState<Agent | null>(null);
  useEffect(() => {
    api.agents().then((all) => { setAgents(all.filter((a) => !a.admin)); setAdmin(all.find((a) => a.admin) ?? null); setReady(true); })
      .catch((e) => { setReady(true); setError(String(e)); });
  }, []);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const q = query.trim().toLowerCase();
  const shown = q ? agents.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q)) : agents;
  const ok = title.trim().length > 0 && picked.size >= 1;
  const submit = async () => {
    if (!ok || saving) return;
    setSaving(true); setError(null);
    try { await createChannel(title.trim(), [...picked], kind === 'work' ? branch.trim() || null : null, kind); closePanel(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };
  const need = !title.trim() ? 'Name the channel' : picked.size < 1 ? 'Add at least 1 agent' : null;

  return (
    <Modal label="Create a channel" onClose={closePanel} busy={saving} className="w-[640px] h-[min(90vh,820px)]">
      <ModalHead title="Create a channel" onClose={closePanel} className="px-6 pt-6 pb-5 border-b border-line" />
      <form className="flex-1 min-h-0 flex flex-col" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="flex-1 min-h-0 overflow-y-auto details-body">
          <div className="details-stack">
            <Card appearance="details" as="section">
              <div className="details-card-title">Channel</div>
              {ws && (
                <div className="new-channel-ws">
                  <WorkspaceAvatar ws={ws} size={20} />
                  <span className="font-bold text-ink shrink-0">{ws.name}</span>
                  <span className="truncate font-mono text-xs text-ink-muted" data-tip={ws.path ?? undefined}>{ws.path ?? 'Folder not set on this laptop'}</span>
                </div>
              )}
              <label className="details-field">
                <span className="details-label">Name</span>
                <span className="search-field form">
                  <Icon name="hash" size={16} />
                  <TextField appearance="inline" placeholder="e.g. launch" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Channel name" autoFocus spellCheck={false} />
                </span>
              </label>
              <div className="details-field">
                <span className="details-label">Kind</span>
                <ChannelKindSwitch value={kind} onChange={setKind} />
                <span className="hint">{KIND_HINTS[kind]}</span>
              </div>
              {ws?.isGit && kind === 'work' && (
                <label className="details-field">
                  <span className="details-label">Branch</span>
                  <TextField className="mono" placeholder={`chat/${slug(title)}`} value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch" spellCheck={false} />
                  <span className="hint">
                    Every agent here works in one worktree on this branch, never on {ws.branch === 'main' || ws.branch === 'master' ? ws.branch : 'main'}. Leave it blank for a branch named after the channel, created when the first agent replies.
                  </span>
                </label>
              )}
            </Card>

            <Card appearance="details" as="section" aria-label="Agents">
              <div className="details-card-title">
                <span>Agents</span>
                <Pill className={`${picked.size >= 1 ? 'accent' : ''}`}>{picked.size} added</Pill>
              </div>
              <label className="search-field mb-4">
                <Icon name="search" size={15} />
                <TextField appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents" aria-label="Search agents"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
                {query && <IconButton type="button" onClick={() => setQuery('')} aria-label="Clear search" data-tip="Clear search"><Icon name="x" size={14} /></IconButton>}
              </label>
              <ul className="space-y-4">
                {admin && !q && (
                  <li className="member-item">
                    <AgentAvatar agent={admin} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="font-black text-sm leading-tight flex items-center gap-2">
                        <span className="truncate">{admin.name}</span><Pill className="orchestrator">Admin · Orchestrator</Pill>
                      </div>
                      <div className="text-xs truncate text-ink-muted">Joins every channel and hands your messages to the agents.</div>
                    </div>
                    <span className="btn small member-pick" aria-disabled="true" data-tip="The admin is in every channel"><Icon name="check" size={14} />Always in</span>
                  </li>
                )}
                {shown.map((a) => {
                  const on = picked.has(a.id);
                  return (
                    <li key={a.id} className="member-item">
                      <AgentAvatar agent={a} size={40} />
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-sm leading-tight truncate">{a.name}</div>
                        <div className="text-xs truncate text-ink-muted">{a.description || a.persona.split('\n')[0]}</div>
                      </div>
                      <Button compact type="button" className="member-pick" aria-pressed={on} onClick={() => toggle(a.id)}
                        aria-label={on ? `Remove ${a.name}` : `Add ${a.name}`} data-tip={on ? 'Click to remove' : undefined}>
                        <Icon name={on ? 'check' : 'plus'} size={14} />{on ? 'Added' : 'Add'}
                      </Button>
                    </li>
                  );
                })}
                {!ready && [0, 1, 2, 3].map((i) => <li key={i} aria-hidden><SkelAvatarRow size={40} lines={2} seed={i} /></li>)}
                {ready && q && shown.length === 0 && <li className="text-ui text-ink-muted">No agents match “{query.trim()}”.</li>}
                {ready && !q && agents.length < 1 && <li className="text-ui text-ink-muted">Create an agent first: a channel needs at least one besides the admin.</li>}
              </ul>
            </Card>

          </div>
        </div>
        <div className="flex items-center gap-2 px-6 py-4 shrink-0 border-t border-line">
          {error
            ? <span className="text-ui mr-auto min-w-0 text-danger" role="alert">{error}</span>
            : <span className="text-ui mr-auto min-w-0 text-ink-muted">{need}</span>}
          <Button type="button" onClick={closePanel} disabled={saving}>Cancel</Button>
          <Button appearance="primary" type="submit" disabled={!ok || saving}>{saving ? 'Creating…' : 'Create channel'}</Button>
        </div>
      </form>
    </Modal>
  );
}

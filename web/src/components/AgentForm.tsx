import ProviderLogo from './ProviderLogo.tsx';
import { useEffect, useRef, useState } from 'react';
import { AGENT_ENGINES, ASSISTANT_ID, ENGINES, LANGUAGE_PRESETS, engineStatus, sandboxOptions, REPLY_LENGTHS, TONE_PRESETS, type Agent, type AgentEngine, type AgentTemplate, type CodexSandbox, type EnginesInfo, type ReplyLength } from 'shared';
import { api, type AgentBody } from '../api.ts';
import { toSquareDataUrl } from '../image.ts';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';
import { AgentAvatar } from './Avatar.tsx';

/** The coding CLIs whose probe sits in EnginesInfo under their own name. */
type CliEngine = 'codex' | 'gemini' | 'grok';
/** What else each coding CLI picks up from this Mac, under the engine switch. */
const CLI_READS: Partial<Record<AgentEngine, React.ReactNode>> = {
  codex: <>It also reads your <code>~/.codex/config.toml</code> and the repo's AGENTS.md.</>,
  gemini: <>It also reads your <code>~/.gemini/settings.json</code> (MCP servers, extensions) and the repo's GEMINI.md files.</>,
  grok: <>It also reads your <code>~/.grok/config.toml</code>, your <code>~/.claude</code> instructions, skills and MCP servers, and the repo's AGENTS.md and CLAUDE.md.</>,
};

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const SAME = '';
const CUSTOM = '__custom';
const LENGTH_HINT: Record<ReplyLength, string> = {
  concise: 'A few sentences, only what you need.',
  medium: 'Enough detail to be useful, no padding.',
  long: 'Thorough: reasoning, edge cases, examples.',
};

/** A select with presets plus "Custom…": maps a stored value to (choice, custom text) and back. */
function splitPreset(value: string | null, presets: string[]): { choice: string; custom: string } {
  if (!value) return { choice: SAME, custom: '' };
  const hit = presets.find((p) => p.toLowerCase() === value.toLowerCase());
  return hit ? { choice: hit, custom: '' } : { choice: CUSTOM, custom: value };
}
const joinPreset = (choice: string, custom: string): string | null => (choice === CUSTOM ? custom.trim() || null : choice || null);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="agent-section">
      <h3>{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Edits `agent`, or makes a new one, starting from `template` when one was picked. */
export default function AgentForm({ agent, template, onCancel, cancelLabel = 'Cancel', onTyped }: {
  agent?: Agent; template?: AgentTemplate; onCancel?: () => void; cancelLabel?: string;
  /** New agent only: told whether the user has typed or picked anything since the form opened. */
  onTyped?: (typed: boolean) => void;
}) {
  const { closePanel, refresh, select } = useStore();
  const orchestrates = useStore((s) => !!agent && (agent.id === 'pm' || s.conversations.some((c) => c.orchestratorId === agent.id)));
  // The Assistant's app tools are Claude tools.
  const isAssistant = agent?.id === ASSISTANT_ID;
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  useEffect(() => { api.engines().then(setEngines).catch(() => setEngines(null)); }, []);
  const toneIds = TONE_PRESETS.map((t) => t.id);
  const src = agent ?? template;
  const lang0 = splitPreset(src?.language ?? null, [...LANGUAGE_PRESETS]);
  const tone0 = splitPreset(src?.tone ?? null, toneIds);
  const [f, setF] = useState({
    name: src?.name ?? '', avatar: src?.avatar ?? '', description: src?.description ?? '', persona: src?.persona ?? '', model: src?.model ?? '',
    language: lang0.choice, languageCustom: lang0.custom, tone: tone0.choice, toneCustom: tone0.custom,
    replyLength: src?.replyLength ?? ('medium' as ReplyLength),
    askPatterns: (src?.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']).join('\n'),
    disallowedTools: (src?.disallowedTools ?? []).join('\n'), maxBudgetUsd: src?.maxBudgetUsd?.toString() ?? '',
    engine: src?.engine ?? ('claude' as AgentEngine), sandbox: src?.sandbox ?? ('workspace-write' as CodexSandbox), networkAccess: src?.networkAccess ?? false,
    mindId: agent?.mindId ?? '',
  });
  const minds = engines?.minds;
  // A template whose engine this Mac lacks (a CLI, or Minds) starts on Claude, with Claude's default model.
  const [fellBack, setFellBack] = useState(false);
  const facts = ENGINES[f.engine];
  const cli = facts.sandbox ? engines?.[f.engine as CliEngine] : undefined;
  useEffect(() => {
    if (agent || !engines || f.engine === 'claude') return;
    if (engineStatus(engines, f.engine).available) return;
    setF((cur) => ({ ...cur, engine: 'claude', model: '' }));
    setFellBack(true);
  }, [engines]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The Mind picked by default when switching to Minds: the first one that's turned on. */
  const firstMind = () => (minds?.minds.find((m) => m.isEnabled) ?? minds?.minds[0])?.mindId ?? '';
  const mind = minds?.minds.find((m) => m.mindId === f.mindId);
  const [saved, setSaved] = useState(f); // what's on disk, to tell whether there's anything to save
  const [upload, setUpload] = useState<string | null>(null); // a picked image, sent after the agent is saved
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // Text the user typed (not the engine fallback above), so a template pick can ask before replacing it.
  const typed = !!upload || (['name', 'avatar', 'description', 'persona', 'languageCustom', 'toneCustom', 'maxBudgetUsd', 'askPatterns', 'disallowedTools'] as const)
    .some((k) => f[k] !== saved[k]);
  useEffect(() => { onTyped?.(typed); }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    if (!picked.type.startsWith('image/')) { setError('Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    try { setUpload(await toSquareDataUrl(picked)); setError(null); }
    catch { setError('That image could not be read. Try a PNG or JPEG.'); }
  };
  const setTextAvatar = (avatar: string) => { setUpload(null); setF({ ...f, avatar }); };

  /** An error to show, or null when the form can be saved. */
  const validate = (): string | null => {
    if (!f.name.trim()) return 'The agent needs a name.';
    const budget = parseBudget(f.maxBudgetUsd);
    if ('error' in budget) return budget.error;
    if (f.language === CUSTOM && !f.languageCustom.trim()) return 'Type a language, or pick one from the list.';
    if (f.tone === CUSTOM && !f.toneCustom.trim()) return 'Describe the tone, or pick one from the list.';
    if (f.engine === 'minds' && !f.mindId) return 'Pick which Mind this agent is.';
    return null;
  };
  const body = (): AgentBody => ({
    name: f.name, description: f.description, persona: f.persona, model: f.model || null,
    ...(upload ? {} : { avatar: f.avatar }),
    language: joinPreset(f.language, f.languageCustom), replyLength: f.replyLength, tone: joinPreset(f.tone, f.toneCustom),
    askPatterns: lines(f.askPatterns), disallowedTools: lines(f.disallowedTools), maxBudgetUsd: (parseBudget(f.maxBudgetUsd) as { value: number | null }).value,
    engine: f.engine, sandbox: f.sandbox, networkAccess: f.networkAccess,
    ...(f.engine === 'minds' ? { mindId: f.mindId || null } : {}),
  });
  /** Edit mode: writes the agent (and a picked image), then refreshes. Throws on failure. */
  const saveEdit = async (a: Agent) => {
    const b = body();
    const out = upload ? await api.uploadAgentAvatar(a.id, upload).then(() => api.updateAgent(a.id, b)) : await api.updateAgent(a.id, b);
    const next = { ...f, avatar: out.avatar };
    setF(next); setSaved(next); setUpload(null);
    await refresh();
  };
  const grouped = useSaver(`agent-${agent?.id ?? 'new'}`, {
    dirty: !!agent && (!!upload || JSON.stringify(f) !== JSON.stringify(saved)),
    check: validate,
    save: () => (agent ? saveEdit(agent) : Promise.resolve()),
  });

  const submit = async () => {
    setError(null); setStatus('');
    const problem = validate();
    if (problem) { setError(problem); return; }
    setSaving(true);
    try {
      if (agent) {
        await saveEdit(agent);
        setStatus('Saved');
      } else {
        const { agent: created, conversation } = await api.createAgent(body());
        // The agent exists either way; a failed upload is reported but doesn't undo the create.
        if (upload) await api.uploadAgentAvatar(created.id, upload).catch((e) => alert(`The agent was created, but its image could not be saved: ${e instanceof Error ? e.message : String(e)}`));
        // Once created, a failed refresh must not leave the form open inviting a second, duplicate create.
        closePanel();
        await refresh().catch(() => { /* the agents.changed event refreshes other tabs; this one shows it on the next load */ });
        await select(conversation.id).catch(() => {});
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const face = { id: agent?.id ?? 'new', name: f.name || '?', avatar: f.avatar, updatedAt: agent?.updatedAt ?? '' };
  const isImage = !!upload || f.avatar.startsWith('file:');
  const emoji = isImage ? '' : f.avatar;

  return (
    <div className="agent-form">
      <Section title="Identity">
        <div className="flex gap-3 items-start">
          <AgentAvatar agent={face} size={64} preview={upload} />
          <div className="flex-1 min-w-0 space-y-2">
            <label className="block text-ui font-bold">Name
              <input className="field mt-1" value={f.name} onChange={set('name')} autoFocus={!agent} /></label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn small" onClick={() => file.current?.click()}>Upload image…</button>
              <button type="button" className="btn small" onClick={() => setTextAvatar('')} aria-pressed={!isImage && !f.avatar} title="The first letter of the name on a color">Initial</button>
              <input className="field emoji-field" value={emoji} placeholder="🙂" aria-label="Emoji avatar" maxLength={16}
                onChange={(e) => setTextAvatar(e.target.value.trim())} />
            </div>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        <label className="block text-ui font-bold">Description
          <input className="field mt-1" placeholder="One line, e.g. “QA: tests features, finds bugs”" value={f.description} onChange={set('description')} />
          <span className="hint">The orchestrator assigns work by this line.</span></label>
        <div>
          <div className="text-ui font-bold" id="engine">Runs on</div>
          <div className="seg mt-1" role="group" aria-labelledby="engine">
            {/* Minds are only added from the Import tab; an agent that already is a Mind keeps the option. */}
            {AGENT_ENGINES.filter((e) => ENGINES[e].pickable || agent?.engine === e).map((e) => {
              const status = engineStatus(engines, e);
              const missing = !!engines && !status.available;
              const blocked = f.engine !== e && ((orchestrates && !ENGINES[e].orchestrate) || (isAssistant && !ENGINES[e].assistant) || missing);
              const why = isAssistant ? 'The Assistant runs on Claude.' : orchestrates && !ENGINES[e].orchestrate ? 'Orchestrators run on Claude.'
                : [status.reason, ENGINES[e].install && !status.version ? `Install: ${ENGINES[e].install}` : null].filter(Boolean).join(' ');
              return (
                <button key={e} type="button" aria-pressed={f.engine === e} disabled={blocked} title={blocked ? why : undefined}
                  // The model names differ per engine, so a switch starts from that engine's default.
                  onClick={() => {
                    if (f.engine === e) return;
                    setF({ ...f, engine: e, model: e === agent?.engine ? agent.model ?? '' : '', mindId: e === 'minds' ? f.mindId || firstMind() : f.mindId });
                  }}>
                  <ProviderLogo engine={e} size={16} />{ENGINES[e].label}
                </button>
              );
            })}
          </div>
          <span className="hint">
            {facts.sandbox
              ? <>Replies come straight from the {facts.short} CLI{cli?.version ? ` (${cli.version})` : ''}. {CLI_READS[f.engine]}</>
              : f.engine === 'minds'
              ? <>One of your Minds on HelloMinds, reached through the minds CLI{minds?.version ? ` (${minds.version})` : ''}. It joins chats to discuss, advise, research and write; it can't see or change this project's files.</>
              : isAssistant ? 'The Assistant runs on Claude: its app tools need it.'
              : orchestrates ? 'This agent orchestrates a channel, so it stays on Claude.'
              : fellBack && src ? `This template runs on ${ENGINES[src.engine].short}, which isn't available here (${engineStatus(engines, src.engine).reason ?? 'not installed'}), so it starts on Claude.`
              : 'A Claude Code session with your ~/.claude settings.'}
          </span>
        </div>
        {f.engine === 'minds' ? (
          <label className="block text-ui font-bold">Mind
            <select className="field mt-1" value={f.mindId} onChange={set('mindId')}>
              {!mind && <option value={f.mindId}>{f.mindId ? 'A Mind not on your account' : 'Pick a Mind…'}</option>}
              {minds?.minds.map((m) => <option key={m.mindId} value={m.mindId}>{`${m.name}${m.model ? ` · ${m.model}` : ''}${m.isEnabled ? '' : ' (turned off)'}`}</option>)}
            </select>
            <span className={`hint${mind && !mind.isEnabled ? ' text-danger' : ''}`}>
              {mind && !mind.isEnabled ? 'This Mind is turned off on HelloMinds, so it won\'t reply until you turn it on there.'
                : agent?.engine === 'minds' && agent.mindId && f.mindId !== agent.mindId ? 'Switching the Mind starts new conversations with it; it reads the chat history again.'
                : 'The Mind keeps its own personality. It is told its role here (the description) and the style below.'}
            </span></label>
        ) : (
        <label className="block text-ui font-bold">Persona
          <textarea className="field mt-1" rows={5} placeholder="Who this agent is and how it works" value={f.persona} onChange={set('persona')} /></label>
        )}
      </Section>

      <Section title="Style">
        <div>
          <label className="block text-ui font-bold">Language
            <select className="field mt-1" value={f.language} onChange={set('language')}>
              <option value={SAME}>Same as the user</option>
              {LANGUAGE_PRESETS.map((l) => <option key={l} value={l}>{l}</option>)}
              <option value={CUSTOM}>Custom…</option>
            </select></label>
          {f.language === CUSTOM && <input className="field mt-2" placeholder="e.g. Portuguese (Brazil)" value={f.languageCustom} onChange={set('languageCustom')} aria-label="Custom language" maxLength={60} />}
        </div>
        <div>
          <div className="text-ui font-bold" id="reply-length">Reply length</div>
          <div className="seg mt-1" role="group" aria-labelledby="reply-length">
            {REPLY_LENGTHS.map((l) => (
              <button key={l} type="button" aria-pressed={f.replyLength === l} onClick={() => setF({ ...f, replyLength: l })}>{l[0].toUpperCase() + l.slice(1)}</button>
            ))}
          </div>
          <span className="hint">{LENGTH_HINT[f.replyLength]}</span>
        </div>
        <div>
          <label className="block text-ui font-bold">Tone
            <select className="field mt-1" value={f.tone} onChange={set('tone')}>
              <option value={SAME}>No preference</option>
              {TONE_PRESETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              <option value={CUSTOM}>Custom…</option>
            </select></label>
          {f.tone === CUSTOM && <textarea className="field mt-2" rows={2} placeholder="e.g. Dry British humor, never uses exclamation marks" value={f.toneCustom} onChange={set('toneCustom')} aria-label="Custom tone" maxLength={300} />}
        </div>
        <p className="hint">Applies to conversation. Routing lines, code and commit messages keep their own format.</p>
      </Section>

      {f.engine === 'minds' ? (
      <Section title="Permissions">
        <p className="hint">A Mind runs on HelloMinds, not on this Mac: it gets no working folder, no commands and no file access here, so nothing needs approval. It can use its own skills and apps on HelloMinds.</p>
      </Section>
      ) : facts.sandbox ? (
      <Section title="Permissions">
        <label className="block text-ui font-bold">Sandbox
          <select className="field mt-1" value={f.sandbox} onChange={set('sandbox')}>
            {sandboxOptions(f.engine).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <span className={`hint${f.sandbox === 'danger-full-access' ? ' text-danger' : ''}`}>
            {sandboxOptions(f.engine).find((x) => x.id === f.sandbox)?.hint} {facts.short} never stops to ask; this is its guardrail.
          </span></label>
        {facts.networkToggle && f.sandbox === 'workspace-write' && (
          <label className="flex items-start gap-2 text-ui font-bold">
            <input type="checkbox" className="mt-0.5" checked={f.networkAccess} onChange={(e) => setF({ ...f, networkAccess: e.target.checked })} />
            <span>Network access<span className="hint">Needed for git push, package installs and web requests.</span></span>
          </label>
        )}
      </Section>
      ) : (
      <Section title="Permissions">
        <label className="block text-ui font-bold">Ask before running
          <textarea className="field mono mt-1" rows={2} value={f.askPatterns} onChange={set('askPatterns')} spellCheck={false} />
          <span className="hint">One pattern per line, like <code>Bash(rm *)</code>. A match pauses for your approval.</span></label>
        <label className="block text-ui font-bold">Disallowed tools
          <textarea className="field mono mt-1" rows={2} value={f.disallowedTools} onChange={set('disallowedTools')} spellCheck={false} />
          <span className="hint">One per line, like <code>WebSearch</code>.</span></label>
      </Section>
      )}

      {f.engine === 'minds' ? (
      <Section title="Model">
        <p className="text-ui"><span className="font-bold">Model:</span> {mind?.model ?? 'set on HelloMinds'}</p>
        <p className="hint">Each Mind's model is set on HelloMinds. Its replies use the Mind's cognition balance, so no $ limit applies.</p>
      </Section>
      ) : facts.sandbox ? (
      <Section title="Model">
        <label className="block text-ui font-bold">Model
          <input className="field mt-1" placeholder={facts.defaultModel} value={f.model} onChange={set('model')} list={`${f.engine}-models`} spellCheck={false} />
          <datalist id={`${f.engine}-models`}>{cli?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
          <span className="hint">Any {facts.provider} model {facts.short} supports. Usage is billed to {cli?.authMode === 'api-key' ? `your ${facts.provider} API key` : facts.billing}, so no $ limit applies.</span></label>
      </Section>
      ) : (
      <Section title="Model & budget">
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-ui font-bold">Model
            <input className="field mt-1" placeholder="Default" value={f.model} onChange={set('model')} />
            <span className="hint">e.g. sonnet, opus</span></label>
          <label className="block text-ui font-bold">Max $ per turn
            <input className="field mt-1" placeholder="No limit" value={f.maxBudgetUsd} onChange={set('maxBudgetUsd')} inputMode="decimal" /></label>
        </div>
      </Section>
      )}

      <p className="hint break-all">
        {agent
          ? <>Stored in <code>data/agents/{agent.id}/AGENT.md</code>. Edit it there with any editor; changes apply on the next reply.</>
          : <>Where it works is decided per conversation: a channel's branch in its workspace, or for a direct chat the selected workspace (changeable in the agent's settings).</>}
      </p>
      {error && <div className="text-ui text-danger" role="alert">{error}</div>}
      {!grouped && <div className="form-actions flex gap-2 justify-end items-center">
        <span className="text-ui mr-auto text-ink-muted" role="status">{status}</span>
        {onCancel && <button onClick={onCancel} className="btn">{cancelLabel}</button>}
        <button onClick={() => void submit()} disabled={saving || !f.name.trim()} className="btn primary">{saving ? 'Saving…' : agent ? 'Save' : 'Create'}</button>
      </div>}
    </div>
  );
}

import { ContextTip } from './TipCard.tsx';
import { Button, IconButton, Tabs, TextArea, TextField, Card } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { AnimatePresence } from 'motion/react';
import { createPortal } from 'react-dom';
import ProviderLogo from './ProviderLogo.tsx';
import { useEffect, useId, useRef, useState } from 'react';
import { AGENT_ENGINES, CLAUDE_MODELS, ENGINE_FIELDS, PORTRAIT_AVATAR, ENGINES, LANGUAGE_PRESETS, CODEX_EFFORTS, CODEX_MODEL_FAMILIES, effortOptions, engineStatus, latestCodexModel, sandboxOptions, REPLY_LENGTHS, TONE_PRESETS, type Agent, type AgentEngine, type AgentTemplate, type CliModel, type CodexEffort, type CodexSandbox, type EnginesInfo, type ReplyLength } from 'shared';
import { api, ReplyingError, type AgentBody } from '../api.ts';
import { toSquareDataUrl } from '../image.ts';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';
import { roleOf } from '../agentsPage.ts';
import { AgentAvatar } from './Avatar.tsx';
import { NONE_PORTRAIT_URL, portraitUrl } from '../portraits.ts';
import Icon from './Icon.tsx';
import Modal from './Modal.tsx';
import Select from './Select.tsx';
import SkillsField from './SkillsField.tsx';
import SwitchNotice from './SwitchNotice.tsx';
import { choose, errText, tell } from '../dialog.tsx';
import { switchQuestion } from '../engineSwitch.ts';

/** The coding CLIs whose probe sits in EnginesInfo under their own name. */
type CliEngine = Exclude<AgentEngine, 'claude' | 'minds'>;
/** What else each coding CLI picks up from this Mac, under the engine switch. */
const CLI_READS: Partial<Record<AgentEngine, React.ReactNode>> = {
  codex: <>It also reads your <code>~/.codex/config.toml</code> and the repo's AGENTS.md.</>,
  gemini: <>It also reads your <code>~/.gemini/settings.json</code> (MCP servers, extensions) and the repo's GEMINI.md files.</>,
  grok: <>It also reads your <code>~/.grok/config.toml</code>, your <code>~/.claude</code> instructions, skills and MCP servers, and the repo's AGENTS.md and CLAUDE.md.</>,
};

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const SAME = '';
const CUSTOM = '__custom';
const INSTRUCTIONS_HINT = 'What this agent does and how it works: its job, steps to follow, what to check, what to avoid';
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

/** The model picker: Auto (the engine's own default) first, then `models`, plus the stored model when it isn't one of them. */
function ModelSelect({ value, models, onChange, codex }: { value: string; models: readonly CliModel[]; onChange: (m: string) => void; codex?: boolean }) {
  const families = codex ? CODEX_MODEL_FAMILIES.filter((family) => family.id === value || latestCodexModel(models, family.id)) : [];
  const choices = [...families, ...models];
  return (
    <Select aria-label="Model" className="mt-1 max-w-[252px]" value={value} onChange={onChange} options={[
      { value: '', label: 'Auto' },
      ...choices.map((m) => ({ value: m.id, label: m.label })),
      ...(value && !choices.some((m) => m.id === value) ? [{ value, label: value }] : []),
    ]} />
  );
}

/** The reasoning effort picker (Codex): Auto first, then the levels the picked model takes, plus the stored one when it
 *  isn't among them. */
function EffortSelect({ value, model, models, onChange }: { value: CodexEffort | ''; model: string; models: CliModel[]; onChange: (e: CodexEffort | '') => void }) {
  const offered = effortOptions(models, model);
  return (
    <Select aria-label="Reasoning effort" className="mt-1" value={value} onChange={(v) => onChange(v as CodexEffort | '')} options={[
      { value: '', label: 'Auto' },
      ...CODEX_EFFORTS.filter((x) => x.id === value || offered.includes(x)).map((x) => ({ value: x.id, label: x.label })),
    ]} />
  );
}

/** Instructions in a big box, for long text. Edits the same value as the form's field. */
function ExpandedText({ title, value, placeholder, readOnly, onChange, onClose }: {
  title: string; value: string; placeholder: string; readOnly?: boolean; onChange: (v: string) => void; onClose: () => void;
}) {
  const id = useId();
  return (
    <Modal labelledBy={id} onClose={onClose} top className="w-[1008px] expand-modal">
      {/* A step inside the form, not a separate dialog: ← goes back to it. */}
      <div className="modal-head px-5 pt-5 pb-3">
        <IconButton type="button" className="shrink-0" onClick={onClose} aria-label="Back to the form" data-tip="Back"><Icon name="arrow-left" size={16} /></IconButton>
        <h2 id={id} className="modal-title text-title">{title}</h2>
      </div>
      <div className="expand-body">
        <TextArea className="expand-field" value={value} placeholder={placeholder} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} autoFocus aria-label={title} />
      </div>
      <div className="expand-foot">
        <span className="text-ui mr-auto text-ink-muted">{value.length.toLocaleString()} characters</span>
        <Button appearance="primary" type="button" onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="agent-section">
      <h3>{title}</h3>
      <div className="agent-section-body">{children}</div>
    </section>
  );
}

/** The engine's settings as the form holds them. With a switch waiting, what the user picked is where the agent is going. */
const engineOf = (a: Agent) => {
  const e = a.switching?.to ?? a;
  return { engine: e.engine, model: e.model ?? '', reasoningEffort: (e.reasoningEffort ?? '') as CodexEffort | '', sandbox: e.sandbox, networkAccess: e.networkAccess, mindId: e.mindId ?? '' };
};

/** Edits `agent`, or makes a new one, starting from `template` when one was picked. `portrait`: the page's pick,
 *  which it shows beside the form and this form saves. */
export default function AgentForm({ agent, template, onTyped, onCreated, portrait, actionsIn }: {
  agent?: Agent; template?: AgentTemplate; portrait?: string | null;
  /** Where the Create button goes (under the page's portrait); rendered nowhere until it exists. Omitted: under the form. */
  actionsIn?: HTMLElement | null;
  /** New agent only: told whether the user has typed or picked anything since the form opened. */
  onTyped?: (typed: boolean) => void;
  onCreated?: (agents: Agent[]) => Promise<void>;
}) {
  const { closePanel, refresh, select } = useStore();
  // The Manager uses app tools and coordinates every channel.
  const isAssistant = !!agent?.admin;
  // Linked to an agent file (stage 41): its description and instructions are that file's, shown here to read.
  const source = agent?.source;
  const orchestrates = isAssistant;
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  useEffect(() => {
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const info = await api.engines();
        if (active) setEngines((previous) => previous ? {
          ...previous,
          codex: { ...previous.codex, models: info.codex.available ? info.codex.models : previous.codex.models },
        } : info);
      } catch { /* Keep the last catalog during a temporary failure. */ }
      finally { loading = false; }
    };
    void load();
    window.addEventListener('focus', load);
    const timer = window.setInterval(load, 60_000);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.clearInterval(timer);
    };
  }, []);
  const toneIds = TONE_PRESETS.map((t) => t.id);
  const src = agent ?? template;
  const lang0 = splitPreset(src?.language ?? null, [...LANGUAGE_PRESETS]);
  const tone0 = splitPreset(src?.tone ?? null, toneIds);
  const [f, setF] = useState({
    // A new agent's photo is a crop of its portrait (a template's emoji isn't carried over).
    name: src?.name ?? '', avatar: agent ? agent.avatar : PORTRAIT_AVATAR,
    portrait: agent?.portrait ?? null, description: src?.description ?? '', role: agent?.role ?? roleOf(src?.description ?? '') ?? '', persona: src?.persona ?? '', model: src?.model ?? '',
    language: lang0.choice, languageCustom: lang0.custom, tone: tone0.choice, toneCustom: tone0.custom,
    replyLength: src?.replyLength ?? ('medium' as ReplyLength),
    askPatterns: (src?.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']).join('\n'),
    disallowedTools: (src?.disallowedTools ?? []).join('\n'), maxBudgetUsd: src?.maxBudgetUsd?.toString() ?? '',
    engine: src?.engine ?? ('claude' as AgentEngine), reasoningEffort: '' as CodexEffort | '', sandbox: src?.sandbox ?? ('workspace-write' as CodexSandbox), networkAccess: src?.networkAccess ?? false,
    // A template's skills and Chrome come with it (stage 51); the agent keeps its own copy of the list.
    mindId: agent?.mindId ?? '', ...(agent ? engineOf(agent) : {}), skills: agent?.skills ?? template?.skills ?? ([] as string[]),
    useChrome: agent?.useChrome ?? template?.useChrome ?? false,
  });
  const [expanded, setExpanded] = useState(false);
  /** The portrait to save and to crop the photo from: the create modal's pick, or the agent's own. */
  const shownPortrait = portrait === undefined ? f.portrait : portrait;
  // The create modal can hold two forms at once (From scratch and a template), so element ids are per form.
  const uid = useId();
  const minds = engines?.minds;
  // A template whose engine this Mac lacks (a CLI, or Minds) starts on Claude, with Claude's default model.
  const [fellBack, setFellBack] = useState(false);
  const checkedInitialEngine = useRef(false);
  const facts = ENGINES[f.engine];
  const cli = facts.sandbox ? engines?.[f.engine as CliEngine] : undefined;
  useEffect(() => {
    if (agent || !engines || checkedInitialEngine.current) return;
    checkedInitialEngine.current = true;
    if (f.engine === 'claude') return;
    if (engineStatus(engines, f.engine).available) return;
    setF((cur) => ({ ...cur, engine: 'claude', model: '', reasoningEffort: '' }));
    setFellBack(true);
  }, [engines]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Another model keeps the effort only when it takes that level; otherwise it goes back to Auto. */
  const pickModel = (model: string) => setF((cur) => ({
    ...cur, model, reasoningEffort: effortOptions(cli?.models ?? [], model).some((x) => x.id === cur.reasoningEffort) ? cur.reasoningEffort : '',
  }));
  /** The Mind picked by default when switching to Minds: the first one that's turned on. */
  const firstMind = () => (minds?.minds.find((m) => m.isEnabled) ?? minds?.minds[0])?.mindId ?? '';
  const mind = minds?.minds.find((m) => m.mindId === f.mindId);
  const [saved, setSaved] = useState(f); // what's on disk, to tell whether there's anything to save
  const engineTouched = ENGINE_FIELDS.some((k) => f[k] !== saved[k]);
  // The engine can change under the open form (a waiting switch happens, or is cancelled): follow it, unless the user has
  // picked something here.
  const stored = JSON.stringify(agent ? engineOf(agent) : null);
  useEffect(() => {
    if (!agent) return;
    const now = engineOf(agent);
    if (!engineTouched) setF((cur) => ({ ...cur, ...now }));
    setSaved((cur) => ({ ...cur, ...now }));
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps
  const [upload, setUpload] = useState<string | null>(null); // a picked image, sent after the agent is saved
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const engineGrid = useRef<HTMLDivElement>(null);
  // Text the user typed (not the engine fallback above), so a template pick can ask before replacing it.
  const typed = !!upload || (['name', 'avatar', 'description', 'role', 'persona', 'languageCustom', 'toneCustom', 'maxBudgetUsd', 'askPatterns', 'disallowedTools', 'skills'] as const)
    .some((k) => f[k] !== saved[k]);
  useEffect(() => { onTyped?.(typed); }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    if (!picked.type.startsWith('image/')) { setError('Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    try { setUpload(await toSquareDataUrl(picked)); setError(null); }
    catch { setError('That image could not be read. Try a PNG or JPEG.'); }
  };
  const removePhoto = () => { setUpload(null); setF({ ...f, avatar: '' }); };
  const useDefault = () => { setUpload(null); setF({ ...f, avatar: PORTRAIT_AVATAR }); };

  /** An error to show, or null when the form can be saved. */
  const validate = (): string | null => {
    if (!f.name.trim()) return 'The agent needs a name.';
    if (!agent && !f.role.trim()) return 'The agent needs a role, such as “QA reviewer”.';
    const budget = parseBudget(f.maxBudgetUsd);
    if ('error' in budget) return budget.error;
    if (f.language === CUSTOM && !f.languageCustom.trim()) return 'Type a language, or pick one from the list.';
    if (f.tone === CUSTOM && !f.toneCustom.trim()) return 'Describe the tone, or pick one from the list.';
    if (f.engine === 'minds' && !f.mindId) return 'Pick which Mind this agent is.';
    return null;
  };
  const body = (): AgentBody => ({
    name: f.name, role: f.role.trim(), ...(source ? {} : { description: f.description, persona: f.persona }), model: f.model || null,
    ...(upload ? {} : { avatar: f.avatar }), portrait: shownPortrait,
    language: joinPreset(f.language, f.languageCustom), replyLength: f.replyLength, tone: joinPreset(f.tone, f.toneCustom),
    askPatterns: lines(f.askPatterns), disallowedTools: lines(f.disallowedTools), maxBudgetUsd: (parseBudget(f.maxBudgetUsd) as { value: number | null }).value,
    engine: f.engine, reasoningEffort: f.reasoningEffort || null, sandbox: f.sandbox, networkAccess: f.networkAccess,
    ...(f.engine === 'minds' ? { mindId: f.mindId || null } : {}),
    // Saving something else never touches the engine, so it can't cancel a switch that started meanwhile.
    ...(agent && !engineTouched ? Object.fromEntries(ENGINE_FIELDS.map((k) => [k, undefined])) : {}),
    skills: f.skills, useChrome: f.useChrome, ...(!agent && template ? { templateId: template.id } : {}),
  });
  /** Saves the agent. Another engine while it is replying asks first: an empty error when the user backs out, with nothing
   *  saved (the save group stops quietly on it). */
  const update = async (a: Agent, b: AgentBody): Promise<Agent> => {
    try { return await api.updateAgent(a.id, b); }
    catch (e) {
      if (!(e instanceof ReplyingError)) throw e;
      const when = await choose(switchQuestion(a, f, e.chats));
      if (when !== 'done' && when !== 'now') throw new Error('');
      return api.updateAgent(a.id, { ...b, handover: { when, conversationIds: e.chats.map((c) => c.id) } });
    }
  };
  /** Edit mode: writes the agent (and a picked image), then refreshes. Throws on failure. */
  const saveEdit = async (a: Agent) => {
    const changed = await update(a, body());
    const out = upload ? await api.uploadAgentAvatar(a.id, upload) : changed;
    const next = { ...f, avatar: out.avatar };
    setF(next); setSaved(next); setUpload(null);
    await refresh();
  };
  const grouped = useSaver(`agent-${agent?.id ?? 'new'}`, {
    dirty: !!agent && (!!upload || JSON.stringify(f) !== JSON.stringify(saved) || shownPortrait !== (agent.portrait ?? null)),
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
        if (upload) await api.uploadAgentAvatar(created.id, upload).catch((e) => tell(`The agent was created, but its image could not be saved: ${errText(e)}`, "Couldn't save the image"));
        if (onCreated) { await onCreated([created]); return; }
        // Once created, a failed refresh must not leave the form open inviting a second, duplicate create.
        closePanel();
        await refresh().catch(() => { /* the agents.changed event refreshes other tabs; this one shows it on the next load */ });
        await select(conversation.id, true).catch(() => {}); // the new DM shows, beside the Chat list (stage 50)
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const face = { id: agent?.id ?? 'new', name: f.name, avatar: f.avatar, portrait: shownPortrait, updatedAt: agent?.updatedAt ?? '' };
  // The initial shows only after Remove photo (or for an older agent with no avatar): None still shows the faceless figure.
  const initial = !upload && (!f.avatar || (f.avatar === PORTRAIT_AVATAR && !portraitUrl(shownPortrait) && !NONE_PORTRAIT_URL));
  // Already the default (the selected portrait's crop, or the initial when there's no portrait): nothing to reset to.
  const isDefault = !upload && f.avatar === PORTRAIT_AVATAR;

  const main = (
    <div className="agent-form-main">
      <Section title="Identity">
        <div className="identity-row">
          <div className="identity-fields">
            <label className="block text-ui font-bold">Name
              <TextField className="mt-1" value={f.name} onChange={set('name')} autoFocus={!agent} /></label>
            <label className="block text-ui font-bold">Role{!agent && <span className="text-danger"> *</span>}
              <TextField className="mt-1" placeholder="e.g. QA reviewer" maxLength={40} value={f.role} onChange={set('role')} />
              <span className="hint">Shown on the agent's card.</span></label>
          </div>
          <div className="identity-photo">
            <span className="identity-photo-label text-ui font-bold">Avatar</span>
            <div className="identity-photo-body">
            <div className="identity-photo-frame">
              <AgentAvatar agent={face} size={115} className="msg-avatar photo-face" preview={upload} />
              {!initial && <Button appearance="plain" type="button" className="identity-photo-remove" onClick={removePhoto} aria-label="Remove photo" data-tip="Remove photo"><Icon name="x" size={11} /></Button>}
            </div>
            <div className="identity-photo-actions">
              <Button type="button" onClick={() => file.current?.click()}>Upload photo</Button>
              {!isDefault && <Button appearance="link" type="button" className="text-ui" onClick={useDefault}>Reset to default</Button>}
            </div>
            </div>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        <label className="block text-ui font-bold">Description
          <TextArea className="mt-1" rows={4} placeholder="e.g. “QA: tests features, finds bugs”" value={f.description} onChange={set('description')} readOnly={!!source} />
          <span className="hint">The orchestrator assigns work by this line.{source && ' It comes from the linked file.'}</span></label>
        <div>
          <div className="text-ui font-bold" id={`${uid}-engine`}>Runs on</div>
          <div ref={engineGrid} className="engine-grid mt-1" role="radiogroup" aria-labelledby={`${uid}-engine`}>
            {/* Minds are only added from the Import tab; an agent that already is a Mind keeps the option. */}
            {AGENT_ENGINES.filter((e) => ENGINES[e].pickable || agent?.engine === e).map((e) => {
              const status = engineStatus(engines, e);
              const missing = !!engines && !status.available;
              const blocked = f.engine !== e && ((orchestrates && !ENGINES[e].orchestrate) || (isAssistant && !ENGINES[e].assistant) || missing);
              const why = isAssistant && !ENGINES[e].assistant ? `${ENGINES[e].short} is unavailable for the Manager.`
                : [status.reason, ENGINES[e].install && !status.version ? `Install: ${ENGINES[e].install}` : null].filter(Boolean).join(' ');
              return (
                <Card as="button" pickable key={e} type="button" role="radio" aria-checked={f.engine === e} disabled={blocked} data-tip={blocked ? why : undefined} aria-description={blocked ? why : undefined}
                  className="engine-card" data-off={blocked || undefined}
                  // The model names (and effort) differ per engine, so a switch starts from that engine's default.
                  onClick={() => {
                    if (f.engine === e) return;
                    const was = e === saved.engine ? saved : e === agent?.engine ? agent : null;
                    setF({ ...f, engine: e, model: was?.model ?? '', reasoningEffort: was?.reasoningEffort ?? '', mindId: e === 'minds' ? f.mindId || firstMind() : f.mindId });
                  }}>
                  <span className="engine-radio" aria-hidden />
                  <ProviderLogo engine={e} size={18} />
                  <span className="min-w-0">
                    <span className="engine-card-name">{ENGINES[e].label}</span>
                    <span className="engine-card-sub">{missing ? (status.version ? 'Sign in needed' : 'Not installed') : ENGINES[e].provider}</span>
                  </span>
                </Card>
              );
            })}
          </div>
          {agent && <SwitchNotice agent={agent} focusNext={() => engineGrid.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()} />}
          <span className="hint">
            {facts.sandbox
              ? <>Replies come straight from the {facts.short} CLI{cli?.version ? ` (${cli.version})` : ''}. {CLI_READS[f.engine]}</>
              : f.engine === 'minds'
              ? <>One of your Minds on HelloMinds, reached through the minds CLI{minds?.version ? ` (${minds.version})` : ''}. It joins chats to discuss, advise, research and write; it can't see or change this project's files.</>
              : isAssistant ? 'The Manager coordinates channels and can set up the app from its direct chat.'
              : fellBack && src ? `This template runs on ${ENGINES[src.engine].short}, which isn't available here (${engineStatus(engines, src.engine).reason ?? 'not installed'}), so it starts on Claude.`
              : 'A Claude Code session with your ~/.claude settings.'}
          </span>
        </div>
        {f.engine === 'minds' ? (
          <label className="block text-ui font-bold">Mind
            <Select aria-label="Mind" className="mt-1" value={f.mindId} onChange={(v) => setF({ ...f, mindId: v })} options={[
              ...(!mind ? [{ value: f.mindId, label: f.mindId ? 'A Mind not on your account' : 'Pick a Mind…' }] : []),
              ...(minds?.minds.map((m) => ({ value: m.mindId, label: `${m.name}${m.model ? ` · ${m.model}` : ''}${m.isEnabled ? '' : ' (turned off)'}` })) ?? []),
            ]} />
            <span className={`hint${mind && !mind.isEnabled ? ' text-danger' : ''}`}>
              {mind && !mind.isEnabled ? 'This Mind is turned off on HelloMinds, so it won\'t reply until you turn it on there.'
                : agent?.engine === 'minds' && agent.mindId && f.mindId !== agent.mindId ? 'Switching the Mind starts new conversations with it; it reads the chat history again.'
                : 'The Mind keeps its own personality. It is told its role here (the description) and the style below.'}
            </span></label>
        ) : (
        <div>
          <div className="flex items-center justify-between">
            <label className="text-ui font-bold" htmlFor={`${uid}-instructions`}>Instructions</label>
            <IconButton type="button" onClick={() => setExpanded(true)} aria-label="Expand instructions" data-tip="Expand to full view"><Icon name="maximize" size={14} /></IconButton>
          </div>
          <TextArea id={`${uid}-instructions`} className="mt-1" rows={16} placeholder={INSTRUCTIONS_HINT} value={f.persona} onChange={set('persona')} readOnly={!!source} />
          {source
            ? <span className="hint break-words">Linked to <code>{source}</code>. Edit that file to change them, here and in Claude Code and Codex; the next reply uses it.</span>
            : <span className="hint">Its main prompt: what it does, how it works, what to avoid. Style below sets how it talks.</span>}
          {agent?.linked?.error && <div className="text-ui text-danger mt-1" role="alert">{agent.linked.error}</div>}
          <AnimatePresence>{expanded && <ExpandedText key="expand" title="Instructions" value={f.persona} placeholder={INSTRUCTIONS_HINT} readOnly={!!source}
            onChange={(v) => setF((cur) => ({ ...cur, persona: v }))} onClose={() => setExpanded(false)} />}</AnimatePresence>
        </div>
        )}
      </Section>

      <Section title="Style">
        <div className="flex flex-wrap gap-x-6 gap-y-4 items-start">
        <div className="flex-[1_1_162px] max-w-[216px]">
          <label className="block text-ui font-bold">Language
            <Select aria-label="Language" className="mt-1" value={f.language} onChange={(v) => setF({ ...f, language: v })} options={[
              { value: SAME, label: 'Same as the user' },
              ...LANGUAGE_PRESETS.map((l) => ({ value: l, label: l })),
              { value: CUSTOM, label: 'Custom…' },
            ]} /></label>
          {f.language === CUSTOM && <TextField className="mt-2" placeholder="e.g. Portuguese (Brazil)" value={f.languageCustom} onChange={set('languageCustom')} aria-label="Custom language" maxLength={60} />}
        </div>
        <div>
          <div className="text-ui font-bold" id={`${uid}-length`}>Reply length</div>
          <Tabs appearance="segmented" className="wide mt-1" role="group" aria-labelledby={`${uid}-length`}>
            {REPLY_LENGTHS.map((l) => (
              <Button appearance="plain" key={l} type="button" aria-pressed={f.replyLength === l} onClick={() => setF({ ...f, replyLength: l })}>{l[0].toUpperCase() + l.slice(1)}</Button>
            ))}
          </Tabs>
          <span className="hint">{LENGTH_HINT[f.replyLength]}</span>
        </div>
        </div>
        <div className="max-w-[288px]">
          <label className="block text-ui font-bold">Tone
            <Select aria-label="Tone" className="mt-1" value={f.tone} onChange={(v) => setF({ ...f, tone: v })} options={[
              { value: SAME, label: 'No preference' },
              ...TONE_PRESETS.map((t) => ({ value: t.id, label: t.label })),
              { value: CUSTOM, label: 'Custom…' },
            ]} /></label>
          {f.tone === CUSTOM && <TextArea className="mt-2" rows={2} placeholder="e.g. Dry British humor, never uses exclamation marks" value={f.toneCustom} onChange={set('toneCustom')} aria-label="Custom tone" maxLength={300} />}
        </div>
        <p className="hint">Applies to conversation. Routing lines, code and commit messages keep their own format.</p>
      </Section>

      {f.engine !== 'minds' && <>
        {agent && <ContextTip kind="skills" ready scope={agent.id} />}
        <SkillsField folders={f.skills} linked={agent?.linked?.skills} engine={f.engine} onChange={(skills) => setF((cur) => ({ ...cur, skills }))} />
      </>}

      {f.engine === 'minds' ? (
      <Section title="Permissions">
        <p className="hint">A Mind runs on HelloMinds, not on this Mac: it gets no working folder, no commands and no file access here, so nothing needs approval. It can use its own skills and apps on HelloMinds.</p>
      </Section>
      ) : facts.sandbox ? (
      <Section title="Permissions">
        <label className="block text-ui font-bold">Sandbox
          <Select aria-label="Sandbox" className="mt-1" value={f.sandbox} onChange={(v) => setF({ ...f, sandbox: v as typeof f.sandbox })}
            options={sandboxOptions(f.engine).map((x) => ({ value: x.id, label: x.label }))} />
          <span className={`hint${f.sandbox === 'danger-full-access' ? ' text-danger' : ''}`}>
            {sandboxOptions(f.engine).find((x) => x.id === f.sandbox)?.hint} {facts.short} never stops to ask; this is its guardrail.
          </span></label>
        {facts.networkToggle && f.sandbox === 'workspace-write' && (
          <label className="flex items-start gap-2 text-ui font-bold">
            <Checkbox className="mt-0.5" checked={f.networkAccess} onChange={(e) => setF({ ...f, networkAccess: e.target.checked })} />
            <span>Network access<span className="hint">Needed for git push, package installs and web requests.</span></span>
          </label>
        )}
      </Section>
      ) : (
      <Section title="Permissions">
        <label className="block text-ui font-bold">Ask before running
          <TextArea className="mono mt-1" rows={4} value={f.askPatterns} onChange={set('askPatterns')} spellCheck={false} />
          <span className="hint">One pattern per line, like <code>Bash(rm *)</code>. A match pauses for your approval.</span></label>
        <label className="block text-ui font-bold">Disallowed tools
          <TextArea className="mono mt-1" rows={4} value={f.disallowedTools} onChange={set('disallowedTools')} spellCheck={false} />
          <span className="hint">One per line, like <code>WebSearch</code>.{!!agent?.linked?.disallowedTools.length && <> The linked file also blocks {agent.linked.disallowedTools.join(', ')}.</>}{agent?.linked?.tools && <> The linked file allows only {agent.linked.tools.join(', ')}.</>}</span></label>
        {facts.chrome && (
          <label className="flex items-start gap-2 text-ui font-bold">
            <Checkbox className="mt-0.5" checked={f.useChrome} onChange={(e) => setF({ ...f, useChrome: e.target.checked })} />
            <span>Use my Chrome<span className="hint">Opens pages in your own Chrome, signed in as you, through the Claude extension. If Chrome can't be reached it uses the app's headless browser and says so.</span></span>
          </label>
        )}
      </Section>
      )}

      {f.engine === 'minds' ? (
      <Section title="Model">
        <p className="text-ui"><span className="font-bold">Model:</span> {mind?.model ?? 'set on HelloMinds'}</p>
        <p className="hint">Each Mind's model is set on HelloMinds. Its replies use the Mind's cognition balance, so no $ limit applies.</p>
      </Section>
      ) : facts.sandbox ? (
      <Section title="Model">
        <div className="flex flex-wrap gap-x-6 gap-y-3 items-start">
          <label className={`block text-ui font-bold${facts.effort ? ' w-[252px]' : ''}`}>Model
            <ModelSelect value={f.model} models={cli?.models ?? []} onChange={pickModel} codex={f.engine === 'codex'} />
            <span className="hint">Auto: {facts.defaultModel.replace(/^Default \((.*)\)$/, '$1')}. Usage is billed to {cli?.authMode === 'api-key' ? `your ${facts.provider} API key` : facts.billing}, so no $ limit applies.</span></label>
          {facts.effort && (
            <label className="block w-[252px] text-ui font-bold">Reasoning effort
              <EffortSelect value={f.reasoningEffort} model={f.model} models={cli?.models ?? []} onChange={(reasoningEffort) => setF((cur) => ({ ...cur, reasoningEffort }))} />
              <span className="hint">{CODEX_EFFORTS.find((x) => x.id === f.reasoningEffort)?.hint ?? `Auto: from ~/.codex/config.toml, else the model's own default.`}</span></label>
          )}
        </div>
      </Section>
      ) : (
      <Section title="Model & budget">
        <div className="flex flex-wrap gap-x-6 gap-y-3 items-start">
          <label className="block w-[252px] text-ui font-bold">Model
            <ModelSelect value={f.model} models={CLAUDE_MODELS} onChange={(model) => setF((cur) => ({ ...cur, model }))} />
            <span className="hint">Auto uses Claude Code's default model.</span></label>
          <label className="block w-[144px] text-ui font-bold">Max $ per turn
            <TextField className="mt-1" placeholder="No limit" value={f.maxBudgetUsd} onChange={set('maxBudgetUsd')} inputMode="decimal" /></label>
        </div>
      </Section>
      )}

      <p className="hint break-words">
        {agent
          ? source ? <>These settings are stored in <code>data/agents/{agent.id}/AGENT.md</code>. The instructions and memory stay with the linked file.</>
            : <>Stored in <code>data/agents/{agent.id}/AGENT.md</code>. Edit it there with any editor; changes apply on the next reply.</>
          : <>Where it works is decided per conversation: a channel's branch in its project, or for a direct chat the selected project (changeable in the agent's settings).</>}
      </p>
      {error && <div className="text-ui text-danger" role="alert">{error}</div>}
    </div>
  );

  const actions = (
    <div className="form-actions flex gap-2 justify-end items-center">
      <span className="text-ui mr-auto text-ink-muted" role="status">{status}</span>
      <Button appearance="primary" onClick={() => void submit()} disabled={saving || !f.name.trim() || (!agent && !f.role.trim())}>{saving ? 'Saving…' : agent ? 'Save' : 'Create'}</Button>
    </div>
  );

  return (
    <div className="agent-form">
      {main}
      {!grouped && (actionsIn === undefined ? actions : actionsIn && createPortal(actions, actionsIn))}
    </div>
  );
}

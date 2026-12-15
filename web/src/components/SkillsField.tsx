import { Button, IconButton, Pill } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { AgentEngine, SkillFolder } from 'shared';
import { api } from '../api.ts';
import Icon from './Icon.tsx';

const lastPart = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p;

/** Where each engine's own skill folder lives, for the one-line hint below the list. */
const SKILL_FOLDER: Partial<Record<AgentEngine, string>> = {
  claude: '~/.claude/skills', codex: '~/.codex/skills', gemini: '~/.gemini/skills', grok: '~/.grok/skills',
};

/** The skill folders an agent is equipped with: each a skill (a folder with a SKILL.md) or a folder of skills. */
export default function SkillsField({ folders, linked = [], onChange, engine }: {
  folders: string[]; onChange: (next: string[]) => void; engine: AgentEngine;
  /** Skill folders from the agent's linked file: listed first, and not removable here. */
  linked?: string[];
}) {
  const all = [...new Set([...linked, ...folders])];
  const [info, setInfo] = useState<Record<string, SkillFolder>>({});
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = all.join('\n');
  useEffect(() => {
    const unknown = all.filter((p) => !info[p]);
    if (!unknown.length) return;
    api.inspectSkills(unknown).then((list) => setInfo((cur) => ({ ...cur, ...Object.fromEntries(list.map((x, i) => [unknown[i], x])) }))).catch(() => {});
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    setWaiting(true); setError(null);
    try {
      const r = await api.pickFolder('Choose a skill folder (with a SKILL.md), or a folder of skills', true);
      if (!r.path) return;
      const [found] = await api.inspectSkills([r.path]);
      if (found.error) { setError(`${r.path}: ${found.error}`); return; }
      setInfo((cur) => ({ ...cur, [found.path]: found }));
      if (!all.includes(found.path)) onChange([...folders, found.path]);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setWaiting(false); }
  };

  return (
    <section className="agent-section">
      <div className="agent-section-head">
        <h3>Skills</h3>
        <Button appearance="link" type="button" className="text-ui inline-flex items-center gap-1" disabled={waiting} onClick={() => void add()}>
          <Icon name="plus" size={13} />Add skill
        </Button>
      </div>
      <div className="space-y-2">
        {all.length > 0 ? (
          <div className="skill-list" role="list" aria-label="Equipped skills">
            {all.map((p) => {
              const x = info[p];
              const one = x?.skills.length === 1 && lastPart(x.skills[0].path) === lastPart(p) ? x.skills[0] : null;
              return (
                <div key={p} className="skill-row" role="listitem">
                  <Icon name={one ? 'file-text' : 'folder'} size={14} />
                  <span className="min-w-0 flex-1">
                    <span className="skill-name">{one?.name ?? lastPart(p)}{x && !one && !x.error && <Pill className="square ml-2">{x.skills.length} skill{x.skills.length === 1 ? '' : 's'}</Pill>}</span>
                    {!x ? <span className="skill-desc">…</span>
                      : x.error ? <span className="skill-desc text-danger">{x.error}</span>
                      : <span className="skill-desc">{one ? one.description || 'No description.' : x.skills.map((s) => s.name).join(', ')}</span>}
                  </span>
                  {x?.bundled && <Pill className="square flex-none" data-tip="Not in your ~/.claude/skills, so the copy that comes with Agent Slack is used">bundled</Pill>}
                  {linked.includes(p) ? <Pill className="square flex-none" data-tip="Comes from the linked file">linked</Pill>
                    : <IconButton type="button" className="shrink-0" onClick={() => onChange(folders.filter((f) => f !== p))}
                      aria-label={`Remove ${lastPart(p)}`} data-tip="Remove"><Icon name="x" size={13} /></IconButton>}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="skill-empty">
            <span className="skill-empty-icon"><Icon name="folder" size={16} /></span>
            <span>This agent has no skills equipped yet.</span>
          </div>
        )}
        {error && <div className="text-xs text-danger" role="alert">{error}</div>}
        {SKILL_FOLDER[engine] && <span className="hint">Loads skills from your <code>{SKILL_FOLDER[engine]}</code> folder.</span>}
      </div>
    </section>
  );
}

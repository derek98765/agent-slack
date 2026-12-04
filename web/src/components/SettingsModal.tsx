import type { ReactNode } from 'react';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import TabMark from './TabMark.tsx';
import { ask } from '../dialog.tsx';

export interface SettingsSection<Id extends string = string> {
  id: Id;
  label: string;
  icon: string;
  /** A small figure at the end of the row (how many worktrees). */
  count?: number;
  /** Edits here aren't saved yet: a dot on the row, and closing the modal asks first. */
  unsaved?: boolean;
  /** The content is as tall as the modal and scrolls inside itself (an editor), instead of the section scrolling. */
  fill?: boolean;
  content: ReactNode;
}

/** The frame of a settings modal, like Slack's Preferences: the title on top, the sections listed on the left, the
 *  picked one on the right. Every section stays mounted, so switching keeps what was typed. Build a section from
 *  `<SettingsGroup>`s. */
export default function SettingsModal<Id extends string>({ title, lead, sections, section, onSection, onClose, busy }: {
  title: string; lead?: ReactNode; sections: SettingsSection<Id>[]; section: Id; onSection: (id: Id) => void; onClose: () => void;
  /** A save is in flight: closing waits for it. */
  busy?: boolean;
}) {
  const close = async () => {
    if (busy) return;
    const unsaved = sections.filter((s) => s.unsaved).map((s) => s.label);
    if (unsaved.length && !(await ask({
      title: 'Discard your unsaved changes?', danger: true, confirmLabel: 'Discard changes', cancelLabel: 'Keep editing',
      body: `Your edits in ${unsaved.join(' and ')} haven't been saved.`,
    }))) return;
    onClose();
  };
  return (
    <Modal label={title} onClose={() => void close()} busy={busy} className="settings-modal">
      <ModalHead title={<span title={title}>{title}</span>} lead={lead} onClose={() => void close()} className="px-6 py-5" />
      <div className="settings-body">
        <nav className="settings-nav" aria-label="Settings sections">
          {sections.map((s) => (
            <button key={s.id} className="new-agent-tab" aria-current={s.id === section ? 'page' : undefined} onClick={() => onSection(s.id)}>
              <Icon name={s.icon} size={16} /><span className="min-w-0 flex-1 truncate">{s.label}</span>
              {s.unsaved && <span className="settings-dot" role="img" aria-label="unsaved changes" title="Unsaved changes" />}
              {!!s.count && <span className="settings-count">{s.count}</span>}
              {s.id === section && <TabMark id="settings" kind="pill" />}
            </button>
          ))}
        </nav>
        {sections.map((s) => (
          <section key={s.id} className={`settings-pane${s.fill ? ' fill' : ''}`} aria-label={s.label} hidden={s.id !== section}>{s.content}</section>
        ))}
      </div>
    </Modal>
  );
}

/** One setting in a section: a bold label, an optional line of help, then the control and its error. Groups in a section are split by a line. */
export function SettingsGroup({ label, help, error, children }: { label: string; help?: ReactNode; error?: string | null; children?: ReactNode }) {
  return (
    <div className="settings-group" role="group" aria-label={label}>
      <h3 className="settings-label">{label}</h3>
      {help && <p className="settings-help">{help}</p>}
      {children && <div className="settings-control">{children}</div>}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}

import { PORTRAITS, portraitUrl } from '../portraits.ts';
import Icon from './Icon.tsx';

/** The create modal's full-height left panel: the agent's full-body portrait, stepped through with the arrows. */
export default function PortraitPanel({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const n = PORTRAITS.length;
  const i = PORTRAITS.findIndex((p) => p.id === value);
  const url = portraitUrl(value);
  const step = (d: number) => { if (n) onChange(PORTRAITS[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n].id); };
  return (
    <aside className="portrait-panel" aria-label="Portrait">
      {url ? <img src={url} alt={`Portrait ${i + 1} of ${n}`} />
        : (
          <span className="portrait-none">
            <Icon name="user" size={56} stroke={1.5} />
            <span>{n ? 'No portrait' : 'No portraits yet'}</span>
            {!n && <span className="hint text-center">Add full-body images to <code>web/src/images/portraits</code>.</span>}
          </span>
        )}
      {n > 0 && (
        <div className="portrait-nav">
          <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="Previous portrait" title="Previous"><Icon name="chevron-left" size={16} /></button>
          <span aria-live="polite">{i < 0 ? `${n} to pick from` : `${i + 1} of ${n}`}</span>
          <button type="button" className="icon-btn" onClick={() => step(1)} aria-label="Next portrait" title="Next"><Icon name="chevron-right" size={16} /></button>
          {url && <button type="button" className="link-btn text-xs" onClick={() => onChange(null)}>None</button>}
        </div>
      )}
    </aside>
  );
}

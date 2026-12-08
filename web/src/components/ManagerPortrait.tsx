import { portraitUrl } from '../portraits.ts';
import Icon from './Icon.tsx';
import { Button } from './ui/Controls.tsx';

/** The portraits a new Manager picks from, in order. */
export const MANAGER_PORTRAITS = ['oscar-yip', 'special-agent', 'jensen-huang', 'mark-zuckerberg'].map((name) => ({ id: `${name}.webp` }));

/** Setup's portrait card: the picked portrait whole, an arrow on each side and a dot for each. */
export default function ManagerPortrait({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const n = MANAGER_PORTRAITS.length;
  const i = Math.max(0, MANAGER_PORTRAITS.findIndex((p) => p.id === value));
  const url = portraitUrl(MANAGER_PORTRAITS[i].id);
  const step = (d: number) => onChange(MANAGER_PORTRAITS[(i + d + n) % n].id);
  return (
    <aside className="portrait-panel" aria-label="Portrait">
      <div className="portrait-frame">
        {url && <img key={url} className="portrait-swap" src={url} alt={`Portrait ${i + 1} of ${n}`} />}
        <Button appearance="plain" type="button" className="first-run-arrow previous" aria-label="Previous portrait" onClick={() => step(-1)}><Icon name="chevron-left" size={18} /></Button>
        <Button appearance="plain" type="button" className="first-run-arrow next" aria-label="Next portrait" onClick={() => step(1)}><Icon name="chevron-right" size={18} /></Button>
      </div>
      <div className="first-run-dots" role="group" aria-label="Portraits">
        {MANAGER_PORTRAITS.map((p, k) => <Button appearance="plain" type="button" key={p.id} aria-label={`Portrait ${k + 1}`} aria-pressed={k === i} onClick={() => onChange(p.id)} />)}
      </div>
    </aside>
  );
}

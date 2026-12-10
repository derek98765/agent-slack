import type { ReactNode } from 'react';
import { Button } from './ui/Controls.tsx';
import { openSelectMenu, type MenuSpec } from '../menu.tsx';
import Icon from './Icon.tsx';

/** One choice. `media` is a small picture before the label (a provider's logo), shown on the trigger too; a
 *  `disabled` one shows greyed and can't be picked; `tag` is a short pill at the row's end ("Recommended"). */
export interface SelectOption { value: string; label: string; media?: ReactNode; disabled?: boolean; tag?: string }

/** A branded stand-in for `<select>`: a `.field`-styled trigger that opens our own `ctx-menu` list (with a check
 *  on the current value), instead of the browser's native dropdown popup. `large` is the 52px trigger with roomy rows,
 *  for a choice that is the point of the page (setup's model). */
export default function Select({ value, onChange, options, placeholder = '', className = '', large = false, 'aria-label': ariaLabel }: {
  value: string; onChange: (v: string) => void; options: SelectOption[]; placeholder?: string; className?: string; large?: boolean; 'aria-label': string;
}) {
  const current = options.find((o) => o.value === value);
  const items: MenuSpec = options.map((o) => ({ label: o.label, media: o.media, disabled: o.disabled, tag: o.tag, checked: o.value === value, onSelect: () => onChange(o.value) }));
  return (
    <Button appearance="plain" type="button" className={`field select-field ${large ? 'large' : ''} ${className}`} aria-label={ariaLabel} aria-haspopup="listbox"
      onClick={(e) => openSelectMenu(e.currentTarget, items, large)}>
      {current?.media}
      <span className="truncate">{current?.label ?? placeholder}</span>
      <Icon name="chevron-down" size={large ? 16 : 14} className="select-chevron" />
    </Button>
  );
}

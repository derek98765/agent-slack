import { Button } from './ui/Controls.tsx';
import { openSelectMenu, type MenuSpec } from '../menu.tsx';
import Icon from './Icon.tsx';

export interface SelectOption { value: string; label: string }

/** A branded stand-in for `<select>`: a `.field`-styled trigger that opens our own `ctx-menu` list (with a check
 *  on the current value), instead of the browser's native dropdown popup. */
export default function Select({ value, onChange, options, placeholder = '', className = '', 'aria-label': ariaLabel }: {
  value: string; onChange: (v: string) => void; options: SelectOption[]; placeholder?: string; className?: string; 'aria-label': string;
}) {
  const current = options.find((o) => o.value === value);
  const items: MenuSpec = options.map((o) => ({ label: o.label, checked: o.value === value, onSelect: () => onChange(o.value) }));
  return (
    <Button appearance="plain" type="button" className={`field select-field ${className}`} aria-label={ariaLabel} aria-haspopup="listbox"
      onClick={(e) => openSelectMenu(e.currentTarget, items)}>
      <span className="truncate">{current?.label ?? placeholder}</span>
      <Icon name="chevron-down" size={16} className="select-chevron" />
    </Button>
  );
}

import type { ComponentPropsWithRef } from 'react';

/** Our checkbox (DESIGN.md, Shared pieces). A real `<input type="checkbox">` sits invisible over a drawn box, so Tab,
 *  Space, a click on its label, `name`, `value`, `disabled`, `aria-*` and form submission all work as they do natively.
 *  Every prop goes to the input except `className`, which sizes and places the box (`mt-1`, `imp-check`). */
export function Checkbox({ className, ...props }: Omit<ComponentPropsWithRef<'input'>, 'type'>) {
  return (
    <span className={className ? `checkbox ${className}` : 'checkbox'}>
      <input {...props} type="checkbox" className="checkbox-input" />
      <span className="checkbox-box" aria-hidden>
        <svg className="checkbox-tick" viewBox="0 0 12 12" focusable="false"><path d="M2.6 6.4 5 8.8 9.6 3.6" pathLength={1} /></svg>
      </span>
    </span>
  );
}

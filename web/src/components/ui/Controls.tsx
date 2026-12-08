import { createElement, type ComponentPropsWithRef } from 'react';

function classes(base: string, extra?: string): string {
  return extra ? [base, extra].filter(Boolean).join(' ') : base;
}

type ButtonProps = ComponentPropsWithRef<'button'>;
type ButtonStyle = 'neutral' | 'primary' | 'accent' | 'danger' | 'link' | 'underlined' | 'plain';

const buttonStyles: Record<ButtonStyle, string> = {
  neutral: 'btn',
  primary: 'btn primary',
  accent: 'btn accent',
  danger: 'btn danger',
  link: 'link-btn',
  underlined: 'link-btn underlined',
  plain: '',
};

export function Button({ appearance = 'neutral', compact, className, ...props }: ButtonProps & {
  appearance?: ButtonStyle;
  compact?: boolean;
}) {
  const base = compact ? classes(buttonStyles[appearance], 'small') : buttonStyles[appearance];
  return <button {...props} className={classes(base, className) || undefined} />;
}

export function IconButton({ appearance = 'standard', className, ...props }: ButtonProps & {
  'aria-label': string;
  'data-tip': string;
  appearance?: 'standard' | 'plain';
}) {
  return <button {...props} className={classes(appearance === 'standard' ? 'icon-btn' : '', className) || undefined} />;
}

export function TextField({ appearance = 'standard', className, ...props }: ComponentPropsWithRef<'input'> & {
  appearance?: 'standard' | 'inline';
}) {
  return <input {...props} className={classes(appearance === 'standard' ? 'field' : '', className) || undefined} />;
}

export function TextArea({ appearance = 'standard', className, ...props }: ComponentPropsWithRef<'textarea'> & {
  appearance?: 'standard' | 'inline';
}) {
  return <textarea {...props} className={classes(appearance === 'standard' ? 'field' : '', className) || undefined} />;
}

const tabStyles = {
  segmented: 'seg',
  tasks: 'task-tabs',
  activity: 'act-tabs',
  plain: '',
};

export function Tabs({ appearance, className, ...props }: ComponentPropsWithRef<'div'> & {
  appearance: keyof typeof tabStyles;
}) {
  return <div {...props} className={classes(tabStyles[appearance], className) || undefined} />;
}

export function Pill({ className, ...props }: ComponentPropsWithRef<'span'>) {
  return <span {...props} className={classes('pill', className)} />;
}

const cardStyles = {
  details: 'details-card',
  surface: 'card',
  task: 'task-card',
  activity: 'act-card',
};

type CardElement = 'div' | 'section' | 'article' | 'button' | 'label';

export function Card<T extends CardElement = 'div'>({
  as, appearance = 'surface', large, pickable, className, ...props
}: { as?: T; appearance?: keyof typeof cardStyles; large?: boolean; pickable?: boolean } & ComponentPropsWithRef<T>) {
  const base = [cardStyles[appearance], large && 'lg', pickable && 'pickable'].filter(Boolean).join(' ');
  return createElement(as ?? 'div', { ...props, className: classes(base, className) });
}

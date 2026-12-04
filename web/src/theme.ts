/** The themes in Account settings, Appearance. Their colours are the `[data-theme]` blocks in theme.css. The first is the default. */
export const THEMES = [
  { id: 'slack', name: 'Slack' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];

/** Read by the script in index.html too, which sets the theme before the first paint. */
export const THEME_KEY = 'theme';

/** A saved value as a theme: the default when nothing is saved or it isn't one of ours. */
export const themeFrom = (saved: string | null | undefined): ThemeId => THEMES.find((t) => t.id === saved)?.id ?? THEMES[0].id;

export const currentTheme = (): ThemeId => themeFrom(document.documentElement.dataset.theme);

/** Applies a theme now and remembers it in this browser. */
export function setTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem(THEME_KEY, id); } catch { /* not remembered */ }
}

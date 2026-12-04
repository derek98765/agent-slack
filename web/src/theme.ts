/** The themes in Account settings, Appearance. Their colours are the `[data-theme]` blocks in theme.css. The first is the default. */
export const THEMES = [
  { id: 'slack', name: 'Slack' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'sky', name: 'Sky blue' },
  { id: 'forest', name: 'Forest' },
  { id: 'sunset', name: 'Sunset' },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];

/** Read by the script in index.html too, which sets the theme before the first paint. */
export const THEME_KEY = 'theme';

/** A saved value as a theme: the default when nothing is saved or it isn't one of ours. */
export const themeFrom = (saved: string | null | undefined): ThemeId => THEMES.find((t) => t.id === saved)?.id ?? THEMES[0].id;

export const currentTheme = (): ThemeId => themeFrom(document.documentElement.dataset.theme);

/** Applies a theme now, with nothing fading to its new colours, and remembers it in this browser. */
export function setTheme(id: ThemeId): void {
  const root = document.documentElement;
  root.dataset.themeSwitching = '';
  root.dataset.theme = id;
  void root.offsetHeight; // takes on the new colours while transitions are off (theme.css)
  delete root.dataset.themeSwitching;
  try { localStorage.setItem(THEME_KEY, id); } catch { /* not remembered */ }
}

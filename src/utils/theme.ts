export type AppTheme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'piramobi_theme';
export const DEFAULT_THEME: AppTheme = 'dark';

export function resolveInitialTheme(storedValue?: string | null): AppTheme {
  if (storedValue === 'light' || storedValue === 'dark') {
    return storedValue;
  }
  return DEFAULT_THEME;
}

export function getNextTheme(current: AppTheme): AppTheme {
  return current === 'dark' ? 'light' : 'dark';
}

export function getStoredTheme(): AppTheme {
  if (typeof window === 'undefined') return DEFAULT_THEME;
  try {
    return resolveInitialTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.dataset.theme = theme;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#070B12' : '#0F172A');
  }

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

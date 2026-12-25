import { useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light' | 'system';

declare global {
  interface Window {
    /** From public/theme.js, which also runs before the first paint. */
    applyTheme?: () => void;
  }
}

const KEY = 'evdnt-theme';
const listeners = new Set<() => void>();
/** Used when the browser blocks storage, so the choice lasts at least until the page closes. */
let chosen: Theme | undefined;

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'dark' || saved === 'light' ? saved : 'system';
  } catch {
    return chosen ?? 'system';
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    removeEventListener('storage', onChange);
  };
}

export function setTheme(theme: Theme): void {
  chosen = theme;
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
    window.applyTheme?.();
  } catch {
    const isLight = theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.classList.toggle('light', isLight);
    document.documentElement.classList.toggle('dark', !isLight);
  }
  listeners.forEach((listener) => listener());
}

/** The choice, not the colors on screen: `system` can be either. */
export const useTheme = () => useSyncExternalStore(subscribe, readTheme);

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'qc-theme';

// Runs before paint (injected in app/layout.tsx) so the correct palette is on
// <html> before the first render — no flash of the dark theme.
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light')document.documentElement.setAttribute('data-theme','light');}catch(e){}`;

const ThemeContext = createContext<{ theme: Theme; toggle: () => void; setTheme: (t: Theme) => void }>({
  theme: 'dark',
  toggle: () => {},
  setTheme: () => {},
});

function readStoredTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // 'dark' matches SSR; on mount we adopt the stored choice (the pre-paint
  // script has usually already put it on <html>, so there is no flash).
  const [theme, setTheme] = useState<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(readStoredTheme());
    setMounted(true);
  }, []);

  // Side effects live here (not in the updater) so a double-invoked setState in
  // StrictMode can't desync the DOM or storage.
  useEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    if (theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      /* private mode / storage disabled — the toggle still works for the session */
    }
  }, [theme, mounted]);

  const toggle = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return <ThemeContext.Provider value={{ theme, toggle, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

// Canvas colours for Chart.js — it can't read CSS variables, so resolve them
// from the active theme here and pass them into chart options. Same values as
// the design tokens in app/globals.css.
export interface ChartTheme {
  tick: string; // axis tick labels
  label: string; // bold data labels / strong text
  grid: string; // gridlines
  line: string; // dashed outlines
  card: string; // gap between stacked segments
  ok: string;
  repair: string;
  ng: string;
  accent: string;
}

const DARK: ChartTheme = {
  tick: '#949cab',
  label: '#f1f3f6',
  grid: '#262b35',
  line: '#434b5a',
  card: '#171a21',
  ok: '#2fa37c',
  repair: '#c98a10',
  ng: '#e5484d',
  accent: '#8aa4ff',
};

const LIGHT: ChartTheme = {
  tick: '#636a77',
  label: '#16181d',
  grid: '#e6e8ec',
  line: '#c9ced7',
  card: '#ffffff',
  ok: '#1f9d6b',
  repair: '#e0a100',
  ng: '#c9303a',
  accent: '#3e63dd',
};

export function useChartTheme(): ChartTheme {
  return useTheme().theme === 'light' ? LIGHT : DARK;
}

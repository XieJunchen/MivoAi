"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

export type MivoTheme = "dark" | "light";

type ThemeValue = {
  theme: MivoTheme;
  setTheme: (theme: MivoTheme) => void;
};

const themeKey = "mivo-studio-theme-v2";
const ThemeContext = createContext<ThemeValue | null>(null);

export function MivoThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<MivoTheme>("dark");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(themeKey);
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    setThemeState(saved === "light" || saved === "dark" ? saved : systemDark ? "dark" : "light");
    setReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    if (ready) localStorage.setItem(themeKey, theme);
  }, [ready, theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useMivoTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useMivoTheme must be used inside MivoThemeProvider");
  return value;
}

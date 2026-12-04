import { useEffect, useState } from "react";

export interface ThemeDef {
  id: string;
  name: string;
  dark: boolean;
  swatch: [string, string]; // gradient preview colors
}

export const THEMES: ThemeDef[] = [
  { id: "midnight", name: "Midnight", dark: true, swatch: ["#6366f1", "#8b5cf6"] },
  { id: "emerald", name: "Emerald", dark: true, swatch: ["#10b981", "#14b8a6"] },
  { id: "sunset", name: "Sunset", dark: true, swatch: ["#f97316", "#f43f5e"] },
  { id: "ocean", name: "Ocean", dark: true, swatch: ["#0ea5e9", "#06b6d4"] },
  { id: "orchid", name: "Orchid", dark: true, swatch: ["#d946ef", "#ec4899"] },
  { id: "graphite", name: "Graphite", dark: true, swatch: ["#94a3b8", "#64748b"] },
  { id: "daylight", name: "Daylight", dark: false, swatch: ["#4f46e5", "#8b5cf6"] },
];

const KEY = "ow_theme_id";

function initial(): string {
  try {
    const s = localStorage.getItem(KEY);
    if (s && THEMES.some((t) => t.id === s)) return s;
    if (localStorage.getItem("ow_theme") === "light") return "daylight";
  } catch { /* ignore */ }
  return "midnight";
}

export function applyTheme(id: string) {
  const def = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const root = document.documentElement;
  root.setAttribute("data-theme", def.id);
  root.classList.toggle("dark", def.dark);
  root.style.colorScheme = def.dark ? "dark" : "light";
}

// apply before first paint
applyTheme(initial());

export function useTheme(): [string, (id: string) => void] {
  const [theme, setTheme] = useState<string>(initial);

  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  return [theme, setTheme];
}

import { useEffect, useState } from "react";

export interface ThemeDef {
  id: string;
  name: string;
  dark: boolean;
  swatch: [string, string]; // gradient preview colors
  bg: string;               // page background, for the browser's own chrome (phone status bar)
}

export const THEMES: ThemeDef[] = [
  // dark
  { id: "midnight", name: "Midnight", dark: true, swatch: ["#6366f1", "#8b5cf6"], bg: "#07080f" },
  { id: "emerald", name: "Emerald", dark: true, swatch: ["#10b981", "#14b8a6"], bg: "#040e0b" },
  { id: "sunset", name: "Sunset", dark: true, swatch: ["#f97316", "#f43f5e"], bg: "#110809" },
  { id: "ocean", name: "Ocean", dark: true, swatch: ["#0ea5e9", "#06b6d4"], bg: "#040b14" },
  { id: "orchid", name: "Orchid", dark: true, swatch: ["#d946ef", "#ec4899"], bg: "#0d0714" },
  { id: "graphite", name: "Graphite", dark: true, swatch: ["#94a3b8", "#64748b"], bg: "#0a0a0c" },
  { id: "obsidian", name: "Obsidian", dark: true, swatch: ["#0891b2", "#06b6d4"], bg: "#000000" },
  { id: "gold", name: "Gold", dark: true, swatch: ["#ca8a04", "#eab308"], bg: "#0e0b04" },
  { id: "nord", name: "Nord", dark: true, swatch: ["#5e81ac", "#88c0d0"], bg: "#0e1118" },
  { id: "aurora", name: "Aurora", dark: true, swatch: ["#0d9488", "#818cf8"], bg: "#060a14" },
  { id: "mocha", name: "Mocha", dark: true, swatch: ["#c47d46", "#d9945e"], bg: "#120d0a" },
  { id: "rose", name: "Rosé", dark: true, swatch: ["#db468c", "#fb7185"], bg: "#12080d" },
  // light
  { id: "daylight", name: "Daylight", dark: false, swatch: ["#4f46e5", "#8b5cf6"], bg: "#f4f5fb" },
  { id: "paper", name: "Paper", dark: false, swatch: ["#b45309", "#d97706"], bg: "#faf7f0" },
  { id: "mint", name: "Mint", dark: false, swatch: ["#047857", "#0d9488"], bg: "#f0faf6" },
  { id: "sky", name: "Sky", dark: false, swatch: ["#0369a1", "#0891b2"], bg: "#eef6fd" },
  { id: "blush", name: "Blush", dark: false, swatch: ["#be185d", "#c026d3"], bg: "#fdf2f7" },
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
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", def.bg);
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

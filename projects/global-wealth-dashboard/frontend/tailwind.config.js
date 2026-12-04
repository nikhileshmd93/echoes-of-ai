/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        fg: "rgb(var(--fg) / <alpha-value>)",
        indigo: {
          300: "rgb(var(--accent-soft) / <alpha-value>)",
          400: "rgb(var(--accent-soft) / <alpha-value>)",
          500: "rgb(var(--accent) / <alpha-value>)",
          600: "rgb(var(--accent) / <alpha-value>)",
          700: "rgb(var(--accent-strong) / <alpha-value>)",
        },
      },
      keyframes: {
        "tab-in": {
          "0%":   { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "aurora": {
          "0%, 100%": { backgroundPosition: "0% 50%" },
          "33%":      { backgroundPosition: "100% 30%" },
          "66%":      { backgroundPosition: "50% 100%" },
        },
        "live-ping": {
          "0%":    { transform: "scale(1)", opacity: "0.8" },
          "100%":  { transform: "scale(2.8)", opacity: "0" },
        },
      },
      animation: {
        "tab-in":   "tab-in 0.18s ease-out",
        "aurora":   "aurora 12s ease infinite",
        "live-ping": "live-ping 1.8s ease-out infinite",
      },
    },
  },
  plugins: [],
};

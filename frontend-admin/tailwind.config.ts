import type { Config } from "tailwindcss";

// Colours come from the OKLCH channel variables in globals.css (same names as GMS-BMC),
// so opacity modifiers such as bg-muted/40 work.
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "var(--font-khmer)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "var(--font-khmer)", "ui-monospace", "monospace"],
      },
      colors: {
        bg: "oklch(var(--background-ch) / <alpha-value>)",
        fg: "oklch(var(--foreground-ch) / <alpha-value>)",
        "fg-muted": "oklch(var(--muted-foreground-ch) / <alpha-value>)",
        card: "oklch(var(--card-ch) / <alpha-value>)",
        popover: "oklch(var(--popover-ch) / <alpha-value>)",
        muted: "oklch(var(--muted-ch) / <alpha-value>)",
        secondary: "oklch(var(--secondary-ch) / <alpha-value>)",
        border: "oklch(var(--border-ch) / <alpha-value>)",
        input: "oklch(var(--input-ch) / <alpha-value>)",
        ring: "oklch(var(--ring-ch) / <alpha-value>)",
        primary: "oklch(var(--primary-ch) / <alpha-value>)",
        "primary-fg": "oklch(var(--primary-foreground-ch) / <alpha-value>)",
        accent: "oklch(var(--accent-ch) / <alpha-value>)",
        "accent-fg": "oklch(var(--accent-foreground-ch) / <alpha-value>)",
        gold: "oklch(var(--gold-ch) / <alpha-value>)",
        "gold-fg": "oklch(var(--gold-foreground-ch) / <alpha-value>)",
        success: "oklch(var(--success-ch) / <alpha-value>)",
        "success-soft": "oklch(var(--success-soft-ch) / <alpha-value>)",
        warning: "oklch(var(--warning-ch) / <alpha-value>)",
        "warning-soft": "oklch(var(--warning-soft-ch) / <alpha-value>)",
        danger: "oklch(var(--danger-ch) / <alpha-value>)",
        "danger-soft": "oklch(var(--danger-soft-ch) / <alpha-value>)",
        info: "oklch(var(--info-ch) / <alpha-value>)",
        "info-soft": "oklch(var(--info-soft-ch) / <alpha-value>)",
        sidebar: "oklch(var(--sidebar-ch) / <alpha-value>)",
        "sidebar-fg": "oklch(var(--sidebar-foreground-ch) / <alpha-value>)",
        "sidebar-accent": "oklch(var(--sidebar-accent-ch) / <alpha-value>)",
        "sidebar-accent-fg": "oklch(var(--sidebar-accent-foreground-ch) / <alpha-value>)",
        "sidebar-border": "oklch(var(--sidebar-border-ch) / <alpha-value>)",
      },
    },
  },
  plugins: [],
};
export default config;

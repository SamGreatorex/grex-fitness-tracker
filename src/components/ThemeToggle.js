"use client";

import { useTheme } from "../lib/useTheme";
import styles from "./ThemeToggle.module.css";

// Day / night switch in the header: a sun in dark mode (tap for light), a
// moon in light mode (tap for dark). Both icons are rendered and CSS shows
// the right one from <html data-theme>, so it's correct from the first
// paint. Settings → Appearance also offers "Match device".
export default function ThemeToggle() {
  const { theme, setChoice } = useTheme();
  const next = theme === "light" ? "dark" : "light";
  const label = next === "light" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" className={styles.button} onClick={() => setChoice(next)} aria-label={label} title={label}>
      {/* Sun — shown in dark mode */}
      <svg
        className={`${styles.icon} ${styles.sun}`}
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
      {/* Moon — shown in light mode */}
      <svg
        className={`${styles.icon} ${styles.moon}`}
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    </button>
  );
}

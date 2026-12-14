"use client";

import { THEME_CHOICES } from "../lib/theme";
import { useTheme } from "../lib/useTheme";
import styles from "./ThemeSwitch.module.css";

// Dark / Light / Match device, as one segmented control. A radio group, so
// arrow keys move between the options.
export default function ThemeSwitch() {
  const { choice, setChoice } = useTheme();
  return (
    <div className={styles.switch} role="radiogroup" aria-label="Appearance">
      {THEME_CHOICES.map((c) => (
        <label key={c.value} className={`${styles.option} ${choice === c.value ? styles.selected : ""}`}>
          <input
            type="radio"
            name="theme"
            value={c.value}
            checked={choice === c.value}
            onChange={() => setChoice(c.value)}
            className={styles.input}
          />
          {c.label}
        </label>
      ))}
    </div>
  );
}

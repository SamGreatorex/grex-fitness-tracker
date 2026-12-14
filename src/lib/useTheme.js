"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_THEME, THEME_COLORS, THEME_KEY, isChoice } from "./theme";

// The light/dark switch for client components (see theme.js). The choice
// lives in localStorage and the theme in use on <html data-theme>, so both
// are read as external stores rather than copied into React state.

const LIGHT_QUERY = "(prefers-color-scheme: light)";
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

const resolve = (choice) => (choice === "system" ? (window.matchMedia(LIGHT_QUERY).matches ? "light" : "dark") : choice);

function applyTheme(choice) {
  const theme = resolve(choice);
  document.documentElement.setAttribute("data-theme", theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
}

function readChoice() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return isChoice(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const readTheme = () => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");

// Changes come from this tab (setChoice), other tabs (storage event) and,
// on "Match device", the device switching light/dark.
function subscribe(listener) {
  listeners.add(listener);
  const onStorage = (e) => {
    if (e.key !== THEME_KEY) return;
    applyTheme(readChoice());
    notify();
  };
  const media = window.matchMedia(LIGHT_QUERY);
  const onMedia = () => {
    if (readChoice() !== "system") return;
    applyTheme("system");
    notify();
  };
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", onMedia);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", onMedia);
  };
}

// { choice, theme, setChoice }:
//   choice    — what they picked: "dark" | "light" | "system"
//   theme     — what's showing: "dark" | "light"
//   setChoice — saves and applies a new choice
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => DEFAULT_THEME);
  const theme = useSyncExternalStore(subscribe, readTheme, () => "dark");

  const setChoice = useCallback((next) => {
    if (!isChoice(next)) return;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private browsing etc.: it still switches for this visit.
    }
    applyTheme(next);
    notify();
  }, []);

  return { choice, theme, setChoice };
}

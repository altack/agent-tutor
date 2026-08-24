"use client";

import { useEffect, useState } from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "@phosphor-icons/react/dist/ssr";

export type ThemeChoice = "light" | "dark" | "system";

export const THEME_KEY = "agent-tutor:theme";

/**
 * Runs before first paint so a dark-mode reader never gets a white flash.
 * Inline because a deferred module would be too late by definition.
 */
export const THEME_BOOTSTRAP = `(function(){try{var c=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});if(c==='light'||c==='dark'){document.documentElement.setAttribute('data-theme',c)}}catch(e){}})()`;

const NEXT: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};

const LABEL: Record<ThemeChoice, string> = {
  system: "Match system",
  light: "Light",
  dark: "Dark",
};

function apply(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* private window or blocked site data - the choice just will not persist */
  }
}

export function ThemeToggle() {
  // Server and first client render must agree, so the real choice is adopted
  // in an effect. The bootstrap script has already painted the right colours.
  const [choice, setChoice] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === "light" || stored === "dark") setChoice(stored);
    } catch {
      /* defaults are always a correct answer */
    }
  }, []);

  const Icon = choice === "light" ? SunIcon : choice === "dark" ? MoonIcon : MonitorIcon;

  return (
    <button
      type="button"
      className="btn btn-quiet btn-icon btn-sm"
      title={`Theme: ${LABEL[choice]}`}
      aria-label={`Theme: ${LABEL[choice]}. Switch to ${LABEL[NEXT[choice]]}.`}
      onClick={() => {
        const next = NEXT[choice];
        setChoice(next);
        apply(next);
      }}
    >
      <Icon size={17} weight="regular" />
    </button>
  );
}

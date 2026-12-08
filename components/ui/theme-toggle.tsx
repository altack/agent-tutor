"use client";

import { useSyncExternalStore } from "react";
import { CheckIcon, MoonIcon, SunIcon } from "@phosphor-icons/react/dist/ssr";

export type ThemeChoice = "light" | "dark";

export const THEME_KEY = "agent-tutor:theme";

/**
 * Runs before first paint so a dark-mode reader never gets a white flash.
 * Light is the default; dark is only ever an explicit choice.
 */
export const THEME_BOOTSTRAP = `(function(){try{if(localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)})==='dark'){document.documentElement.setAttribute('data-theme','dark')}}catch(e){}})()`;

export function currentTheme(): ThemeChoice {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/**
 * The theme as it is on the page right now. Every control reads this rather
 * than keeping its own copy, so the sidebar toggle and the settings picker
 * never disagree after one of them changes it.
 */
function subscribe(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
export function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribe, currentTheme, () => "light");
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  // A short cross-fade, so the switch reads as one change rather than a flash.
  root.classList.add("theme-switching");
  if (choice === "dark") root.setAttribute("data-theme", "dark");
  else root.removeAttribute("data-theme");
  window.setTimeout(() => root.classList.remove("theme-switching"), 320);
  try {
    if (choice === "dark") localStorage.setItem(THEME_KEY, "dark");
    else localStorage.removeItem(THEME_KEY);
  } catch {
    /* private window or blocked site data: the choice just will not persist */
  }
}

/** A labelled row for the sidebar, or an icon button elsewhere. */
export function ThemeToggle({ variant = "icon", className = "" }: { variant?: "icon" | "row"; className?: string }) {
  const choice = useTheme();
  const next: ThemeChoice = choice === "dark" ? "light" : "dark";
  const Icon = choice === "dark" ? SunIcon : MoonIcon;
  const label = choice === "dark" ? "Light mode" : "Dark mode";

  const onClick = () => applyTheme(next);

  if (variant === "row") {
    return (
      <button type="button" className={`side-link ${className}`} onClick={onClick}>
        <Icon size={18} />
        <span>{label}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`ui-icon-btn plain ${className}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon size={18} />
    </button>
  );
}

/** Light and dark as two small pictures of the app, for Settings. */
export function ThemePicker() {
  const choice = useTheme();
  return (
    <div className="st-themes" role="radiogroup" aria-label="Theme">
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={choice === t}
          className="st-theme"
          onClick={() => applyTheme(t)}
        >
          <ThemePreview theme={t} />
          <span className="st-theme-label">
            {t === "light" ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            {t === "light" ? "Light" : "Dark"}
            {choice === t ? <CheckIcon size={14} weight="bold" className="st-theme-check" /> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/* Fixed colours on purpose: each picture shows its own theme whatever is on. */
const PREVIEW = {
  light: { canvas: "#f2f1ed", frame: "#ffffff", line: "#efede8", ink: "#1e1e24", soft: "#e9e6df", a: "#e8e6fc", b: "#fde0cf", c: "#ddf2e6", dot: "#6457e0" },
  dark: { canvas: "#0f0f12", frame: "#18181c", line: "#26262c", ink: "#ececf0", soft: "#2c2c33", a: "#24223a", b: "#3a2a22", c: "#1d3229", dot: "#aaa0f6" },
} as const;

function ThemePreview({ theme }: { theme: ThemeChoice }) {
  const c = PREVIEW[theme];
  return (
    <svg viewBox="0 0 220 130" className="st-theme-art" aria-hidden="true">
      <rect width="220" height="130" rx="14" fill={c.canvas} />
      <rect x="10" y="10" width="200" height="110" rx="12" fill={c.frame} />
      <rect x="54" y="10" width="1" height="110" fill={c.line} />
      <circle cx="32" cy="32" r="9" fill={c.a} />
      <rect x="20" y="50" width="24" height="5" rx="2.5" fill={c.ink} />
      <rect x="20" y="62" width="20" height="5" rx="2.5" fill={c.soft} />
      <rect x="20" y="74" width="22" height="5" rx="2.5" fill={c.soft} />
      <rect x="66" y="22" width="60" height="7" rx="3.5" fill={c.ink} />
      <rect x="66" y="40" width="40" height="46" rx="9" fill={c.a} />
      <rect x="112" y="40" width="40" height="46" rx="9" fill={c.b} />
      <rect x="158" y="40" width="40" height="46" rx="9" fill={c.c} />
      <circle cx="76" cy="51" r="5" fill={c.frame} />
      <rect x="72" y="74" width="26" height="3" rx="1.5" fill={c.dot} />
      <rect x="66" y="96" width="132" height="12" rx="6" fill={c.soft} />
    </svg>
  );
}

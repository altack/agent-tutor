"use client";

import { useEffect, useRef, useState } from "react";
import { KeyboardIcon } from "@phosphor-icons/react/dist/ssr";

const KEYS: [string, string][] = [
  ["[", "Show or hide lessons"],
  ["]", "Show or hide the tutor"],
  ["\\", "Focus mode: just the lesson"],
  ["/", "Ask the tutor"],
  ["N", "Next lesson"],
  ["P", "Previous lesson"],
  ["L", "Listen to the lesson, or pause"],
];

/** The keyboard, written down. Shortcuts nobody can find are not shortcuts. */
export function Shortcuts() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <span className="play-shortcuts" ref={root}>
      <button
        type="button"
        className="ui-icon-btn plain sm"
        aria-expanded={open}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
        onClick={() => setOpen((v) => !v)}
      >
        <KeyboardIcon size={17} />
      </button>
      {open && (
        <div className="ui-menu play-shortcuts-menu" role="dialog" aria-label="Keyboard shortcuts">
          <p className="play-shortcuts-title">Keyboard</p>
          <ul>
            {KEYS.map(([k, label]) => (
              <li key={k}>
                <span>{label}</span>
                <kbd className="ui-kbd">{k}</kbd>
              </li>
            ))}
          </ul>
          <p className="play-shortcuts-foot">Drag any edge between panes to resize. Double-click it to reset.</p>
        </div>
      )}
    </span>
  );
}

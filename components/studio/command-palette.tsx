"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChartLineUpIcon,
  EyeIcon,
  FilesIcon,
  HammerIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  RocketLaunchIcon,
  SealCheckIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react/dist/ssr";
import { useDismiss } from "@/components/ui/use-dismiss";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: React.ComponentType<{ size?: number }>;
  href: string;
}

/**
 * Studio's quick actions.
 *
 * Ctrl/Cmd+K only. No single-letter global shortcuts, because Studio has text
 * fields everywhere and a bare "n" that opens a dialog while somebody is typing
 * a lesson title is a bug, not a power feature. Everything reachable here is
 * also reachable by clicking; the palette is a shortcut, never the only route.
 */
const PALETTE_EVENT = "studio:palette";

/** Opens the palette from anywhere in the workspace. */
export function PaletteButton() {
  return (
    <button
      type="button"
      className="ui-btn ghost cs-palette-btn"
      onClick={() => window.dispatchEvent(new Event(PALETTE_EVENT))}
      aria-keyshortcuts="Control+K Meta+K"
    >
      <MagnifyingGlassIcon size={16} />
      Actions
      <kbd className="ui-kbd">Ctrl K</kbd>
    </button>
  );
}

export function CommandPalette({ courseId }: { courseId?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const router = useRouter();
  const cardRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(cardRef, open, close);

  const commands = useMemo<Command[]>(() => {
    const global: Command[] = [
      {
        id: "new",
        label: "Create a course",
        group: "Studio",
        icon: PlusIcon,
        href: "/create",
      },
      {
        id: "home",
        label: "All your courses",
        group: "Studio",
        icon: SquaresFourIcon,
        href: "/studio",
      },
    ];
    if (!courseId) return global;

    const b = `/studio/${courseId}`;
    return [
      { id: "overview", label: "Course overview", group: "This course", icon: SquaresFourIcon, href: b },
      { id: "sources", label: "Manage source material", group: "This course", icon: FilesIcon, href: `${b}/sources` },
      { id: "import", label: "Import a source", hint: "paste, link or file", group: "This course", icon: PlusIcon, href: `${b}/sources` },
      { id: "curriculum", label: "Open the curriculum", group: "This course", icon: ListNumbersIcon, href: `${b}/curriculum` },
      { id: "build", label: "Request a rebuild", group: "This course", icon: HammerIcon, href: `${b}/sources#build` },
      { id: "review", label: "Run the publishing checks", group: "This course", icon: SealCheckIcon, href: `${b}/review` },
      { id: "preview", label: "Preview as a learner", group: "This course", icon: EyeIcon, href: `${b}/preview` },
      { id: "publish", label: "Publishing settings", group: "This course", icon: RocketLaunchIcon, href: `${b}/publish` },
      { id: "analytics", label: "Analytics", group: "This course", icon: ChartLineUpIcon, href: `${b}/analytics` },
      ...global,
    ];
  }, [courseId]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(term) ||
        c.group.toLowerCase().includes(term) ||
        (c.hint?.toLowerCase().includes(term) ?? false),
    );
  }, [commands, q]);

  useEffect(() => setActive(0), [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setQ("");
      }
    };
    // The header's Actions button, so the palette is findable without the key.
    const onOpen = () => {
      setOpen(true);
      setQ("");
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(PALETTE_EVENT, onOpen);
    };
  }, []);

  const go = useCallback(
    (cmd: Command | undefined) => {
      if (!cmd) return;
      setOpen(false);
      router.push(cmd.href);
    },
    [router],
  );

  if (!open) return null;

  const groups = results.reduce<Record<string, Command[]>>((acc, c) => {
    (acc[c.group] ??= []).push(c);
    return acc;
  }, {});

  let index = -1;

  return (
    <>
      <div className="cs-pal-backdrop" aria-hidden="true" />
      <div className="cs-pal-wrap">
        <div
          className="cs-pal"
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          aria-label="Studio commands"
        >
          <div className="cs-pal-search">
            <MagnifyingGlassIcon size={17} />
            <label htmlFor="palette-q" className="sr-only">
              Search commands
            </label>
            <input
              id="palette-q"
              className="cs-pal-input"
              autoFocus
              value={q}
              placeholder="Search actions"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, results.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  go(results[active]);
                }
              }}
            />
          </div>

          <div className="cs-pal-list">
            {results.length === 0 ? (
              <p className="cs-pal-empty">Nothing matches that.</p>
            ) : (
              Object.entries(groups).map(([group, list]) => (
                <div className="cs-pal-group" key={group}>
                  <p className="cs-pal-head">{group}</p>
                  {list.map((c) => {
                    index += 1;
                    const i = index;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="cs-pal-item"
                        data-active={i === active}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(c)}
                      >
                        <c.icon size={16} />
                        {c.label}
                        {c.hint && <span className="cs-pal-hint">{c.hint}</span>}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="cs-pal-foot">
            <span>
              <kbd className="ui-kbd">↑</kbd> <kbd className="ui-kbd">↓</kbd> to move
            </span>
            <span>
              <kbd className="ui-kbd">Enter</kbd> to open
            </span>
            <span>
              <kbd className="ui-kbd">Esc</kbd> to close
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react/dist/ssr";

const LEVELS = [
  { value: "", label: "All levels" },
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

const SORTS = [
  { value: "new", label: "Newest" },
  { value: "short", label: "Shortest" },
  { value: "long", label: "Longest" },
];

/**
 * Search, level, sort and topic, as URL state around a server-rendered grid.
 *
 * Everything lives in the query string so a filtered view is linkable and the
 * back button works. The navigation runs in a transition, so the old results
 * stay on screen, dimmed, until the new ones arrive: no blank flash per
 * keystroke. "/" focuses the search box from anywhere on the page.
 */
export function ExploreFrame({
  tags,
  children,
}: {
  tags: { tag: string; count: number }[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const input = useRef<HTMLInputElement>(null);
  const first = useRef(true);

  const level = params.get("difficulty") ?? "";
  const sort = params.get("sort") ?? "new";
  const tag = params.get("tag") ?? "";
  const filtered = Boolean(level || tag || q.trim());

  const set = (next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    start(() => router.push(sp.size ? `/courses?${sp}` : "/courses", { scroll: false }));
  };

  // Debounced search. The mount pass is skipped so arriving with ?q= does not
  // navigate to the page it is already on.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => set({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
    // `set` closes over the current params, which is the snapshot wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <div className="ex-filters">
        <div className="ex-search">
          <MagnifyingGlassIcon size={18} />
          <label htmlFor="ex-q" className="sr-only">
            Search courses
          </label>
          <input
            ref={input}
            id="ex-q"
            type="search"
            value={q}
            placeholder="Search by topic, title or tag"
            autoComplete="off"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && q) {
                e.preventDefault();
                setQ("");
              }
            }}
          />
          {q ? (
            <button type="button" className="ui-icon-btn plain sm" aria-label="Clear search" onClick={() => setQ("")}>
              <XIcon size={15} />
            </button>
          ) : (
            <kbd className="ui-kbd" aria-hidden="true">
              /
            </kbd>
          )}
        </div>

        <div className="ex-row">
          <div className="ui-segmented ex-levels" role="group" aria-label="Level">
            {LEVELS.map((l) => (
              <button
                key={l.value}
                type="button"
                aria-pressed={level === l.value}
                onClick={() => set({ difficulty: l.value || null })}
              >
                {l.label}
              </button>
            ))}
          </div>

          <label className="ex-sort">
            <span>Sort</span>
            <select
              className="ui-select"
              value={sort}
              onChange={(e) => set({ sort: e.target.value === "new" ? null : e.target.value })}
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          {filtered ? (
            <button
              type="button"
              className="ui-btn ghost sm"
              onClick={() => {
                setQ("");
                start(() => router.push(sort === "new" ? "/courses" : `/courses?sort=${sort}`, { scroll: false }));
              }}
            >
              <XIcon size={13} /> Clear
            </button>
          ) : null}
        </div>

        {tags.length > 0 ? (
          <div className="ex-tags" role="group" aria-label="Topics">
            {tags.map((t) => (
              <button
                key={t.tag}
                type="button"
                className="ex-tag"
                aria-pressed={tag === t.tag}
                onClick={() => set({ tag: tag === t.tag ? null : t.tag })}
              >
                {t.tag}
                <span>{t.count}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="ex-results" data-pending={pending || undefined} aria-busy={pending}>
        {children}
      </div>
    </>
  );
}

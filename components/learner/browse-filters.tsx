"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react/dist/ssr";

const LEVELS = [
  { value: "", label: "Any level" },
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

const SORTS = [
  { value: "new", label: "Newest" },
  { value: "short", label: "Shortest first" },
  { value: "long", label: "Longest first" },
];

/**
 * Filters as URL state.
 *
 * Everything lives in the query string, so a filtered view is linkable, the
 * back button behaves, and the results themselves stay a server render. The
 * search box debounces because typing should not queue a navigation per
 * keystroke.
 */
export function BrowseFilters({ tags }: { tags: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const first = useRef(true);

  const set = (next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    router.push(sp.size ? `/courses?${sp}` : "/courses", { scroll: false });
  };

  // Debounced search. Skips the mount pass so arriving with ?q= in the URL does
  // not immediately navigate to the same place.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => set({ q: q.trim() || null }), 320);
    return () => clearTimeout(id);
    // `set` closes over params, which is exactly the snapshot wanted here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const level = params.get("difficulty") ?? "";
  const sort = params.get("sort") ?? "new";
  const tag = params.get("tag") ?? "";

  return (
    <div className="stack-3">
      <div className="cluster" style={{ gap: "var(--s3)" }}>
        <div className="nav-search" style={{ maxWidth: 380, flex: "1 1 260px" }}>
          <MagnifyingGlassIcon size={15} />
          <label htmlFor="browse-q" className="sr-only">
            Search courses
          </label>
          <input
            id="browse-q"
            className="input"
            type="search"
            value={q}
            placeholder="Search by title, description or tag"
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        <label className="sr-only" htmlFor="browse-level">
          Level
        </label>
        <select
          id="browse-level"
          className="select"
          style={{ width: "auto", minWidth: 148 }}
          value={level}
          onChange={(e) => set({ difficulty: e.target.value || null })}
        >
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="browse-sort">
          Sort
        </label>
        <select
          id="browse-sort"
          className="select"
          style={{ width: "auto", minWidth: 148 }}
          value={sort}
          onChange={(e) => set({ sort: e.target.value === "new" ? null : e.target.value })}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        {(tag || level || q) && (
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => {
              setQ("");
              router.push("/courses", { scroll: false });
            }}
          >
            <XIcon size={13} />
            Clear
          </button>
        )}
      </div>

      {tags.length > 0 && (
        <div className="cluster-tight">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              className="btn btn-sm"
              aria-pressed={tag === t}
              style={
                tag === t
                  ? { borderColor: "var(--accent)", background: "var(--accent-soft)" }
                  : undefined
              }
              onClick={() => set({ tag: tag === t ? null : t })}
            >
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

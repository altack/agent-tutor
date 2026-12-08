"use client";

import { useState } from "react";
import { CheckIcon, LinkIcon } from "@phosphor-icons/react/dist/ssr";

/** Copies this page's canonical course link, and says so for a moment. */
export function CopyLink({ path, className = "ui-btn ghost sm" }: { path: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${location.origin}${path}`);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard blocked: nothing to undo */
        }
      }}
    >
      {copied ? <CheckIcon size={14} weight="bold" /> : <LinkIcon size={14} />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}

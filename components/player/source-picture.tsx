"use client";

import { useId, useState } from "react";
import type { ImageView } from "@/app/actions/course";

/**
 * A picture from the course's sources, in its `:::figure` slot: the image,
 * where it came from, and its long description for anyone who wants the
 * picture in words (a screen reader gets it either way, through
 * aria-describedby). The caption is the lesson's own, rendered around this.
 *
 * Mounted through a portal into sanitized prose, so the slot's wrapper is
 * `display: contents` and these sit in the figure's own grid (player.css).
 */
export function SourcePicture({ image }: { image: ImageView }) {
  const [open, setOpen] = useState(false);
  const descId = useId();
  return (
    <>
      <a className="md-figure-img" href={image.src} target="_blank" rel="noopener" title="Open full size">
        <img
          src={image.src}
          alt={image.alt}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          aria-describedby={descId}
        />
      </a>
      <div className="md-figure-meta">
        <span className="md-figure-credit">{image.credit}</span>
        <button
          type="button"
          className="md-figure-describe"
          aria-expanded={open}
          aria-controls={descId}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Hide description" : "Describe"}
        </button>
      </div>
      <p id={descId} className="md-figure-desc" hidden={!open}>
        {image.description}
      </p>
    </>
  );
}

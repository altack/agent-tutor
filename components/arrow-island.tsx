"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The React / Arrow bridge (§10.3), corrected against the real
 * `@arrow-js/sandbox` API. The blueprint's sample does not compile: the real
 * signature is `sandbox(props, events?, hostBridge?) => ArrowTemplate`, mounted
 * by CALLING the template with a host element.
 *
 *   blueprint assumed              reality
 *   ---------------------------    -------------------------------------------
 *   returns { el, dispose }        returns an ArrowTemplate; template(hostEl)
 *   `state` prop carries context   no `state` prop — context enters via hostBridge
 *   named events {interact,...}    ONE channel: output(payload)
 *   instance.dispose()             no handle; detaching the element is it
 *   JS-realm isolation             QuickJS + WASM VM — stronger than credited
 *
 * Measured: 13-17ms to mount warm; teardown leaves no <arrow-sandbox> behind
 * over repeated mount/unmount cycles.
 */

/**
 * Events that escape the widget. The sandbox gives exactly ONE outbound
 * channel, so the discriminator lives inside the payload rather than in the
 * channel name.
 */
export type WidgetEvent =
  /** Ongoing use — a drag, a toggle. Cheap, frequent, not worth a tutor turn. */
  | { type: "interact"; data: unknown }
  /**
   * The learner answered something the widget asked.
   *
   * Distinct from `interact` because it is the one payload the learner
   * *intends* to send: a choice made in a quiz, a form submitted, an ordering
   * settled. It is what makes answering inside the widget a real alternative to
   * typing in the chat, so unlike `interact` it always reaches the tutor.
   */
  | { type: "answer"; data: unknown }
  /** The widget considers itself done. */
  | { type: "complete"; data: unknown }
  /**
   * The island failed. NOT emittable by the widget — this is the host
   * reporting that model-authored code did not boot or threw at mount.
   */
  | { type: "error"; data: string };

/**
 * Types a widget may put in its own payload.
 *
 * `error` is deliberately absent: a widget that could emit it would be able to
 * fake its own failure report to the tutor.
 */
const WIDGET_EMITTABLE = new Set(["interact", "answer", "complete"]);

export interface ArrowIslandProps {
  /** Agent-authored source. Must contain exactly one `main.ts` or `main.js`. */
  source: Record<string, string>;
  /** Read-only slice of session state the widget may pull. */
  context: Record<string, unknown>;
  /** Learner interacted with the widget — feeds back into the tutor. */
  onEvent: (event: WidgetEvent) => void;
  /**
   * How long the widget gets to render something before it is declared broken.
   *
   * This is not defensive padding. Every widget is model-written, and the first
   * one written during the spike hung the VM outright: it incremented reactive
   * state inside a reactive read, which re-triggered its own watcher until
   * QuickJS blew its stack. The host survived and `onError` fired, but nothing
   * timed out and nothing recovered on its own. A widget that boots into an
   * infinite loop never calls `onError` at all — it just never paints. Without
   * this deadline the learner sits looking at an empty pane.
   */
  bootDeadlineMs?: number;
}

type Status = "booting" | "ready" | "failed";

export function ArrowIsland({
  source,
  context,
  onEvent,
  bootDeadlineMs = 4_000,
}: ArrowIslandProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("booting");
  const [failure, setFailure] = useState<string | null>(null);

  // Bridge closures are created once per mount but must see the *current*
  // context and handler. Refs keep them fresh without remounting the VM —
  // remounting on every context change would discard widget-local state.
  const contextRef = useRef(context);
  const onEventRef = useRef(onEvent);
  contextRef.current = context;
  onEventRef.current = onEvent;

  // Content-keyed, not identity-keyed: an inline `source` object would
  // otherwise remount the VM on every parent render.
  const sourceKey = JSON.stringify(source);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    setStatus("booting");
    setFailure(null);

    const fail = (reason: string) => {
      if (cancelled) return;
      setStatus("failed");
      setFailure(reason);
      onEventRef.current({ type: "error", data: reason });
    };

    const deadline = setTimeout(() => {
      // The VM cannot be interrupted from here — QuickJS runs the agent's code
      // synchronously inside WASM. Detaching the element is the only lever, and
      // it is what makes the failure visible instead of silent.
      if (!cancelled && host.childElementCount === 0) {
        host.replaceChildren();
        fail(`widget did not render within ${bootDeadlineMs}ms`);
      }
    }, bootDeadlineMs);

    void (async () => {
      try {
        // Deferred import: the package is ESM + WASM and must not run during
        // SSR. It also carries `typescript` and `quickjs-emscripten` as runtime
        // dependencies — it compiles the agent's main.ts in the browser — so
        // keeping it out of the initial bundle matters.
        const { sandbox } = await import("@arrow-js/sandbox");
        if (cancelled) return;

        const template = sandbox(
          {
            source,
            shadowDOM: true,
            onError: (err: unknown) => fail(String(err)),
          },
          {
            output: (payload: unknown) => {
              const e = (payload ?? {}) as { type?: string; data?: unknown };
              // Anything unrecognised degrades to `interact`, which is the
              // channel that costs nothing — a widget cannot promote its own
              // chatter to an answer by inventing a type name.
              const type =
                typeof e.type === "string" && WIDGET_EMITTABLE.has(e.type)
                  ? (e.type as "interact" | "answer" | "complete")
                  : "interact";
              onEventRef.current({
                type,
                data: "data" in e ? e.data : payload,
              } as WidgetEvent);
            },
          },
          {
            // Context in. The VM holds no reference to our React state — only
            // to this function, which hands back a structured clone on demand.
            //
            // Note this is a one-shot async PULL, not a live binding: bridge
            // exports compile to a host call that returns a Promise, so a
            // widget does `const ctx = await getContext()` once at boot and
            // will not see later changes. Per widget, choose between
            // remounting (loses widget-local state) and exposing a poll.
            "host-bridge:tutor": {
              getContext: () => structuredClone(contextRef.current),
            },
          },
        );

        host.replaceChildren();
        template(host);
        if (!cancelled) setStatus("ready");
      } catch (err) {
        fail(String(err));
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(deadline);
      // `sandbox()` returns no dispose handle. Detaching the custom element is
      // the only teardown lever there is.
      host.replaceChildren();
    };
  }, [sourceKey, bootDeadlineMs]);

  return (
    <div data-status={status}>
      <div ref={hostRef} />
      {status === "booting" && (
        <div className="stack-2" aria-live="polite">
          <span className="skeleton skeleton-line" style={{ width: "70%" }} />
          <span className="skeleton skeleton-line" style={{ width: "45%" }} />
          <span className="micro faint">Building this for you</span>
        </div>
      )}
      {status === "failed" && (
        <div className="island-error" role="status">
          <strong>This one failed to run.</strong>
          <p className="micro" style={{ color: "var(--ink-3)", marginTop: 6 }}>
            {failure}
          </p>
          <p className="micro" style={{ color: "var(--ink-3)", marginTop: 6 }}>
            Ask the tutor for a different explanation. The lesson itself is
            unaffected.
          </p>
        </div>
      )}
    </div>
  );
}

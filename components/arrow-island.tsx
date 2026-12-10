"use client";

import { useEffect, useRef, useState } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { usesLiteralColours, withTheme } from "@/lib/widgets/theme";
import { highlightLines } from "@/lib/code/highlight";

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
    // One verdict per mount. onError and the element's sandbox-error event can
    // both report the same failure, and each report is a tutor turn.
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    setStatus("booting");
    setFailure(null);

    const fail = (reason: string) => {
      if (cancelled || settled) return;
      settled = true;
      clearTimeout(deadline);
      setStatus("failed");
      setFailure(reason);
      onEventRef.current({ type: "error", data: reason });
    };

    // <arrow-sandbox> announces itself: `sandbox-ready` once the first render
    // is in, `sandbox-error` if mounting threw. Neither bubbles, so listen in
    // the capture phase from the host. (The old check, "the host has no child
    // yet", never fired: the custom element is appended synchronously, long
    // before the widget inside it renders anything.)
    const onReady = () => {
      if (cancelled || settled) return;
      settled = true;
      clearTimeout(deadline);
      setStatus("ready");
    };
    const onSandboxError = (e: Event) => fail(String((e as CustomEvent).detail ?? "mount failed"));
    host.addEventListener("sandbox-ready", onReady, { capture: true });
    host.addEventListener("sandbox-error", onSandboxError, { capture: true });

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
            // The themed base sheet goes in as main.css, ahead of the
            // widget's own, so every widget is legible in both themes.
            source: withTheme(source),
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
            // An async PULL, not a live binding: bridge exports compile to a
            // host call that returns a Promise. Each call reads the current
            // context, so a widget that needs fresh values calls it again.
            "host-bridge:tutor": {
              getContext: () => structuredClone(contextRef.current),
              // Code coloured like the lesson's: lines of [kind, text], drawn
              // with the base sheet's tk-<kind> classes. Strings in, strings
              // out; a widget cannot hand this anything else.
              highlight: (code: unknown, lang: unknown) =>
                highlightLines(String(code ?? "").slice(0, 20_000), typeof lang === "string" ? lang : undefined),
            },
          },
        );

        host.replaceChildren();
        template(host);
        // Counted from here, not from the effect: loading the package (WASM
        // and the in-browser TypeScript compiler) is ours, not the widget's.
        // A widget whose first render never arrives — a top-level await that
        // never settles, a watcher that never stops — is detached and named.
        // A synchronous infinite loop is beyond this: the VM has no interrupt
        // handler, so it blocks the tab before any timer can fire.
        deadline = setTimeout(() => {
          if (cancelled || settled) return;
          host.replaceChildren();
          fail(`widget did not render within ${bootDeadlineMs}ms`);
        }, bootDeadlineMs);
      } catch (err) {
        fail(String(err));
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(deadline);
      host.removeEventListener("sandbox-ready", onReady, { capture: true });
      host.removeEventListener("sandbox-error", onSandboxError, { capture: true });
      // `sandbox()` returns no dispose handle. Detaching the custom element is
      // the only teardown lever there is.
      host.replaceChildren();
    };
  }, [sourceKey, bootDeadlineMs]);

  return (
    <div data-status={status}>
      <div
        ref={hostRef}
        className="widget-host"
        // Literal colours were chosen against a white page; give them one
        // rather than let them meet the dark theme's light ink.
        data-palette={usesLiteralColours(source) ? "light" : undefined}
      />
      {status === "booting" && (
        <div className="widget-booting" aria-live="polite">
          <span className="ui-skeleton" style={{ width: "70%", height: 12 }} />
          <span className="ui-skeleton" style={{ width: "45%", height: 12 }} />
          <span>Building this for you</span>
        </div>
      )}
      {status === "failed" && (
        <div className="widget-failed" role="status">
          <WarningCircleIcon size={17} weight="fill" />
          <div>
            <b>This widget didn&apos;t run.</b>
            <p>{failure}</p>
            <p>Ask the tutor to explain it another way. The lesson is fine.</p>
          </div>
        </div>
      )}
    </div>
  );
}

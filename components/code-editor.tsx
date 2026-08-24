"use client";

import { useEffect, useRef, useState } from "react";
import { applyTheme, loadMonaco, watchTheme, type MonacoApi } from "@/lib/client/monaco";

export interface CodeEditorProps {
  value: string;
  language?: string;
  readOnly?: boolean;
  /** Rows of code to size the box to, before the content decides. */
  minLines?: number;
  maxLines?: number;
  onChange: (value: string) => void;
  /** Cmd/Ctrl+Enter. The keyboard path to Run, for people who never mouse. */
  onSubmit?: () => void;
  ariaLabel: string;
}

type Status = "loading" | "ready" | "failed";

type Editor = ReturnType<typeof create>;

/**
 * The exercise editor.
 *
 * Hand-rolled around `monaco.editor.create` rather than wrapped in
 * `@monaco-editor/react`, for the same reason `ArrowIsland` is hand-rolled: the
 * wrapper's main job is loading Monaco from a CDN, and `/learn`'s CSP refuses
 * that. What is left after removing the loader is an effect and a disposal.
 *
 * `value` is an INITIAL value, not a controlled one. Writing every keystroke
 * back into the model would fight the editor for the cursor; the model is the
 * source of truth while the editor is mounted and `onChange` lifts changes out.
 * A `value` that changes from outside — reset to starter code, or a previous
 * submission loaded back in — is pushed in explicitly, and only when it
 * actually differs from what is already there.
 */
export function CodeEditor({
  value,
  language = "typescript",
  readOnly = false,
  minLines = 8,
  maxLines = 28,
  onChange,
  onSubmit,
  ariaLabel,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [failure, setFailure] = useState<string | null>(null);

  // The editor is created once. Everything that can change while it is alive
  // reaches it through a ref, so a re-render never costs a remount — and a
  // remount would discard undo history and the cursor mid-exercise.
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  onChangeRef.current = onChange;
  onSubmitRef.current = onSubmit;
  const initialRef = useRef(value);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let disposeEditor: (() => void) | null = null;
    let unwatchTheme: (() => void) | null = null;

    void (async () => {
      let monaco: MonacoApi;
      try {
        monaco = await loadMonaco();
      } catch (err) {
        // Losing the editor must not lose the exercise. The fallback textarea
        // below still edits and still submits.
        if (!cancelled) {
          setStatus("failed");
          setFailure(String(err));
        }
        return;
      }
      if (cancelled) return;

      // Give the host a real height BEFORE Monaco measures it. Monaco captures
      // its viewport size at construction, and a zero-height container means a
      // zero-height viewport — the editor mounts, reports ready, and renders no
      // lines at all, because none of them are inside the view. `fitHeight`
      // afterwards is not enough on its own: `automaticLayout` observes the
      // container, and it does not reliably re-measure an editor that was born
      // with no room.
      host.style.height = `${minLines * LINE_HEIGHT + PADDING}px`;

      const editor = create(monaco, host, {
        value: initialRef.current,
        language,
        readOnly,
      });
      editorRef.current = editor;

      const changed = editor.onDidChangeModelContent(() => {
        onChangeRef.current(editor.getValue());
        fitHeight(host, editor, minLines, maxLines);
      });

      // Cmd/Ctrl+Enter. Registered as an editor action rather than a DOM
      // listener because Monaco swallows keydown inside its own textarea.
      const submit = editor.addAction({
        id: "agent-tutor.submit",
        label: "Run the tests",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
        run: () => onSubmitRef.current?.(),
      });

      unwatchTheme = watchTheme(() => applyTheme(monaco));
      fitHeight(host, editor, minLines, maxLines);
      setStatus("ready");

      // One forced layout after the browser has actually placed the container.
      // `automaticLayout` measures on its own schedule and the editor is built
      // inside a pane that is still settling, so without this it keeps whatever
      // width it was born with — which shows up as an editor a third the width
      // of its own box, wrapping every line.
      const framed = requestAnimationFrame(() => {
        editor.layout();
        fitHeight(host, editor, minLines, maxLines);
      });

      disposeEditor = () => {
        cancelAnimationFrame(framed);
        changed.dispose();
        submit.dispose();
        editor.getModel()?.dispose();
        editor.dispose();
      };
    })();

    return () => {
      cancelled = true;
      unwatchTheme?.();
      disposeEditor?.();
      editorRef.current = null;
    };
    // Created once per mount, deliberately. `value` is read from a ref at
    // creation and pushed in by the effect below; `readOnly` is applied by the
    // effect after that. Either one in this list would tear the editor down and
    // rebuild it — on every keystroke, and on every run — taking the undo
    // history and the cursor position with it.
  }, [language, minLines, maxLines]);

  // An outside change to `value` is pushed in. Guarded, because this effect
  // also runs for the echo of the learner's own typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.getValue() === value) return;
    editor.setValue(value);
  }, [value]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
  }, [readOnly]);

  if (status === "failed") {
    return (
      <div className="stack-2">
        <p className="micro" style={{ color: "var(--warn)" }} role="status">
          The code editor could not load, so this is a plain text box instead.
          Your code still runs. ({failure})
        </p>
        <textarea
          className="textarea editor-fallback"
          aria-label={ariaLabel}
          rows={minLines}
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          onChange={(e) => onChangeRef.current(e.target.value)}
        />
      </div>
    );
  }

  return (
    <div className="code-editor" data-status={status}>
      <div ref={hostRef} className="code-editor-host" role="group" aria-label={ariaLabel} />
      {status === "loading" && (
        <div className="code-editor-loading stack-2" aria-live="polite">
          <span className="skeleton skeleton-line" style={{ width: "60%" }} />
          <span className="skeleton skeleton-line" style={{ width: "80%" }} />
          <span className="skeleton skeleton-line" style={{ width: "45%" }} />
        </div>
      )}
    </div>
  );
}

const LINE_HEIGHT = 21;
const PADDING = 16;

function create(
  monaco: MonacoApi,
  host: HTMLElement,
  opts: { value: string; language: string; readOnly: boolean },
) {
  return monaco.editor.create(host, {
    value: opts.value,
    language: opts.language,
    readOnly: opts.readOnly,
    theme: "agent-tutor",
    automaticLayout: true,
    fontFamily: "var(--font-mono)",
    fontSize: 13,
    lineHeight: LINE_HEIGHT,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    // The reading pane scrolls; the editor grows to fit rather than trapping
    // the wheel inside itself.
    scrollbar: { alwaysConsumeMouseWheel: false, verticalScrollbarSize: 10 },
    padding: { top: PADDING / 2, bottom: PADDING / 2 },
    renderLineHighlight: "none",
    overviewRulerLanes: 0,
    hideCursorInOverviewRuler: true,
    overviewRulerBorder: false,
    lineNumbersMinChars: 3,
    glyphMargin: false,
    folding: false,
    // No language service is loaded, so word-based suggestions are the only
    // ones on offer: a popup listing the learner's own identifiers back at
    // them, over the code they are typing. Off.
    quickSuggestions: false,
    suggestOnTriggerCharacters: false,
    wordBasedSuggestions: "off",
    tabSize: 2,
    insertSpaces: true,
    // The column is already narrow, so wrapping beats a horizontal scrollbar.
    wordWrap: "on",
    ariaLabel: "Exercise code",
  });
}

/**
 * Grow the box with the content, between bounds.
 *
 * A fixed height either wastes half the pane on a six-line exercise or nests a
 * scrollbar inside the pane's own on a long one. `automaticLayout` handles
 * width; height is ours.
 *
 * The explicit `layout()` is not belt-and-braces. `automaticLayout` reacts to
 * the container on its own schedule, and this changes the container from inside
 * a change handler — telling the editor directly is the difference between
 * lines appearing as they are typed and appearing a frame later, or not at all.
 */
function fitHeight(
  host: HTMLElement,
  editor: Editor,
  minLines: number,
  maxLines: number,
): void {
  const lines = editor.getModel()?.getLineCount() ?? minLines;
  const clamped = Math.min(Math.max(lines, minLines), maxLines);
  const height = clamped * LINE_HEIGHT + PADDING;
  if (host.style.height !== `${height}px`) host.style.height = `${height}px`;
  editor.layout();
}

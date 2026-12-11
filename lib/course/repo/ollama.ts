/**
 * Which model reads repositories, and getting the local one ready.
 *
 * `REPO_EXPLORER` picks the provider: `ollama` (the default) runs a local
 * model, Qwen 3.5 9B unless `REPO_MODEL` says otherwise; `anthropic` runs
 * Claude through the API key, Sonnet 5.5 at high effort unless `REPO_MODEL` says otherwise.
 * Either way the same agent and skill do the reading (explorer.ts).
 *
 * The local model is downloaded on first start (`startModelDownload`, called
 * from instrumentation.ts); Create shows the download and holds repository
 * courses until it is done. The agent talks to Ollama through its
 * Anthropic-compatible API, which can't set the context window per request,
 * so a copy of the model is made with the window built in (`READER_MODEL`):
 * Ollama's default window is a few thousand tokens, and past it Ollama drops
 * the oldest messages without a word.
 */

export type RepoExplorer = "ollama" | "anthropic";
export const REPO_EXPLORER: RepoExplorer = process.env.REPO_EXPLORER === "anthropic" ? "anthropic" : "ollama";

/** The model as the provider names it: what is downloaded, for Ollama. */
export const REPO_MODEL = process.env.REPO_MODEL ?? (REPO_EXPLORER === "anthropic" ? "claude-sonnet-5-5" : "qwen3.5:9b");

/**
 * The local model's context window. The agent compacts at 100K, so this leaves
 * room for its answer. The window's memory depends on the model: 128K costs
 * Qwen 3.5 9B about 4 GB (most of its layers keep no attention cache) but
 * Qwen3 4B about 18 GB.
 */
export const READER_CTX = Number(process.env.REPO_MODEL_CTX ?? 131_072);

/**
 * The copy of the local model with `READER_CTX` built in: the name the agent
 * asks for. The window is its tag, so a new window makes a new copy.
 */
export const READER_MODEL = `reader-${REPO_MODEL.replace(/[:/]/g, "-")}:${Math.round(READER_CTX / 1024)}k`;

export function ollamaUrl(): string {
  return (process.env.OLLAMA_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "");
}

// --- Is the model there ------------------------------------------------------

export type ModelState =
  | { state: "ready" }
  | { state: "downloading"; percent: number | null; status: string }
  | { state: "missing" }
  | { state: "failed"; why: string }
  | { state: "unreachable" };

type Download = { percent: number | null; status: string; error: string | null; running: boolean };

/** One download per server process, shared by every page that asks. */
const g = globalThis as unknown as { __repoModelDownload?: Download };

/** The local models Ollama has, or null when it can't be reached. */
async function localModels(): Promise<Set<string> | null> {
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, { signal: AbortSignal.timeout(3_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { models?: { name: string; model: string }[] };
    return new Set((data.models ?? []).flatMap((m) => [m.name, m.model]));
  } catch {
    return null;
  }
}

const tagged = (name: string) => (name.includes(":") ? name : `${name}:latest`);

export async function modelState(): Promise<ModelState> {
  if (REPO_EXPLORER === "anthropic") return { state: "ready" };
  const d = g.__repoModelDownload;
  if (d?.running) return { state: "downloading", percent: d.percent, status: d.status };
  const have = await localModels();
  if (!have) return { state: "unreachable" };
  if (have.has(tagged(READER_MODEL))) return { state: "ready" };
  if (d?.error) return { state: "failed", why: d.error };
  return { state: "missing" };
}

/**
 * Download the model and make the reader copy, if Ollama is up and doesn't
 * have them. Returns at once; progress is read through `modelState`. Ollama
 * resumes a pull that was cut off, so asking again after a failure picks up
 * where it stopped.
 */
export function startModelDownload(): void {
  if (REPO_EXPLORER !== "ollama" || g.__repoModelDownload?.running) return;
  const d: Download = { percent: null, status: "checking", error: null, running: true };
  g.__repoModelDownload = d;
  void (async () => {
    try {
      const have = await localModels();
      if (!have || have.has(tagged(READER_MODEL))) return; // Ollama isn't running, or all is there
      if (!have.has(tagged(REPO_MODEL))) {
        // Each layer reports its own size; the percentage is over all of them.
        const layers = new Map<string, { total: number; completed: number }>();
        await streamed("/api/pull", { model: REPO_MODEL }, (ev) => {
          d.status = ev.status ?? d.status;
          if (ev.digest && ev.total) layers.set(ev.digest, { total: ev.total, completed: ev.completed ?? 0 });
          const total = [...layers.values()].reduce((s, l) => s + l.total, 0);
          const done = [...layers.values()].reduce((s, l) => s + l.completed, 0);
          d.percent = total ? Math.floor((done / total) * 100) : null;
        });
      }
      d.status = "setting the window";
      await streamed("/api/create", { model: READER_MODEL, from: REPO_MODEL, parameters: { num_ctx: READER_CTX } }, (ev) => {
        d.status = ev.status ?? d.status;
      });
    } catch (err) {
      d.error = err instanceof Error ? err.message : String(err);
      console.error(`repo model: getting ${REPO_MODEL} ready failed —`, d.error);
    } finally {
      d.running = false;
    }
  })();
}

type Progress = { status?: string; digest?: string; total?: number; completed?: number; error?: string };

/** POST to Ollama and read its progress stream to the end; "success" or it throws. */
async function streamed(route: string, body: object, on: (ev: Progress) => void): Promise<void> {
  const res = await fetch(`${ollamaUrl()}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, stream: true }),
  });
  if (!res.ok || !res.body) throw new Error(`Ollama answered ${res.status}`);
  let last = "";
  const decoder = new TextDecoder();
  let buffered = "";
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffered += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, nl).trim();
      buffered = buffered.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as Progress;
      if (ev.error) throw new Error(ev.error);
      last = ev.status ?? last;
      on(ev);
    }
  }
  if (last !== "success") throw new Error(`${route} ended at "${last}"`);
}

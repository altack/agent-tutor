/**
 * Runs once when the server starts (Next's instrumentation hook).
 *
 * Starts downloading the local model that reads repositories, if Ollama is up
 * and doesn't have it yet; Create shows the progress. Not awaited: the server
 * mustn't wait gigabytes before it answers. If Ollama isn't up yet, Create
 * asks again when someone opens the repository panel.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startModelDownload } = await import("@/lib/course/repo/ollama");
  startModelDownload();
}

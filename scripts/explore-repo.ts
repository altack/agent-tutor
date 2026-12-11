/**
 * Run the explorer on a folder and print the fact sheet. Development only:
 * no database, no clone; just the scan, the agent (REPO_EXPLORER picks
 * Ollama or Anthropic) and the citation check, timed.
 *
 *   pnpm exec tsx scripts/explore-repo.ts <git checkout> --goal "<the course goal>" [section ids, e.g. domain,loop] [--sub <folder>]
 *
 * Without section ids the agent fills what the goal needs, as a build does;
 * with them, only those.
 *
 * Writes the dossier next to the timings in ./explore-<name>.json.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { SectionId } from "../lib/course/repo/dossier";
import { writeDossier } from "../lib/course/repo/explorer";
import { modelState, REPO_EXPLORER, REPO_MODEL, startModelDownload } from "../lib/course/repo/ollama";
import { surveyRepo } from "../lib/course/repo/survey";
import { localGit } from "../lib/course/repo/git";

async function main(): Promise<void> {
  let argv = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const at = argv.indexOf(name);
    if (at < 0) return undefined;
    const value = argv[at + 1];
    argv = argv.filter((_, i) => i !== at && i !== at + 1);
    return value;
  };
  const sub = flag("--sub");
  const goal = flag("--goal");
  const [dir, only] = argv;
  if (!dir || !goal) throw new Error('usage: explore-repo.ts <git checkout> --goal "<course goal>" [section ids] [--sub <folder>]');
  const repo = path.resolve(dir);

  // As Create does: get the local model ready if it isn't, and wait.
  let model = await modelState();
  if (model.state === "missing" || model.state === "failed") startModelDownload();
  while ((model = await modelState()).state === "downloading") {
    console.log(`getting ${REPO_MODEL} ready: ${model.status}${model.percent !== null ? ` ${model.percent}%` : ""}`);
    await new Promise((r) => setTimeout(r, 5_000));
  }
  if (model.state !== "ready") throw new Error(`${REPO_MODEL} is not ready: ${JSON.stringify(model)}`);

  const commit = (await localGit(repo, ["rev-parse", "HEAD"])).trim();
  const t0 = Date.now();
  const survey = await surveyRepo(repo, sub);
  console.log(`surveyed ${survey.files} files in ${Date.now() - t0} ms`);

  const started = Date.now();
  const dossier = await writeDossier(repo, survey, { name: path.basename(repo), commit, goal }, {
    only: only ? (only.split(",") as SectionId[]) : undefined,
    log: (l) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${l}`),
  });

  const out = path.resolve(`explore-${path.basename(repo)}.json`);
  await fs.writeFile(
    out,
    JSON.stringify({ explorer: REPO_EXPLORER, model: REPO_MODEL, seconds: Math.round((Date.now() - started) / 1000), dossier }, null, 2),
  );
  console.log(
    `\n${dossier.checked.kept} kept, ${dossier.checked.dropped} dropped, ${dossier.questions.length} questions, ${Math.round((Date.now() - started) / 1000)} s → ${out}`,
  );
  if (dossier.checked.examples.length) console.log(`dropped, e.g.: ${dossier.checked.examples.join(" | ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

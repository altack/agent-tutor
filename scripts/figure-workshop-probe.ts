// Probe: the figure workshop box, without the model. Writes a build script on
// the host into /work, runs it in a box against the skill's kit, previews it.
process.env.BOXLITE_HOME ??= `${process.env.HOME}/.boxlite-builder`;
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { figureWorkshop } from "../lib/sandbox";
import { renderFigurePreview } from "../lib/course/figure-preview";

const work = await mkdtemp(path.join(os.tmpdir(), "fig-probe-"));
const skill = path.resolve("skills/anatomy");
const image = process.env.FIGURE_IMAGE ?? "agent-tutor/grader-ngrx-signals:20";
const shop = figureWorkshop.open({ image, skillDir: skill, workDir: work });

// Host writes a build script that imports the kit by absolute guest path.
const src = await readFile(path.join(skill, "examples/dial-indicator/build.mjs"), "utf8");
await writeFile(
  path.join(work, "build.mjs"),
  src
    .replace('"../../kit/iso-kit.mjs"', '"/skill/kit/iso-kit.mjs"')
    .replace('"../../scripts/inline-kit.mjs"', '"/skill/scripts/inline-kit.mjs"'),
);

const t0 = Date.now();
const r1 = await shop.run("node --version && node build.mjs && node build.mjs --light && ls -la", 120_000);
console.log("run1", r1.exitCode, `${Date.now() - t0}ms`, r1.stdout.slice(-600), r1.stderr.slice(-600));

const r2 = await shop.run("node -e \"fetch('https://example.com').then(()=>console.log('NET reachable')).catch(e=>console.log('NET blocked', e.cause?.code ?? e.message))\"; touch /skill/x 2>&1 || true; ls /", 60_000);
console.log("run2", r2.exitCode, r2.stdout.trim(), r2.stderr.trim());

const r3 = await shop.run("sleep 30", 3_000);
console.log("run3 (timeout)", r3.exitCode, r3.timedOut, r3.stderr.slice(0, 200));

const files = (await import("node:fs")).readdirSync(work);
console.log("host sees:", files.join(", "));
const html = files.find((f) => f.endsWith(".html") && !f.includes("light"));
if (html) {
  const png = await renderFigurePreview(await readFile(path.join(work, html), "utf8"));
  await writeFile(process.argv[2] ?? "/tmp/fig-probe.png", png);
  console.log("preview bytes", png.length);
}

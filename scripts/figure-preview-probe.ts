// Probe: render a built Anatomy page to PNG with the builder's preview.
import { readFileSync, writeFileSync } from "node:fs";
import { renderFigurePreview } from "../lib/course/figure-preview";

const [, , input, out, region] = process.argv;
const html = readFileSync(input!, "utf8");
const r = region ? JSON.parse(region) : undefined;
const png = await renderFigurePreview(html, { region: r });
writeFileSync(out!, png);
console.log("wrote", out, png.length, "bytes");

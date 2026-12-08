# Vendored skills

Skills the course builder's agents read at build time. They are vendored whole,
not fetched: the builder's workshop box has no network, and a skill that
changed upstream between two builds would make the same course build two
different ways.

## anatomy

Detailed, interactive isometric SVG figures that explain an idea as a real
physical object.

- Upstream: https://github.com/wheresryan22/anatomy
- Commit: `1482e8469b0a9e0d8cc18ea2740a01423d29ae80` (2026-10-18, "Printable
  sheets: A4 and Letter PDFs from any figure (#126)")
- License: MIT (`anatomy/LICENSE`)
- Used by: `lib/course/figures.ts`, the builder's figure pass, as optional
  reference only. Figures are now plain interactive diagrams of the concept,
  not isometric machines (README "Figures" says why), so `SKILL.md` is no
  longer in the agent's prompt. The whole skill is still mounted read-only at
  `/skill` in the workshop box, and the agent may borrow from its kit.
- Local changes: none. Keep it that way; adapt it in the figure agent's
  prompt instead, so an update is a plain replace.

To update: clone upstream at the new commit, replace `anatomy/` with it minus
its `.git`, update the commit above, then run one figure end to end
(`pnpm builder figure <courseId> <lessonId>`) before publishing anything with
it.

import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { imageRefs, imageToken, normaliseImage } from "@/lib/course/source-images";
import { drawnFigureRegions, placeFigures, withLabels } from "@/lib/course/pdf-source";
import { figureIds, keepFigures } from "@/lib/course/lesson-figures";
import { agree, describe as describeCard, labelsInText, withCards, type ImageCard } from "@/lib/course/image-cards";
import { htmlToText, resolveImages } from "@/lib/course/ingest";
import { renderLessonMarkdown } from "@/lib/markdown/lesson-markdown";
import { lessonBlocks } from "@/lib/course/narration-blocks";

const ID = "0123456789abcdef";

describe("image tokens", () => {
  it("round-trips id, alt and note, and keeps the text readable", () => {
    const t = imageToken(ID, "The [queue]", 'page "3"');
    expect(t).toBe(`![The  queue](source-image:${ID} "page '3'")`);
    const refs = imageRefs(`before\n\n${t}\n\nafter`);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ id: ID, note: "page '3'", at: 8 });
  });
});

describe("normaliseImage", () => {
  const png = (w: number, h: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: "#3366cc" } }).png().toBuffer();

  it("drops icons and keeps figures as bounded WebP", async () => {
    expect(await normaliseImage(await png(40, 40))).toBeNull();
    const big = await normaliseImage(await png(3200, 1000));
    expect(big).not.toBeNull();
    expect(big!.width).toBe(1600);
    expect(big!.id).toMatch(/^[a-f0-9]{16}$/);
    expect((await sharp(big!.bytes).metadata()).format).toBe("webp");
  });

  it("names the same picture the same way, and refuses what is not a picture", async () => {
    const a = await normaliseImage(await png(400, 300));
    const b = await normaliseImage(await png(400, 300));
    expect(a!.id).toBe(b!.id);
    expect(await normaliseImage(Buffer.from("not an image"))).toBeNull();
  });
});

describe("finding drawn figures on a PDF page", () => {
  const box = (x: number, y: number, w = 80, h = 40) => ({ bbox: { x, y, width: w, height: h } });
  const page = (shapes: { bbox: { x: number; y: number; width: number; height: number } }[], blocks: unknown[] = []) =>
    ({ width: 612, height: 792, vectorGraphics: { shapes, lines: [] }, blocks }) as unknown as Parameters<typeof drawnFigureRegions>[0];

  it("joins boxes that an arrow connects, though they sit far apart", () => {
    const shapes = [box(70, 400), box(70, 400), box(250, 400), box(250, 400), { bbox: { x: 150, y: 420, width: 98, height: 0.8 } }];
    const regions = drawnFigureRegions(page(shapes));
    expect(regions).toHaveLength(1);
    expect(regions[0]!.x).toBe(70);
    expect(regions[0]!.x + regions[0]!.width).toBe(330);
  });

  it("leaves out logos, page rules and tables", () => {
    expect(drawnFigureRegions(page([box(60, 40, 90, 30), box(60, 40, 90, 30), box(60, 40, 90, 30)]))).toEqual([]);
    expect(drawnFigureRegions(page([{ bbox: { x: 50, y: 300, width: 500, height: 0.5 } }]))).toEqual([]);
    const table = [box(60, 100, 160, 30), box(220, 100, 160, 30), box(60, 130, 160, 30), box(220, 130, 160, 30)];
    const tableBlock = { kind: "table", bbox: { x: 60, y: 100, width: 320, height: 60 }, textItemIndices: [] };
    expect(drawnFigureRegions(page(table))).toHaveLength(1);
    expect(drawnFigureRegions(page(table, [tableBlock]))).toEqual([]);
  });

  it("takes in labels that overhang the shapes", () => {
    const r = withLabels({ x: 100, y: 100, width: 200, height: 100 }, [
      { text: "Order API", x: 92, y: 95, width: 40, height: 10 },
      { text: "A long sentence of body text that sits nearby and is clearly not a label on a box", x: 100, y: 205, width: 300, height: 10 },
    ]);
    expect(r.x).toBe(86);
    expect(r.y + r.height).toBe(206);
  });

  it("swaps a figure's stray labels for one token, where the first label was", () => {
    const md = "Intro.\n\nPayment worker\n\nOrder API orders queue\n\nFigure 1. The flow.";
    const blocks = [
      { kind: "paragraph", text: "Intro.", bbox: { x: 60, y: 100, width: 400, height: 20 }, textItemIndices: [] },
      { kind: "paragraph", text: "Payment worker", bbox: { x: 370, y: 380, width: 70, height: 11 }, textItemIndices: [] },
      { kind: "paragraph", text: "Order API orders queue", bbox: { x: 90, y: 428, width: 190, height: 11 }, textItemIndices: [] },
    ] as Parameters<typeof placeFigures>[1];
    const out = placeFigures(md, blocks, [{ region: { x: 60, y: 360, width: 420, height: 150 }, token: "TOKEN" }]);
    expect(out).toBe("Intro.\n\nTOKEN\n\nFigure 1. The flow.");
  });
});

describe("figure blocks in a lesson", () => {
  const body = [
    "Text.",
    "",
    `:::figure ${ID}`,
    "The API only publishes.",
    ":::",
    "",
    ":::figure feedfacefeedface",
    "Made up.",
    ":::",
    "",
    `:::figure ${ID}`,
    "Again.",
    ":::",
    "",
    "End.",
  ].join("\n");

  it("keeps known pictures once and removes the rest with their captions", () => {
    expect(figureIds(body)).toEqual([ID, "feedfacefeedface", ID]);
    const kept = keepFigures(body, new Set([ID]));
    expect(kept.ids).toEqual([ID]);
    expect(kept.removed).toBe(2);
    expect(kept.content).not.toContain("Made up.");
    expect(kept.content).not.toContain("Again.");
    expect(kept.content).toContain("The API only publishes.");
  });

  it("renders one figure element with an empty slot and the caption, counted as one block", () => {
    const html = renderLessonMarkdown(`Text.\n\n:::figure ${ID}\nThe API only publishes.\n:::\n\nEnd.\n`);
    expect(html).toContain(`<figure class="md-figure" data-figure="${ID}"><div class="md-figure-media"></div><figcaption><p>The API only publishes.</p>`);
    const blocks = lessonBlocks(`Text.\n\n:::figure ${ID}\nThe API only publishes.\n:::\n\nEnd.\n`, "T");
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "figure", "paragraph"]);
  });
});

describe("checking a picture's card", () => {
  it("keeps what two looks agree on and names the rest", () => {
    const first = {
      relations: [
        { from: "Order API", to: "orders queue", label: "OrderPlaced" },
        { from: "orders queue", to: "Payment worker" },
        { from: "Stock worker", to: "orders queue" },
        { from: "orders queue", to: "Audit log" },
      ],
      values: [{ label: "Monolith", value: "350" }, { label: "Queue", value: "120" }],
    };
    const second = {
      relations: [
        { from: "order API", to: "Orders queue" },
        { from: "orders queue", to: "Payment worker" },
        { from: "orders queue", to: "Stock worker" },
      ],
      values: [{ label: "Monolith", value: "350" }, { label: "Queue", value: "110" }],
    };
    const out = agree(first, second);
    expect(out.relations.map((r) => r.to)).toEqual(["orders queue", "Payment worker"]);
    expect(out.values).toEqual([{ label: "Monolith", value: "350" }]);
    expect(out.unsure).toEqual([
      "the direction between Stock worker and orders queue",
      "a connection from orders queue to Audit log",
      "the value for Queue",
    ]);
  });

  it("counts labels found in the source's own text", () => {
    expect(labelsInText(["Order API", "orders queue", "Payment worker", "X"], "The Order API writes to the Orders  Queue.")).toBe(2);
  });

  const card: ImageCard = {
    id: ID, version: 1, kind: "diagram", keep: true, why: "", title: "Order flow",
    shows: "Four boxes joined by arrows.", labels: ["Order API", "orders queue"],
    relations: [{ from: "Order API", to: "orders queue", label: "OrderPlaced" }], values: [],
    alt: "The order flow", description: "", unsure: ["the direction between A and B"],
    checks: { labelsInText: 2, labels: 2, secondLook: { relationsKept: 1, relationsDropped: 1, valuesKept: 0, valuesDropped: 0 } },
    width: 800, height: 400,
  };

  it("builds the description from the checked parts", () => {
    expect(describeCard(card)).toBe("Four boxes joined by arrows. Connections: Order API to orders queue (OrderPlaced).");
    const chart = { ...card, kind: "chart" as const, relations: [], values: [{ label: "Queue", value: "120" }], labels: ["Queue", "120"] };
    expect(describeCard({ ...chart, shows: "A bar chart." })).toBe("A bar chart. Values: Queue, 120.");
  });

  it("puts each kept card where its picture was, and drops the others", () => {
    const text = `A.\n\n${imageToken(ID, "", "page 1")}\n\nB.\n\n${imageToken("ffffffffffffffff")}\n\nC.`;
    const out = withCards(text, new Map([[ID, card], ["ffffffffffffffff", { ...card, id: "ffffffffffffffff", keep: false }]]));
    expect(out).toContain(`<figure id="${ID}" kind="diagram" where="page 1">`);
    expect(out).toContain("Connections (confirmed by a second look): Order API -> orders queue [OrderPlaced]");
    expect(out).toContain("Not certain: the direction between A and B");
    expect(out).not.toContain("ffffffffffffffff");
    expect(out).not.toMatch(/\n{3,}/);
  });
});

describe("pictures in web pages and markdown", () => {
  it("keeps images and captions from HTML as markdown", () => {
    const text = htmlToText(
      '<main><p>Intro text.</p><figure><img data-src="/a.png" src="/blank.gif" alt="The flow"><figcaption>Figure 1. Flow.</figcaption></figure><p>After.</p></main>',
    );
    expect(text).toContain("![The flow](/a.png)");
    expect(text).toMatch(/!\[The flow\]\(\/a\.png\)\n\nFigure 1\. Flow\./);
  });

  it("brings in inline pictures, drops unreachable ones, and leaves code alone", async () => {
    const pic = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#e33" } }).png().toBuffer();
    const md = [
      `![chart](data:image/png;base64,${pic.toString("base64")})`,
      "",
      "![local](./diagram.png)",
      "",
      "```md",
      "![syntax](./example.png)",
      "```",
    ].join("\n");
    const out = await resolveImages(md, null);
    expect(out.images).toHaveLength(1);
    expect(out.text).toContain(`![chart](source-image:${out.images[0]!.id})`);
    expect(out.text).not.toContain("./diagram.png");
    expect(out.text).toContain("![syntax](./example.png)");
    // A relative path is not a fetch, so nothing was unreached.
    expect(out.unreached).toBe(0);
  });

  it("counts pictures whose fetch failed, so the creator hears of them", async () => {
    const md = "Intro.\n\n![inside](http://127.0.0.1/a.png)\n\n![also](http://10.0.0.5/b.png)\n\nEnd.";
    const out = await resolveImages(md, null);
    expect(out.images).toHaveLength(0);
    expect(out.unreached).toBe(2);
    expect(out.text).not.toContain("127.0.0.1");
  });
});

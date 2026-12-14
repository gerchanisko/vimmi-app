import { describe, expect, it } from "vitest";
import {
  boxOf,
  canvasFromModel,
  emptyCanvas,
  fitItemTo,
  hitItem,
  isCanvasFrontmatter,
  itemBox,
  parseCanvasNote,
  sanitizeDoc,
  serializeCanvasNote,
  DEFAULT_STYLE,
  type CanvasDoc,
} from "../shared/canvas";
import { canvasFromTemplate, TEMPLATE_CATEGORIES, TEMPLATES } from "../shared/canvas-templates";
import { parseNote } from "../shared/markdown";
import { canvasSvg, itemSvg, wrapText } from "../src/lib/canvas-render";

const sample: CanvasDoc = {
  v: 1,
  width: 800,
  height: 600,
  background: "#ffffff",
  items: [
    { id: "a1", kind: "rect", x: 10, y: 20, w: 200, h: 100, text: "Ahoj #tag [[Odkaz]]", style: { fill: "#dbeafe", stroke: "#2563eb" } },
    { id: "a2", kind: "arrow", x: 220, y: 70, w: 100, h: -40, style: { strokeWidth: 3 } },
    { id: "a3", kind: "path", x: 300, y: 300, w: 50, h: 50, points: [0, 0, 25, 50, 50, 0], style: { fill: "none" } },
  ],
};

describe("canvas notes", () => {
  it("round-trips through the note and keeps the rest of the note", () => {
    const note = serializeCanvasNote(sample, null, "Moje plátno");
    expect(note).toContain("type: plátno");
    expect(note).toContain("# Moje plátno");
    const back = parseCanvasNote(note);
    expect(back.found).toBe(true);
    expect(back.title).toBe("Moje plátno");
    expect(back.doc).toEqual(sample);
    const edited = note.replace("# Moje plátno", "# Moje plátno\n\nPoznámka pod nadpisem.");
    const again = serializeCanvasNote({ ...sample, background: "#fef3c7" }, edited);
    expect(again).toContain("Poznámka pod nadpisem.");
    expect(parseCanvasNote(again).doc.background).toBe("#fef3c7");
  });

  it("is recognised by its type", () => {
    expect(isCanvasFrontmatter({ type: "plátno" })).toBe(true);
    expect(isCanvasFrontmatter({ type: "canvas" })).toBe(true);
    expect(isCanvasFrontmatter({ type: "kartičky" })).toBe(false);
  });

  it("does not leak tags, links or tasks from the drawing into the vault index", () => {
    const note = serializeCanvasNote(sample, null, "X");
    const body = note.replace(/^---[\s\S]*?---\n/, "");
    const meta = parseNote("Plátna/X.md", body, { type: "plátno" }, { mtime: 0, ctime: 0 });
    expect(meta.tags).toEqual([]);
    expect(meta.links).toEqual([]);
    expect(meta.tasks).toEqual([]);
  });

  it("sanitizes everything read from files or the AI", () => {
    const doc = sanitizeDoc({
      width: 99999,
      background: "url(javascript:alert(1))",
      items: [
        { kind: "script", x: 0 },
        { id: "a1", kind: "rect", x: "12", y: 1e9, w: -50, h: 10, style: { fill: "red;stroke:url(x)", fontSize: 999, font: "Comic", align: "justify" }, text: "<b>x</b>" },
        { id: "a1", kind: "text", x: 0, y: 0, w: 10, h: 10, text: "dup" },
        { kind: "path", points: [1, 2] },
      ],
    });
    expect(doc.width).toBe(5000);
    expect(doc.background).toBe("#ffffff");
    expect(doc.items).toHaveLength(2);
    const r = doc.items[0];
    expect(r).toMatchObject({ kind: "rect", x: 12, w: 50, h: 10, style: { fill: "#ffffff", fontSize: 200, font: "sans", align: "center" } });
    expect(doc.items[1].id).not.toBe("a1");
    // Text is escaped when drawn.
    expect(itemSvg(r)).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(itemSvg(r)).not.toContain("<b>");
  });

  it("broken or missing canvas JSON gives an empty canvas, not an error", () => {
    expect(parseCanvasNote("# Jen text").found).toBe(false);
    expect(parseCanvasNote("```vimmi-platno\n{nope\n```").doc.items).toEqual([]);
  });
});

describe("geometry", () => {
  it("hits shapes, lines and drawings", () => {
    expect(hitItem(sample.items[0], 100, 60)).toBe(true);
    expect(hitItem(sample.items[0], 400, 400)).toBe(false);
    expect(hitItem(sample.items[1], 270, 50)).toBe(true);
    expect(hitItem(sample.items[1], 270, 120)).toBe(false);
    expect(hitItem(sample.items[2], 312, 325)).toBe(true);
  });

  it("scales items into a new box", () => {
    const from = itemBox(sample.items[2]);
    const scaled = fitItemTo(sample.items[2], from, { x: 0, y: 0, w: 100, h: 100 });
    expect(scaled).toMatchObject({ x: 0, y: 0, w: 100, h: 100, points: [0, 0, 50, 100, 100, 0] });
    expect(boxOf(sample.items)).toEqual({ x: 10, y: 20, w: 340, h: 330 });
  });
});

describe("templates", () => {
  it("has many templates in every category", () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(40);
    for (const c of TEMPLATE_CATEGORIES) expect(TEMPLATES.some((t) => t.category === c)).toBe(true);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  for (const t of TEMPLATES) {
    it(`${t.category} / ${t.title}: valid, on the page, text fits`, () => {
      const doc = canvasFromTemplate(t);
      // Survives sanitizing unchanged (nothing dropped).
      expect(sanitizeDoc(JSON.parse(JSON.stringify(doc))).items).toHaveLength(doc.items.length);
      for (const it of doc.items) {
        const b = itemBox(it);
        expect(b.x, `${it.kind} "${it.text ?? ""}" x`).toBeGreaterThanOrEqual(-1);
        expect(b.y, `${it.kind} "${it.text ?? ""}" y`).toBeGreaterThanOrEqual(-1);
        expect(b.x + b.w, `${it.kind} "${it.text ?? ""}" right edge`).toBeLessThanOrEqual(doc.width + 1);
        expect(b.y + b.h, `${it.kind} "${it.text ?? ""}" bottom edge`).toBeLessThanOrEqual(doc.height + 1);
        if (!it.text) continue;
        const s = { ...DEFAULT_STYLE, ...it.style };
        const inner = it.kind === "text" ? b.w - 4 : it.kind === "ellipse" ? b.w * 0.7 : it.kind === "triangle" ? b.w * 0.5 : b.w - 28;
        const lines = wrapText(it.text, s, inner);
        const needed = lines.length * s.fontSize * 1.25;
        const room = it.kind === "triangle" ? b.h * 0.65 : b.h;
        expect(needed, `text "${it.text.slice(0, 40)}" needs ${Math.round(needed)}px, has ${Math.round(room)}px`).toBeLessThanOrEqual(room + s.fontSize * 0.6);
      }
      expect(canvasSvg(doc)).toMatch(/^<svg/);
    });
  }
});

describe("canvas from the AI", () => {
  it("reads the JSON even in a fence, drops drawings and fits it into the page", () => {
    const reply =
      'Tady:\n```json\n{"title":"Ohmův zákon","items":[{"kind":"text","x":40,"y":30,"w":500,"h":60,"text":"Ohmův zákon"},{"kind":"rect","x":1500,"y":900,"w":400,"h":200,"text":"Mimo"},{"kind":"path","points":[0,0,10,10]}]}\n```';
    const { title, doc } = canvasFromModel(reply, 1123, 794);
    expect(title).toBe("Ohmův zákon");
    expect(doc.items.map((i) => i.kind)).toEqual(["text", "rect"]);
    const box = boxOf(doc.items)!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w).toBeLessThanOrEqual(1123);
    expect(box.y + box.h).toBeLessThanOrEqual(794);
  });

  it("fails clearly on unusable replies", () => {
    expect(() => canvasFromModel("Promiň.", 800, 600)).toThrow(/správném tvaru/);
    expect(() => canvasFromModel('{"items":[]}', 800, 600)).toThrow(/nic použitelného/);
    expect(emptyCanvas().items).toEqual([]);
  });
});

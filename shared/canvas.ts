// Plátno (canvas): a page you lay out like in Canva, with shapes, text, arrows and drawing.
// A canvas is an ordinary note, so it syncs, keeps history and can be renamed like any note:
//
//   ---
//   type: plátno
//   ---
//   # Newtonovy zákony
//
//   ```vimmi-platno
//   {"v":1,"width":1123,"height":794,"background":"#ffffff","items":[
//   {"id":"a1","kind":"rect","x":40,"y":40,"w":300,"h":120,"text":"…","style":{…}},
//   …
//   ]}
//   ```
//
// One item per line keeps sync diffs and history small. Everything read from a file or from the AI
// goes through sanitizeDoc, so a canvas can never carry anything but shapes, text and colours.

export type ItemKind = "rect" | "ellipse" | "triangle" | "line" | "arrow" | "text" | "path";
export type FontKey = "sans" | "serif" | "hand" | "mono";
export type Align = "left" | "center" | "right";

export interface ItemStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  color: string;
  fontSize: number;
  font: FontKey;
  bold: boolean;
  align: Align;
  radius: number;
  opacity: number;
  dash: boolean;
}

export interface CanvasItem {
  id: string;
  kind: ItemKind;
  /** Top-left corner; for line and arrow the start point. */
  x: number;
  y: number;
  /** Size; for line and arrow the vector to the end point (may be negative). */
  w: number;
  h: number;
  text?: string;
  /** Freehand drawing: x,y pairs relative to (x, y), within w × h. */
  points?: number[];
  style: Partial<ItemStyle>;
}

export interface CanvasDoc {
  v: 1;
  width: number;
  height: number;
  background: string;
  items: CanvasItem[];
}

export const CANVAS_FENCE = "vimmi-platno";
export const CANVAS_FOLDER = "Plátna";

export const DEFAULT_STYLE: ItemStyle = {
  fill: "#ffffff",
  stroke: "#1f2933",
  strokeWidth: 2,
  color: "#1f2933",
  fontSize: 22,
  font: "sans",
  bold: false,
  align: "center",
  radius: 12,
  opacity: 1,
  dash: false,
};

export const FONTS: Record<FontKey, { label: string; css: string }> = {
  sans: { label: "Bezpatkové", css: 'Inter, "Segoe UI", system-ui, -apple-system, Roboto, sans-serif' },
  serif: { label: "Patkové", css: 'Georgia, "Times New Roman", serif' },
  hand: { label: "Ručně psané", css: '"Comic Neue", "Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive' },
  mono: { label: "Strojové", css: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace' },
};

export const PAGE_SIZES: { id: string; label: string; width: number; height: number }[] = [
  { id: "a4-landscape", label: "A4 na šířku", width: 1123, height: 794 },
  { id: "a4-portrait", label: "A4 na výšku", width: 794, height: 1123 },
  { id: "slide", label: "Snímek 16 : 9", width: 1280, height: 720 },
  { id: "square", label: "Čtverec", width: 1080, height: 1080 },
  { id: "story", label: "Příběh 9 : 16", width: 1080, height: 1920 },
];

/** Colours offered in the style panel (and suggested to the AI). */
export const PALETTE = [
  "#ffffff", "#1f2933", "#6b7280", "#e5e7eb",
  "#fde68a", "#fca5a5", "#f9a8d4", "#c4b5fd", "#93c5fd", "#99f6e4", "#bbf7d0", "#fed7aa",
  "#d97706", "#dc2626", "#db2777", "#7c3aed", "#2563eb", "#0d9488", "#16a34a", "#ea580c",
];

const KINDS: ItemKind[] = ["rect", "ellipse", "triangle", "line", "arrow", "text", "path"];

export function isCanvasFrontmatter(fm: Record<string, unknown> | undefined): boolean {
  const t = typeof fm?.type === "string" ? fm.type.toLowerCase() : "";
  return t === "plátno" || t === "platno" || t === "canvas";
}

export function emptyCanvas(width = 1123, height = 794): CanvasDoc {
  return { v: 1, width, height, background: "#ffffff", items: [] };
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 9);
}

// ---------- sanitizing ----------

const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent|none)$/i;
const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback;
};
const color = (v: unknown, fallback: string) => (typeof v === "string" && COLOR.test(v.trim()) ? v.trim().toLowerCase() : fallback);

function sanitizeStyle(raw: unknown): Partial<ItemStyle> {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Partial<ItemStyle> = {};
  if (s.fill !== undefined) out.fill = color(s.fill, DEFAULT_STYLE.fill);
  if (s.stroke !== undefined) out.stroke = color(s.stroke, DEFAULT_STYLE.stroke);
  if (s.color !== undefined) out.color = color(s.color, DEFAULT_STYLE.color);
  if (s.strokeWidth !== undefined) out.strokeWidth = num(s.strokeWidth, 0, 40, DEFAULT_STYLE.strokeWidth);
  if (s.fontSize !== undefined) out.fontSize = num(s.fontSize, 6, 200, DEFAULT_STYLE.fontSize);
  if (s.radius !== undefined) out.radius = num(s.radius, 0, 500, DEFAULT_STYLE.radius);
  if (s.opacity !== undefined) out.opacity = num(s.opacity, 0.05, 1, 1);
  if (s.font !== undefined) out.font = (Object.keys(FONTS) as FontKey[]).includes(s.font as FontKey) ? (s.font as FontKey) : "sans";
  if (s.align !== undefined) out.align = ["left", "center", "right"].includes(s.align as string) ? (s.align as Align) : "center";
  if (s.bold !== undefined) out.bold = Boolean(s.bold);
  if (s.dash !== undefined) out.dash = Boolean(s.dash);
  return out;
}

export function sanitizeItem(raw: unknown, limit = { width: 5000, height: 5000 }): CanvasItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kind = KINDS.includes(o.kind as ItemKind) ? (o.kind as ItemKind) : null;
  if (!kind) return null;
  const span = Math.max(limit.width, limit.height) * 2;
  const item: CanvasItem = {
    id: typeof o.id === "string" && /^[\w-]{1,24}$/.test(o.id) ? o.id : newId(),
    kind,
    x: num(o.x, -span, span, 0),
    y: num(o.y, -span, span, 0),
    w: num(o.w, -span, span, 100),
    h: num(o.h, -span, span, 60),
    style: sanitizeStyle(o.style),
  };
  if (kind !== "line" && kind !== "arrow") {
    item.w = Math.max(4, Math.abs(item.w));
    item.h = Math.max(4, Math.abs(item.h));
  }
  if (typeof o.text === "string" && o.text.trim()) item.text = o.text.slice(0, 4000);
  if (kind === "path") {
    const pts = Array.isArray(o.points) ? o.points.slice(0, 8000).map((p) => num(p, -span, span, 0)) : [];
    if (pts.length < 4) return null;
    item.points = pts.length % 2 ? pts.slice(0, -1) : pts;
  }
  return item;
}

export function sanitizeDoc(raw: unknown): CanvasDoc {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const doc = emptyCanvas(num(o.width, 200, 5000, 1123), num(o.height, 200, 5000, 794));
  doc.background = color(o.background, "#ffffff");
  const seen = new Set<string>();
  for (const it of Array.isArray(o.items) ? o.items.slice(0, 3000) : []) {
    const item = sanitizeItem(it, doc);
    if (!item) continue;
    if (seen.has(item.id)) item.id = newId();
    seen.add(item.id);
    doc.items.push(item);
  }
  return doc;
}

// ---------- file format ----------

/** The canvas inside a note, or an empty one when the note has none yet. */
export function parseCanvasNote(content: string): { doc: CanvasDoc; title: string | null; found: boolean } {
  const title = content.match(/^# (.+)$/m)?.[1]?.trim() ?? null;
  const m = content.match(new RegExp("```" + CANVAS_FENCE + "\\s*\\n([\\s\\S]*?)\\n```"));
  if (!m) return { doc: emptyCanvas(), title, found: false };
  try {
    return { doc: sanitizeDoc(JSON.parse(m[1])), title, found: true };
  } catch {
    return { doc: emptyCanvas(), title, found: false };
  }
}

export function stringifyCanvas(doc: CanvasDoc): string {
  const head = JSON.stringify({ v: 1, width: doc.width, height: doc.height, background: doc.background });
  const items = doc.items.map((it) => JSON.stringify(it)).join(",\n");
  return `${head.slice(0, -1)},"items":[${items ? "\n" + items + "\n" : ""}]}`;
}

/** The note with its canvas replaced (or a new canvas note when `content` is empty). */
export function serializeCanvasNote(doc: CanvasDoc, content: string | null, title = "Plátno"): string {
  const block = "```" + CANVAS_FENCE + "\n" + stringifyCanvas(doc) + "\n```";
  if (content && new RegExp("```" + CANVAS_FENCE + "\\s*\\n[\\s\\S]*?\\n```").test(content)) {
    return content.replace(new RegExp("```" + CANVAS_FENCE + "\\s*\\n[\\s\\S]*?\\n```"), () => block);
  }
  if (content && content.trim()) return `${content.replace(/\s*$/, "")}\n\n${block}\n`;
  return `---\ntype: plátno\n---\n\n# ${title.replace(/\s+/g, " ").trim()}\n\n${block}\n`;
}

export function canvasPath(title: string, exists: (p: string) => boolean): string {
  const clean = title.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "Plátno";
  for (let i = 1; ; i++) {
    const p = `${CANVAS_FOLDER}/${clean}${i > 1 ? ` ${i}` : ""}.md`;
    if (!exists(p)) return p;
  }
}

// ---------- geometry ----------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The item's box with positive width and height. */
export function itemBox(it: CanvasItem): Box {
  const x = Math.min(it.x, it.x + it.w);
  const y = Math.min(it.y, it.y + it.h);
  return { x, y, w: Math.abs(it.w), h: Math.abs(it.h) };
}

export function boxOf(items: CanvasItem[]): Box | null {
  if (!items.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const it of items) {
    const b = itemBox(it);
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Whether the point (in page units) touches the item. */
export function hitItem(it: CanvasItem, px: number, py: number, tolerance = 6): boolean {
  const s = { ...DEFAULT_STYLE, ...it.style };
  const tol = tolerance + (s.strokeWidth || 0) / 2;
  if (it.kind === "line" || it.kind === "arrow") return distToSegment(px, py, it.x, it.y, it.x + it.w, it.y + it.h) <= tol;
  if (it.kind === "path" && it.points) {
    for (let i = 2; i < it.points.length; i += 2) {
      if (distToSegment(px, py, it.x + it.points[i - 2], it.y + it.points[i - 1], it.x + it.points[i], it.y + it.points[i + 1]) <= tol) return true;
    }
    return false;
  }
  const b = itemBox(it);
  return px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol;
}

/** Moves and scales an item so its box becomes `to` (paths and lines scale their points). */
export function fitItemTo(it: CanvasItem, from: Box, to: Box): CanvasItem {
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  const mapX = (x: number) => to.x + (x - from.x) * sx;
  const mapY = (y: number) => to.y + (y - from.y) * sy;
  if (it.kind === "line" || it.kind === "arrow") {
    const x2 = mapX(it.x + it.w), y2 = mapY(it.y + it.h);
    const x = mapX(it.x), y = mapY(it.y);
    return { ...it, x, y, w: x2 - x, h: y2 - y };
  }
  const b = itemBox(it);
  const nx = mapX(b.x), ny = mapY(b.y);
  const next: CanvasItem = { ...it, x: nx, y: ny, w: Math.max(4, b.w * sx), h: Math.max(4, b.h * sy) };
  if (it.points) next.points = it.points.map((p, i) => (i % 2 ? p * sy : p * sx));
  return next;
}

/** Simplifies a freehand stroke (keeps points at least `minDist` apart). */
export function thinPoints(points: number[], minDist = 2.5): number[] {
  if (points.length <= 4) return points;
  const out = [points[0], points[1]];
  for (let i = 2; i < points.length; i += 2) {
    const lx = out[out.length - 2], ly = out[out.length - 1];
    if (Math.hypot(points[i] - lx, points[i + 1] - ly) >= minDist || i === points.length - 2) out.push(points[i], points[i + 1]);
  }
  return out;
}

// ---------- AI ----------

export const CANVAS_AI_SYSTEM = `You lay out study posters and worksheets ("šablony") on a page for the Vimmi notes app, for Czech pupils.

Return ONLY a JSON object, no other text and no code fences:
{"title": "short title", "items": [ ... ]}

Each item:
{"kind": "rect" | "ellipse" | "triangle" | "line" | "arrow" | "text", "x": number, "y": number, "w": number, "h": number, "text": "optional", "style": {...}}
- Coordinates are in pixels on the page (0,0 is the top-left corner). Everything must fit inside the page with a margin of at least 30.
- rect, ellipse, triangle and text: x, y is the top-left corner, w and h the size. Text inside a shape is centred in it.
- line and arrow: x, y is the start, w and h the vector to the end (the end is at x + w, y + h).
- style keys (all optional): fill, stroke, color (text colour) as #rrggbb; strokeWidth 0–8; fontSize 12–72; font "sans" | "serif" | "hand" | "mono"; bold true/false; align "left" | "center" | "right"; radius (rounded corners) 0–40; dash true/false.
- Use a calm palette with 2–3 colours, for example soft fills ${PALETTE.slice(4, 12).join(", ")} with dark text #1f2933.

Rules:
- A clear title at the top, then the content in boxes; arrows where something follows from something.
- Content must be correct and in Czech, with correct spelling. Formulas in plain text with Unicode (e.g. F = m · a, v = s / t, c² = a² + b², ρ = m / V).
- Text must fit its box: about (w / (fontSize · 0.55)) characters per line, lines are fontSize · 1.25 high.
- Leave empty boxes (with a label like "Doplň:") where the pupil should write, when it makes sense.
- At most 60 items.`;

export function canvasPrompt(request: string, width: number, height: number): string {
  return `Page size: ${width} × ${height} px.\n\nMake this: ${request.trim()}\n\nReturn the JSON object only.`;
}

/** Turns the AI's reply into a sanitized canvas that fits the page. */
export function canvasFromModel(reply: string, width: number, height: number): { title: string; doc: CanvasDoc } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI nevrátila plátno ve správném tvaru. Zkus to znovu.");
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new Error("AI nevrátila plátno ve správném tvaru. Zkus to znovu.");
  }
  const doc = sanitizeDoc({ width, height, background: "#ffffff", items: Array.isArray(parsed.items) ? parsed.items.slice(0, 120) : [] });
  doc.items = doc.items.filter((it) => it.kind !== "path");
  if (!doc.items.length) throw new Error("AI nenakreslila nic použitelného. Zkus popsat šablonu jinak.");
  // Scale everything into the page when the AI overshot it.
  const box = boxOf(doc.items)!;
  const margin = 24;
  if (box.x < 0 || box.y < 0 || box.x + box.w > width || box.y + box.h > height) {
    const scale = Math.min(1, (width - 2 * margin) / box.w, (height - 2 * margin) / box.h);
    const to = { x: margin + Math.max(0, (width - 2 * margin - box.w * scale) / 2), y: margin, w: box.w * scale, h: box.h * scale };
    doc.items = doc.items.map((it) => fitItemTo(it, box, to));
  }
  const title = typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim().slice(0, 80) : "Plátno od AI";
  return { title, doc };
}

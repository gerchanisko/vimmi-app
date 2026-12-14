// Draws a canvas (shared/canvas.ts) as SVG markup. The same output is used by the editor, the
// read-only view, the template previews and the PNG export, so all of them look the same.
import { DEFAULT_STYLE, FONTS, type CanvasDoc, type CanvasItem, type ItemStyle } from "../../shared/canvas";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => String(Math.round(v * 100) / 100);

// ---------- measuring text ----------

let ctx: CanvasRenderingContext2D | null | undefined;
function measure(text: string, s: ItemStyle): number {
  if (ctx === undefined) ctx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (!ctx) return text.length * s.fontSize * 0.55;
  ctx.font = `${s.bold ? 700 : 400} ${s.fontSize}px ${FONTS[s.font].css}`;
  return ctx.measureText(text).width;
}

/** Breaks text into lines that fit `width` (explicit line breaks are kept; long words are split). */
export function wrapText(text: string, s: ItemStyle, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let lineText = "";
    for (const word of words) {
      const next = lineText + word;
      if (!lineText || measure(next.trimEnd(), s) <= width) {
        lineText = next;
        continue;
      }
      out.push(lineText.trimEnd());
      lineText = word.trimStart();
      // A single word longer than the line: split it by letters.
      while (lineText && measure(lineText, s) > width && lineText.length > 1) {
        let cut = lineText.length - 1;
        while (cut > 1 && measure(lineText.slice(0, cut), s) > width) cut--;
        out.push(lineText.slice(0, cut));
        lineText = lineText.slice(cut);
      }
    }
    out.push(lineText.trimEnd());
  }
  return out;
}

// ---------- items ----------

function strokeAttrs(s: ItemStyle): string {
  if (!s.strokeWidth || s.stroke === "none" || s.stroke === "transparent") return ' stroke="none"';
  const dash = s.dash ? ` stroke-dasharray="${n(s.strokeWidth * 3)} ${n(s.strokeWidth * 2)}"` : "";
  return ` stroke="${s.stroke}" stroke-width="${n(s.strokeWidth)}" stroke-linejoin="round" stroke-linecap="round"${dash}`;
}

function textSvg(it: CanvasItem, s: ItemStyle): string {
  if (!it.text) return "";
  const box = { x: Math.min(it.x, it.x + it.w), y: Math.min(it.y, it.y + it.h), w: Math.abs(it.w), h: Math.abs(it.h) };
  // The area text may use inside each shape.
  let pad = it.kind === "text" ? 2 : 14;
  let width = box.w - 2 * pad;
  let top = box.y;
  let height = box.h;
  if (it.kind === "ellipse") {
    pad = box.w * 0.15;
    width = box.w * 0.7;
  } else if (it.kind === "triangle") {
    pad = box.w * 0.25;
    width = box.w * 0.5;
    top = box.y + box.h * 0.35;
    height = box.h * 0.65;
  }
  const lines = wrapText(it.text, s, Math.max(10, width));
  const lh = s.fontSize * 1.25;
  const total = lines.length * lh;
  const y0 = it.kind === "text" ? top + s.fontSize : top + Math.max(0, (height - total) / 2) + s.fontSize * 0.98;
  const anchor = s.align === "left" ? "start" : s.align === "right" ? "end" : "middle";
  const x = s.align === "left" ? box.x + pad : s.align === "right" ? box.x + box.w - pad : box.x + box.w / 2;
  const spans = lines.map((l, i) => `<tspan x="${n(x)}" y="${n(y0 + i * lh)}">${esc(l || " ")}</tspan>`).join("");
  return `<text font-family="${esc(FONTS[s.font].css)}" font-size="${n(s.fontSize)}" font-weight="${s.bold ? 700 : 400}" fill="${s.color}" text-anchor="${anchor}" xml:space="preserve">${spans}</text>`;
}

function pathD(it: CanvasItem): string {
  const p = it.points ?? [];
  const pt = (i: number) => `${n(it.x + p[i])} ${n(it.y + p[i + 1])}`;
  if (p.length < 4) return "";
  // Few points: straight segments (drawn shapes); many: a smooth freehand curve through midpoints.
  if (p.length <= 16) {
    let d = `M ${pt(0)}`;
    for (let i = 2; i < p.length; i += 2) d += ` L ${pt(i)}`;
    return d;
  }
  let d = `M ${pt(0)}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = it.x + (p[i] + p[i + 2]) / 2, my = it.y + (p[i + 1] + p[i + 3]) / 2;
    d += ` Q ${pt(i)} ${n(mx)} ${n(my)}`;
  }
  return d + ` L ${pt(p.length - 2)}`;
}

export function itemSvg(it: CanvasItem): string {
  const s: ItemStyle = { ...DEFAULT_STYLE, ...it.style };
  const op = s.opacity < 1 ? ` opacity="${n(s.opacity)}"` : "";
  const fill = s.fill === "none" ? "transparent" : s.fill;
  const x = Math.min(it.x, it.x + it.w), y = Math.min(it.y, it.y + it.h), w = Math.abs(it.w), h = Math.abs(it.h);
  let shape = "";
  switch (it.kind) {
    case "rect":
      shape = `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(s.radius, w / 2, h / 2))}" fill="${fill}"${strokeAttrs(s)}/>`;
      break;
    case "ellipse":
      shape = `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" fill="${fill}"${strokeAttrs(s)}/>`;
      break;
    case "triangle":
      shape = `<polygon points="${n(x + w / 2)},${n(y)} ${n(x + w)},${n(y + h)} ${n(x)},${n(y + h)}" fill="${fill}"${strokeAttrs(s)}/>`;
      break;
    case "line":
    case "arrow": {
      const x2 = it.x + it.w, y2 = it.y + it.h;
      const sw = Math.max(1, s.strokeWidth);
      shape = `<line x1="${n(it.x)}" y1="${n(it.y)}" x2="${n(x2)}" y2="${n(y2)}"${strokeAttrs({ ...s, strokeWidth: sw })}/>`;
      if (it.kind === "arrow") {
        const len = Math.hypot(it.w, it.h) || 1;
        const ux = it.w / len, uy = it.h / len;
        const size = Math.min(len * 0.6, 8 + sw * 3.2);
        const bx = x2 - ux * size, by = y2 - uy * size;
        const px = -uy * size * 0.55, py = ux * size * 0.55;
        shape += `<polygon points="${n(x2)},${n(y2)} ${n(bx + px)},${n(by + py)} ${n(bx - px)},${n(by - py)}" fill="${s.stroke}" stroke="${s.stroke}" stroke-width="1" stroke-linejoin="round"/>`;
      }
      break;
    }
    case "path":
      shape = `<path d="${pathD(it)}" fill="${fill === "#ffffff" && !it.style.fill ? "none" : fill}"${strokeAttrs(s)}/>`;
      break;
    case "text":
      shape = "";
      break;
  }
  return `<g data-id="${esc(it.id)}"${op}>${shape}${textSvg(it, s)}</g>`;
}

export function canvasSvg(doc: CanvasDoc, opts: { width?: number; height?: number; grid?: boolean } = {}): string {
  const grid = opts.grid
    ? `<defs><pattern id="vimmi-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#000" stroke-opacity="0.07" stroke-width="1"/></pattern></defs><rect width="100%" height="100%" fill="url(#vimmi-grid)"/>`
    : "";
  const size = opts.width ? ` width="${n(opts.width)}" height="${n(opts.height ?? (opts.width * doc.height) / doc.width)}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}"${size}><rect width="${doc.width}" height="${doc.height}" fill="${doc.background}"/>${grid}${doc.items.map(itemSvg).join("")}</svg>`;
}

/** The canvas as a PNG (twice the page size, for sharp prints). */
export async function canvasPng(doc: CanvasDoc, scale = 2): Promise<Uint8Array> {
  const svg = canvasSvg(doc, { width: doc.width * scale, height: doc.height * scale });
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Obrázek plátna se nepodařilo vykreslit."));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = doc.width * scale;
    c.height = doc.height * scale;
    c.getContext("2d")!.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (!blob) throw new Error("PNG se nepodařilo vytvořit.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

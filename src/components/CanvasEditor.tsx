// The canvas editor (plátno): shapes, text, arrows, freehand drawing, styles and page size, like a
// small Canva. The canvas lives in the note as JSON (shared/canvas.ts); every finished change is
// written back through onChange, so autosave, sync and history work as for any note.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  boxOf,
  DEFAULT_STYLE,
  FONTS,
  fitItemTo,
  hitItem,
  itemBox,
  newId,
  PAGE_SIZES,
  PALETTE,
  parseCanvasNote,
  sanitizeDoc,
  serializeCanvasNote,
  stringifyCanvas,
  thinPoints,
  type Box,
  type CanvasDoc,
  type CanvasItem,
  type FontKey,
  type ItemKind,
  type ItemStyle,
} from "../../shared/canvas";
import { basename } from "../../shared/markdown";
import { canvasPng, canvasSvg, itemSvg } from "../lib/canvas-render";
import { confirm, errorText, toast } from "../lib/store";
import { CanvasAiDialog, TemplateDialog } from "./Canvases";
import { Icon } from "./Icon";

type Tool = "select" | "hand" | "text" | "rect" | "ellipse" | "triangle" | "line" | "arrow" | "pen" | "eraser";

const TOOLS: { id: Tool; icon: string; label: string; key: string }[] = [
  { id: "select", icon: "pointer", label: "Vybrat a posunout", key: "V" },
  { id: "hand", icon: "hand", label: "Posouvat plátno", key: "H" },
  { id: "text", icon: "type", label: "Text", key: "T" },
  { id: "rect", icon: "square", label: "Obdélník", key: "R" },
  { id: "ellipse", icon: "circle", label: "Elipsa", key: "O" },
  { id: "triangle", icon: "triangle", label: "Trojúhelník", key: "Y" },
  { id: "line", icon: "minus", label: "Čára", key: "L" },
  { id: "arrow", icon: "arrow-tool", label: "Šipka", key: "A" },
  { id: "pen", icon: "pencil", label: "Kreslit", key: "P" },
  { id: "eraser", icon: "eraser", label: "Guma", key: "E" },
];

/** Style for new items of each kind (the last used colours carry over in `brush`). */
function styleFor(kind: ItemKind, brush: Partial<ItemStyle>): Partial<ItemStyle> {
  switch (kind) {
    case "text":
      return { fontSize: brush.fontSize ?? 24, color: brush.color ?? DEFAULT_STYLE.color, font: brush.font ?? "sans", align: "left" };
    case "line":
    case "arrow":
      return { stroke: brush.stroke ?? DEFAULT_STYLE.stroke, strokeWidth: Math.max(2, brush.strokeWidth ?? 3) };
    case "path":
      return { stroke: brush.stroke ?? DEFAULT_STYLE.stroke, strokeWidth: Math.max(1, brush.strokeWidth ?? 3), fill: "none" };
    default:
      return { fill: brush.fill ?? "#dbeafe", stroke: brush.stroke ?? "#2563eb", strokeWidth: brush.strokeWidth ?? 2, color: brush.color ?? DEFAULT_STYLE.color, fontSize: brush.fontSize ?? 22, font: brush.font ?? "sans" };
  }
}

type Drag =
  | { type: "move"; start: [number, number]; orig: CanvasItem[] }
  | { type: "resize"; handle: string; start: [number, number]; orig: CanvasItem[]; box: Box }
  | { type: "end"; which: "a" | "b"; orig: CanvasItem }
  | { type: "create"; id: string; start: [number, number] }
  | { type: "pen"; id: string; points: number[] }
  | { type: "marquee"; start: [number, number]; now: [number, number]; add: boolean }
  | { type: "erase" }
  | { type: "pan"; start: [number, number]; scroll: [number, number] };

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export default function CanvasEditor({ path, value, onChange, active }: { path: string; value: string; onChange: (v: string) => void; active: boolean }) {
  const parsed = useMemo(() => parseCanvasNote(value), [value]);
  const [doc, setDoc] = useState<CanvasDoc>(parsed.doc);
  const [sel, setSel] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState(1);
  const [grid, setGrid] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  // The current drag also lives in a ref: pointer events can arrive faster than React re-renders.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [dialog, setDialog] = useState<null | "templates" | "ai">(null);
  const [brush, setBrush] = useState<Partial<ItemStyle>>({});
  const history = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const lastSaved = useRef(stringifyCanvas(parsed.doc));
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const clipboard = useRef<CanvasItem[]>([]);
  const docRef = useRef(doc);
  docRef.current = doc;
  /** Changes during a drag: applied to the ref at once (events can outrun rendering) and to the state. */
  const live = (fn: (d: CanvasDoc) => CanvasDoc) => {
    const next = fn(docRef.current);
    docRef.current = next;
    setDoc(next);
  };

  // The note changed outside the editor (sync, history, another window): take it over.
  useEffect(() => {
    const incoming = stringifyCanvas(parsed.doc);
    if (incoming !== lastSaved.current) {
      lastSaved.current = incoming;
      setDoc(parsed.doc);
      setSel([]);
    }
  }, [parsed]);

  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const z = Math.min((el.clientWidth - 48) / docRef.current.width, (el.clientHeight - 48) / docRef.current.height);
    setZoom(Math.max(0.1, Math.min(2, z)));
  }, []);
  useEffect(() => {
    fit();
    const ro = new ResizeObserver(() => fit());
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [fit, doc.width, doc.height]);

  /** Finishes a change: undo step + write into the note. */
  const commit = useCallback(
    (raw: CanvasDoc, before: CanvasDoc = docRef.current) => {
      // Normalised the way it is read back (rounded numbers), so the saved note never looks like an outside change.
      const next = sanitizeDoc(JSON.parse(stringifyCanvas(raw)));
      const prev = stringifyCanvas(before);
      const text = stringifyCanvas(next);
      setDoc(next);
      if (text === lastSaved.current) return;
      history.current.past.push(prev);
      if (history.current.past.length > 150) history.current.past.shift();
      history.current.future = [];
      lastSaved.current = text;
      onChange(serializeCanvasNote(next, value, parsed.title ?? basename(path)));
    },
    [onChange, value, parsed.title, path],
  );

  const restore = (text: string) => {
    const next = parseCanvasNote("```vimmi-platno\n" + text + "\n```").doc;
    lastSaved.current = text;
    setDoc(next);
    setSel((s) => s.filter((id) => next.items.some((it) => it.id === id)));
    onChange(serializeCanvasNote(next, value, parsed.title ?? basename(path)));
  };
  const undo = () => {
    const prev = history.current.past.pop();
    if (prev === undefined) return;
    history.current.future.push(stringifyCanvas(docRef.current));
    restore(prev);
  };
  const redo = () => {
    const next = history.current.future.pop();
    if (next === undefined) return;
    history.current.past.push(stringifyCanvas(docRef.current));
    restore(next);
  };

  const selected = doc.items.filter((it) => sel.includes(it.id));
  const update = (fn: (it: CanvasItem) => CanvasItem, ids = sel) => commit({ ...doc, items: doc.items.map((it) => (ids.includes(it.id) ? fn(it) : it)) });
  const setStyle = (patch: Partial<ItemStyle>) => {
    setBrush((b) => ({ ...b, ...patch }));
    if (sel.length) update((it) => ({ ...it, style: { ...it.style, ...patch } }));
  };
  const remove = () => {
    if (!sel.length) return;
    commit({ ...doc, items: doc.items.filter((it) => !sel.includes(it.id)) });
    setSel([]);
  };
  const duplicate = (items = selected, offset = 24) => {
    if (!items.length) return;
    const copies = items.map((it) => ({ ...it, id: newId(), x: it.x + offset, y: it.y + offset, style: { ...it.style } }));
    commit({ ...doc, items: [...doc.items, ...copies] });
    setSel(copies.map((c) => c.id));
  };
  const reorder = (front: boolean) => {
    const picked = doc.items.filter((it) => sel.includes(it.id));
    const rest = doc.items.filter((it) => !sel.includes(it.id));
    commit({ ...doc, items: front ? [...rest, ...picked] : [...picked, ...rest] });
  };

  // ---------- pointer ----------

  const toPage = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom];
  };
  const snap = (v: number) => (grid ? Math.round(v / 10) * 10 : v);
  const topHit = (x: number, y: number) => [...doc.items].reverse().find((it) => hitItem(it, x, y, 6 / zoom));

  /** The canvas before the current drag (or text edit), for the undo step. */
  const before = useRef<CanvasDoc | null>(null);
  const penPoints = useRef<number[]>([]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (editing) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    before.current = docRef.current;
    const [x, y] = toPage(e);
    const handle = (e.target as Element).getAttribute?.("data-handle");
    if (tool === "hand" || e.button === 1) {
      setDrag({ type: "pan", start: [e.clientX, e.clientY], scroll: [wrapRef.current!.scrollLeft, wrapRef.current!.scrollTop] });
      return;
    }
    if (tool === "select") {
      if (handle && selected.length) {
        if (handle === "a" || handle === "b") setDrag({ type: "end", which: handle, orig: selected[0] });
        else setDrag({ type: "resize", handle, start: [x, y], orig: selected, box: boxOf(selected)! });
        return;
      }
      const hit = topHit(x, y);
      if (hit) {
        const next = e.shiftKey ? (sel.includes(hit.id) ? sel.filter((s) => s !== hit.id) : [...sel, hit.id]) : sel.includes(hit.id) ? sel : [hit.id];
        setSel(next);
        setDrag({ type: "move", start: [x, y], orig: doc.items.filter((it) => next.includes(it.id)) });
      } else {
        if (!e.shiftKey) setSel([]);
        setDrag({ type: "marquee", start: [x, y], now: [x, y], add: e.shiftKey });
      }
      return;
    }
    if (tool === "eraser") {
      const hit = topHit(x, y);
      if (hit) live((d) => ({ ...d, items: d.items.filter((it) => it.id !== hit.id) }));
      setDrag({ type: "erase" });
      return;
    }
    if (tool === "pen") {
      const id = newId();
      const item: CanvasItem = { id, kind: "path", x, y, w: 4, h: 4, points: [0, 0, 0.01, 0.01], style: styleFor("path", brush) };
      live((d) => ({ ...d, items: [...d.items, item] }));
      penPoints.current = [x, y];
      setDrag({ type: "pen", id, points: [x, y] });
      return;
    }
    // A new shape, text or line: drag out its size.
    const kind = tool as ItemKind;
    const id = newId();
    const sx = snap(x), sy = snap(y);
    const item: CanvasItem = { id, kind, x: sx, y: sy, w: kind === "line" || kind === "arrow" ? 0 : 4, h: kind === "line" || kind === "arrow" ? 0 : 4, style: styleFor(kind, brush) };
    live((d) => ({ ...d, items: [...d.items, item] }));
    setSel([id]);
    setDrag({ type: "create", id, start: [sx, sy] });
  };


  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const [x, y] = toPage(e);
    if (drag.type === "pan") {
      wrapRef.current!.scrollLeft = drag.scroll[0] - (e.clientX - drag.start[0]);
      wrapRef.current!.scrollTop = drag.scroll[1] - (e.clientY - drag.start[1]);
      return;
    }
    if (drag.type === "erase") {
      const hit = topHit(x, y);
      if (hit) live((d) => ({ ...d, items: d.items.filter((it) => it.id !== hit.id) }));
      return;
    }
    if (drag.type === "marquee") {
      setDrag({ ...drag, now: [x, y] });
      return;
    }
    if (drag.type === "pen") {
      // Collected in a ref: several moves can arrive before React renders again.
      penPoints.current.push(x, y);
      const pts = penPoints.current;
      const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      const rel = pts.map((p, i) => (i % 2 ? p - minY : p - minX));
      live((d) => ({ ...d, items: d.items.map((it) => (it.id === drag.id ? { ...it, x: minX, y: minY, w: Math.max(4, Math.max(...xs) - minX), h: Math.max(4, Math.max(...ys) - minY), points: rel } : it)) }));
      return;
    }
    if (drag.type === "create") {
      const [sx, sy] = drag.start;
      const ex = snap(x), ey = snap(y);
      live((d) => ({
        ...d,
        items: d.items.map((it) => {
          if (it.id !== drag.id) return it;
          if (it.kind === "line" || it.kind === "arrow") {
            let dx = ex - sx, dy = ey - sy;
            if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
            return { ...it, w: dx, h: dy };
          }
          let w = Math.abs(ex - sx), h = Math.abs(ey - sy);
          if (e.shiftKey) w = h = Math.max(w, h);
          return { ...it, x: ex < sx ? sx - w : sx, y: ey < sy ? sy - h : sy, w: Math.max(4, w), h: Math.max(4, h) };
        }),
      }));
      return;
    }
    if (drag.type === "move") {
      const dx = snap(x - drag.start[0]), dy = snap(y - drag.start[1]);
      const byId = new Map(drag.orig.map((o) => [o.id, o]));
      live((d) => ({ ...d, items: d.items.map((it) => (byId.has(it.id) ? { ...byId.get(it.id)!, x: byId.get(it.id)!.x + dx, y: byId.get(it.id)!.y + dy } : it)) }));
      return;
    }
    if (drag.type === "end") {
      const o = drag.orig;
      const nx = snap(x), ny = snap(y);
      const next = drag.which === "a" ? { ...o, x: nx, y: ny, w: o.x + o.w - nx, h: o.y + o.h - ny } : { ...o, w: nx - o.x, h: ny - o.y };
      live((d) => ({ ...d, items: d.items.map((it) => (it.id === o.id ? next : it)) }));
      return;
    }
    if (drag.type === "resize") {
      const b = drag.box;
      let x1 = b.x, y1 = b.y, x2 = b.x + b.w, y2 = b.y + b.h;
      const h = drag.handle;
      if (h.includes("w")) x1 = Math.min(snap(x), x2 - 8);
      if (h.includes("e")) x2 = Math.max(snap(x), x1 + 8);
      if (h.includes("n")) y1 = Math.min(snap(y), y2 - 8);
      if (h.includes("s")) y2 = Math.max(snap(y), y1 + 8);
      if (e.shiftKey && h.length === 2) {
        const ratio = b.w / b.h;
        const w = x2 - x1;
        const hh = w / ratio;
        if (h.includes("n")) y1 = y2 - hh;
        else y2 = y1 + hh;
      }
      const to = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      const byId = new Map(drag.orig.map((o) => [o.id, fitItemTo(o, b, to)]));
      live((d) => ({ ...d, items: d.items.map((it) => byId.get(it.id) ?? it) }));
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    const start = before.current ?? docRef.current;
    before.current = null;
    let next = docRef.current;
    if (drag.type === "marquee") {
      const [ax, ay] = drag.start, [bx, by] = drag.now;
      const box = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
      if (box.w > 3 || box.h > 3) {
        const inside = doc.items.filter((it) => {
          const b = itemBox(it);
          return b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h;
        });
        setSel((s) => [...new Set([...(drag.add ? s : []), ...inside.map((it) => it.id)])]);
      }
      setDrag(null);
      return;
    }
    if (drag.type === "pan") {
      setDrag(null);
      return;
    }
    if (drag.type === "pen") {
      next = { ...next, items: next.items.map((it) => (it.id === drag.id && it.points ? { ...it, points: thinPoints(it.points) } : it)) };
      const item = next.items.find((it) => it.id === drag.id);
      if (item && (item.points?.length ?? 0) < 4) next = { ...next, items: next.items.filter((it) => it.id !== drag.id) };
    }
    if (drag.type === "create") {
      const item = next.items.find((it) => it.id === drag.id);
      if (item) {
        const tiny = item.kind === "line" || item.kind === "arrow" ? Math.hypot(item.w, item.h) < 8 : item.w < 12 && item.h < 12;
        if (tiny) {
          // A click instead of a drag: a sensible default size.
          const size: Record<string, [number, number]> = { text: [320, 60], rect: [240, 140], ellipse: [200, 140], triangle: [200, 170], line: [200, 0], arrow: [200, 0] };
          const [w, h] = size[item.kind] ?? [200, 120];
          next = { ...next, items: next.items.map((it) => (it.id === item.id ? { ...it, w, h } : it)) };
        }
        if (item.kind === "text") setEditing(item.id);
      }
      setTool("select");
    }
    setDrag(null);
    commit(next, start);
  };

  // ---------- keyboard ----------

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    let handled = true;
    if (mod && k === "z" && !e.shiftKey) undo();
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) redo();
    else if (mod && k === "d") duplicate();
    else if (mod && k === "c") clipboard.current = selected.map((it) => ({ ...it }));
    else if (mod && k === "v") duplicate(clipboard.current, 30);
    else if (mod && k === "a") setSel(doc.items.map((it) => it.id));
    else if (e.key === "Delete" || e.key === "Backspace") remove();
    else if (e.key === "Escape") {
      setSel([]);
      setTool("select");
    } else if (e.key.startsWith("Arrow") && sel.length) {
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      update((it) => ({ ...it, x: it.x + dx, y: it.y + dy }));
    } else if (e.key === "Enter" && selected.length === 1 && selected[0].kind !== "path" && selected[0].kind !== "line" && selected[0].kind !== "arrow") setEditing(selected[0].id);
    else if (!mod && !e.altKey && TOOLS.some((t) => t.key.toLowerCase() === k)) setTool(TOOLS.find((t) => t.key.toLowerCase() === k)!.id);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom((z) => Math.max(0.1, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 0.9))));
  };

  // ---------- text editing ----------

  const editItem = editing ? doc.items.find((it) => it.id === editing) : null;
  const finishEdit = (text: string) => {
    if (!editItem) return;
    const trimmed = text.replace(/\s+$/, "");
    const items = editItem.kind === "text" && !trimmed ? doc.items.filter((it) => it.id !== editItem.id) : doc.items.map((it) => (it.id === editItem.id ? { ...it, text: trimmed || undefined } : it));
    setEditing(null);
    commit({ ...doc, items }, before.current ?? docRef.current);
    before.current = null;
  };

  // ---------- AI, templates, export ----------

  const replaceWith = async (next: CanvasDoc, label: string) => {
    if (doc.items.length && !(await confirm(`Nahradit plátno: ${label}?`, "Současný obsah se dá vrátit tlačítkem Zpět (Ctrl+Z) nebo v historii poznámky.", "Nahradit"))) return;
    commit(next);
    setSel([]);
    setTimeout(fit, 0);
  };
  const exportPng = async () => {
    try {
      const png = await canvasPng(doc);
      const saved = await window.vimmi.vault.attachment(`${basename(path)}.png`, png);
      await navigator.clipboard?.writeText(`![[${basename(saved)}]]`).catch(() => {});
      toast(`Obrázek uložen do ${saved}. Odkaz je ve schránce – vlož ho do poznámky.`, "ok");
    } catch (err) {
      toast(errorText(err), "error");
    }
  };

  // ---------- render ----------

  const selBox = boxOf(selected);
  const single = selected.length === 1 ? selected[0] : null;
  const isLine = single && (single.kind === "line" || single.kind === "arrow");
  const s: ItemStyle = { ...DEFAULT_STYLE, ...brush, ...(selected[0]?.style ?? {}) };
  const contentSvg = useMemo(() => doc.items.map(itemSvg).join(""), [doc.items]);
  const pageSize = PAGE_SIZES.find((p) => p.width === doc.width && p.height === doc.height)?.id ?? "custom";
  const marquee = drag?.type === "marquee" ? { x: Math.min(drag.start[0], drag.now[0]), y: Math.min(drag.start[1], drag.now[1]), w: Math.abs(drag.now[0] - drag.start[0]), h: Math.abs(drag.now[1] - drag.start[1]) } : null;
  const hs = 9 / zoom;
  const hasText = selected.some((it) => it.kind !== "line" && it.kind !== "arrow" && it.kind !== "path");
  const hasFill = selected.some((it) => ["rect", "ellipse", "triangle", "path"].includes(it.kind));

  return (
    <div className="cv" tabIndex={0} onKeyDown={onKeyDown} data-active={active || undefined}>
      <div className="cv-bar" role="toolbar" aria-label="Nástroje plátna">
        {TOOLS.map((t) => (
          <button key={t.id} className={`icon-btn${tool === t.id ? " on" : ""}`} title={`${t.label} (${t.key})`} aria-label={t.label} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
            <Icon name={t.icon} />
          </button>
        ))}
        <span className="cv-sep" />
        <button className="icon-btn" title="Zpět (Ctrl+Z)" aria-label="Zpět" onClick={undo}>
          <Icon name="undo" />
        </button>
        <button className="icon-btn" title="Znovu (Ctrl+Y)" aria-label="Znovu" onClick={redo}>
          <Icon name="redo" />
        </button>
        <span className="cv-sep" />
        <button className="icon-btn" title="Oddálit" aria-label="Oddálit" onClick={() => setZoom((z) => Math.max(0.1, z / 1.2))}>
          <Icon name="zoom-out" />
        </button>
        <button className="cv-zoom" title="Přizpůsobit oknu" onClick={fit}>
          {Math.round(zoom * 100)} %
        </button>
        <button className="icon-btn" title="Přiblížit" aria-label="Přiblížit" onClick={() => setZoom((z) => Math.min(4, z * 1.2))}>
          <Icon name="zoom-in" />
        </button>
        <span className="grow" />
        <button className="btn" onClick={() => setDialog("templates")} title="Vložit šablonu">
          <Icon name="layout" size={14} /> Šablony
        </button>
        {window.vimmi.canvas && (
          <button className="btn ai-btn" onClick={() => setDialog("ai")} title="Nechat AI nakreslit šablonu">
            <Icon name="sparkle" size={14} /> AI
          </button>
        )}
        <button className="icon-btn" title="Uložit jako obrázek PNG do příloh" aria-label="Exportovat PNG" onClick={() => void exportPng()}>
          <Icon name="image-down" />
        </button>
      </div>

      <div className="cv-body">
        <div ref={wrapRef} className={`cv-stage tool-${tool}`} onWheel={onWheel}>
          <div className="cv-page" style={{ width: doc.width * zoom, height: doc.height * zoom }}>
            <svg
              ref={svgRef}
              width={doc.width * zoom}
              height={doc.height * zoom}
              viewBox={`0 0 ${doc.width} ${doc.height}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDoubleClick={(e) => {
                const [x, y] = toPage(e);
                const hit = topHit(x, y);
                if (hit && hit.kind !== "line" && hit.kind !== "arrow" && hit.kind !== "path") {
                  setSel([hit.id]);
                  setEditing(hit.id);
                } else if (!hit && tool === "select") {
                  before.current = docRef.current;
                  const id = newId();
                  const item: CanvasItem = { id, kind: "text", x: x - 20, y: y - 20, w: 320, h: 60, style: styleFor("text", brush) };
                  live((d) => ({ ...d, items: [...d.items, item] }));
                  setSel([id]);
                  setEditing(id);
                }
              }}
            >
              <rect width={doc.width} height={doc.height} fill={doc.background} />
              {grid && <g dangerouslySetInnerHTML={{ __html: canvasSvg({ ...doc, items: [] }, { grid: true }).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "") }} />}
              <g dangerouslySetInnerHTML={{ __html: contentSvg }} />
              {selBox && !isLine && (
                <g className="cv-sel">
                  <rect x={selBox.x} y={selBox.y} width={selBox.w} height={selBox.h} fill="none" strokeWidth={1.5 / zoom} />
                  {tool === "select" &&
                    HANDLES.map((h) => {
                      const hx = h.includes("w") ? selBox.x : h.includes("e") ? selBox.x + selBox.w : selBox.x + selBox.w / 2;
                      const hy = h.includes("n") ? selBox.y : h.includes("s") ? selBox.y + selBox.h : selBox.y + selBox.h / 2;
                      return <rect key={h} data-handle={h} className={`cv-h cv-h-${h}`} x={hx - hs / 2} y={hy - hs / 2} width={hs} height={hs} strokeWidth={1.5 / zoom} />;
                    })}
                </g>
              )}
              {isLine && single && tool === "select" && (
                <g className="cv-sel">
                  <circle data-handle="a" className="cv-h" cx={single.x} cy={single.y} r={hs / 1.6} strokeWidth={1.5 / zoom} />
                  <circle data-handle="b" className="cv-h" cx={single.x + single.w} cy={single.y + single.h} r={hs / 1.6} strokeWidth={1.5 / zoom} />
                </g>
              )}
              {marquee && <rect className="cv-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} strokeWidth={1 / zoom} />}
            </svg>
            {editItem && <TextOverlay item={editItem} zoom={zoom} onDone={finishEdit} />}
          </div>
        </div>

        <aside className="cv-panel" aria-label="Vlastnosti">
          {selected.length === 0 ? (
            <>
              <h4>Plátno</h4>
              <label className="cv-field">
                Velikost
                <select
                  value={pageSize}
                  onChange={(e) => {
                    const p = PAGE_SIZES.find((x) => x.id === e.target.value);
                    if (p) commit({ ...doc, width: p.width, height: p.height });
                  }}
                >
                  {PAGE_SIZES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  {pageSize === "custom" && <option value="custom">Vlastní</option>}
                </select>
              </label>
              <div className="cv-row">
                <NumberField label="Šířka" value={doc.width} min={200} max={5000} onCommit={(v) => commit({ ...doc, width: v })} />
                <NumberField label="Výška" value={doc.height} min={200} max={5000} onCommit={(v) => commit({ ...doc, height: v })} />
              </div>
              <Swatches label="Pozadí" value={doc.background} onPick={(c) => commit({ ...doc, background: c })} />
              <label className="cv-check">
                <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Mřížka a přichytávání
              </label>
              <p className="muted small cv-hint">
                Vyber nástroj nahoře a táhni na plátně. Dvojklik vytvoří nebo upraví text. Shift drží poměr stran, Ctrl + kolečko přibližuje.
              </p>
            </>
          ) : (
            <>
              <h4>{selected.length === 1 ? KIND_LABEL[selected[0].kind] : `Vybráno: ${selected.length}`}</h4>
              {hasFill && <Swatches label="Výplň" value={s.fill} none onPick={(c) => setStyle({ fill: c })} />}
              <Swatches label={isLine || selected.every((it) => it.kind === "path") ? "Barva čáry" : "Obrys"} value={s.stroke} none={!isLine} onPick={(c) => setStyle({ stroke: c })} />
              <label className="cv-field">
                Tloušťka čáry
                <input type="range" min={0} max={16} value={s.strokeWidth} onChange={(e) => setStyle({ strokeWidth: Number(e.target.value) })} />
              </label>
              <label className="cv-check">
                <input type="checkbox" checked={s.dash} onChange={(e) => setStyle({ dash: e.target.checked })} /> Čárkovaně
              </label>
              {hasText && (
                <>
                  <Swatches label="Barva textu" value={s.color} onPick={(c) => setStyle({ color: c })} />
                  <label className="cv-field">
                    Písmo
                    <select value={s.font} onChange={(e) => setStyle({ font: e.target.value as FontKey })}>
                      {(Object.keys(FONTS) as FontKey[]).map((f) => (
                        <option key={f} value={f}>
                          {FONTS[f].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="cv-row">
                    <NumberField label="Velikost písma" value={s.fontSize} min={6} max={200} onCommit={(v) => setStyle({ fontSize: v })} />
                    <button className={`icon-btn${s.bold ? " on" : ""}`} title="Tučně" aria-label="Tučně" aria-pressed={s.bold} onClick={() => setStyle({ bold: !s.bold })}>
                      <Icon name="bold" />
                    </button>
                  </div>
                  <div className="cv-row cv-align">
                    {(["left", "center", "right"] as const).map((a) => (
                      <button key={a} className={`icon-btn${s.align === a ? " on" : ""}`} title={{ left: "Vlevo", center: "Na střed", right: "Vpravo" }[a]} onClick={() => setStyle({ align: a })}>
                        <Icon name={`align-${a}`} />
                      </button>
                    ))}
                  </div>
                </>
              )}
              {selected.some((it) => it.kind === "rect") && (
                <label className="cv-field">
                  Zaoblení rohů
                  <input type="range" min={0} max={60} value={s.radius} onChange={(e) => setStyle({ radius: Number(e.target.value) })} />
                </label>
              )}
              <label className="cv-field">
                Průhlednost
                <input type="range" min={10} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => setStyle({ opacity: Number(e.target.value) / 100 })} />
              </label>
              {single && !isLine && (
                <div className="cv-grid4">
                  <NumberField label="X" value={Math.round(itemBox(single).x)} onCommit={(v) => update((it) => ({ ...it, x: it.x + (v - itemBox(it).x) }))} />
                  <NumberField label="Y" value={Math.round(itemBox(single).y)} onCommit={(v) => update((it) => ({ ...it, y: it.y + (v - itemBox(it).y) }))} />
                  <NumberField label="Šířka" value={Math.round(itemBox(single).w)} min={4} onCommit={(v) => update((it) => fitItemTo(it, itemBox(it), { ...itemBox(it), w: v }))} />
                  <NumberField label="Výška" value={Math.round(itemBox(single).h)} min={4} onCommit={(v) => update((it) => fitItemTo(it, itemBox(it), { ...itemBox(it), h: v }))} />
                </div>
              )}
              <div className="cv-actions">
                <button className="btn" onClick={() => reorder(true)} title="Do popředí">
                  <Icon name="to-front" size={14} /> Dopředu
                </button>
                <button className="btn" onClick={() => reorder(false)} title="Do pozadí">
                  <Icon name="to-back" size={14} /> Dozadu
                </button>
                <button className="btn" onClick={() => duplicate()} title="Duplikovat (Ctrl+D)">
                  <Icon name="copy" size={14} /> Kopie
                </button>
                <button className="btn danger" onClick={remove} title="Smazat (Delete)">
                  <Icon name="trash" size={14} /> Smazat
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      {dialog === "templates" && (
        <TemplateDialog
          onClose={() => setDialog(null)}
          onPick={(next, label) => {
            setDialog(null);
            void replaceWith(next, label);
          }}
        />
      )}
      {dialog === "ai" && (
        <CanvasAiDialog
          width={doc.width}
          height={doc.height}
          onClose={() => setDialog(null)}
          onDone={(next, title) => {
            setDialog(null);
            if (!doc.items.length) void replaceWith(next, title);
            else {
              // Added on top of what is there, selected so it can be moved or deleted at once.
              commit({ ...doc, items: [...doc.items, ...next.items] });
              setSel(next.items.map((it) => it.id));
              toast("AI přidala kresbu přes plátno. Je vybraná, takže ji můžeš posunout nebo smazat.", "ok");
            }
          }}
        />
      )}
    </div>
  );
}

const KIND_LABEL: Record<ItemKind, string> = { rect: "Obdélník", ellipse: "Elipsa", triangle: "Trojúhelník", line: "Čára", arrow: "Šipka", text: "Text", path: "Kresba" };

function Swatches({ label, value, onPick, none }: { label: string; value: string; onPick: (c: string) => void; none?: boolean }) {
  return (
    <div className="cv-field">
      <span>{label}</span>
      <div className="cv-swatches">
        {none && (
          <button className={`cv-sw cv-sw-none${value === "transparent" || value === "none" ? " on" : ""}`} title="Bez barvy" aria-label="Bez barvy" onClick={() => onPick("transparent")} />
        )}
        {PALETTE.map((c) => (
          <button key={c} className={`cv-sw${value === c ? " on" : ""}`} style={{ background: c }} title={c} aria-label={c} onClick={() => onPick(c)} />
        ))}
        <label className="cv-sw cv-sw-custom" title="Vlastní barva">
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onPick(e.target.value)} aria-label="Vlastní barva" />
        </label>
      </div>
    </div>
  );
}

function NumberField({ label, value, onCommit, min = -10000, max = 10000 }: { label: string; value: number; onCommit: (v: number) => void; min?: number; max?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => {
    const v = Number(text.replace(",", "."));
    if (Number.isFinite(v) && v !== value) onCommit(Math.max(min, Math.min(max, Math.round(v))));
    else setText(String(value));
  };
  return (
    <label className="cv-num">
      <span>{label}</span>
      <input value={text} inputMode="numeric" onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && done()} />
    </label>
  );
}

/** Typing into a shape or text box, right on the canvas. */
function TextOverlay({ item, zoom, onDone }: { item: CanvasItem; zoom: number; onDone: (text: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const s: ItemStyle = { ...DEFAULT_STYLE, ...item.style };
  const b = itemBox(item);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <textarea
      ref={ref}
      className="cv-text-edit"
      defaultValue={item.text ?? ""}
      aria-label="Text"
      style={{
        left: b.x * zoom,
        top: b.y * zoom,
        width: Math.max(80, b.w * zoom),
        height: Math.max(40, b.h * zoom),
        fontFamily: FONTS[s.font].css,
        fontSize: s.fontSize * zoom,
        fontWeight: s.bold ? 700 : 400,
        color: s.color,
        textAlign: s.align,
        lineHeight: 1.25,
      }}
      onBlur={(e) => onDone(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur();
      }}
    />
  );
}

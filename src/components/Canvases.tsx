// Plátna: the gallery of templates (šablony), new blank canvases, canvases drawn by AI, and the
// list of the vault's canvases. Opening a canvas note shows the editor (CanvasEditor).
import { useMemo, useState } from "react";
import { canvasPath, emptyCanvas, isCanvasFrontmatter, PAGE_SIZES, serializeCanvasNote, type CanvasDoc } from "../../shared/canvas";
import { canvasFromTemplate, TEMPLATE_CATEGORIES, TEMPLATES, type CanvasTemplate } from "../../shared/canvas-templates";
import { canvasSvg } from "../lib/canvas-render";
import { errorText, getState, openNote, refreshSnapshot, toast, useApp } from "../lib/store";
import { Icon } from "./Icon";

/** Creates a canvas note in Plátna/ and opens it. */
export async function createCanvasNote(title: string, doc: CanvasDoc): Promise<string> {
  const notes = new Set((getState().snapshot?.notes ?? []).map((n) => n.path));
  const file = canvasPath(title, (p) => notes.has(p));
  const created = await window.vimmi.vault.create(file, serializeCanvasNote(doc, null, title));
  await refreshSnapshot();
  openNote(created);
  return created;
}

function Preview({ doc }: { doc: CanvasDoc }) {
  const html = useMemo(() => canvasSvg(doc), [doc]);
  return <div className="tpl-preview" style={{ aspectRatio: `${doc.width} / ${doc.height}` }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Template cards with categories and search. */
function TemplateGallery({ onPick }: { onPick: (t: CanvasTemplate) => void }) {
  const [cat, setCat] = useState<string>("Vše");
  const [q, setQ] = useState("");
  const docs = useMemo(() => new Map(TEMPLATES.map((t) => [t.id, canvasFromTemplate(t)])), []);
  const query = q.trim().toLowerCase();
  const shown = TEMPLATES.filter(
    (t) => (cat === "Vše" || t.category === cat) && (!query || `${t.title} ${t.description} ${t.category}`.toLowerCase().includes(query)),
  );
  return (
    <div className="tpl-gallery">
      <div className="tpl-filters">
        <input className="tpl-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hledat šablonu (např. Ohm, buňka, časová osa)…" aria-label="Hledat šablonu" />
        <div className="tpl-cats" role="tablist">
          {["Vše", ...TEMPLATE_CATEGORIES].map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} className={`chip${cat === c ? " on" : ""}`} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="muted">Žádná šablona neodpovídá. Zkus jiné slovo, nebo ji nech nakreslit AI.</p>
      ) : (
        <ul className="tpl-grid">
          {shown.map((t) => (
            <li key={t.id}>
              <button className="tpl-card" onClick={() => onPick(t)} title={t.description}>
                <Preview doc={docs.get(t.id)!} />
                <span className="tpl-meta">
                  <strong>{t.title}</strong>
                  <span className="muted small">
                    {t.category} · {t.description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Templates inside the editor: the picked one replaces the canvas. */
export function TemplateDialog({ onPick, onClose }: { onPick: (doc: CanvasDoc, label: string) => void; onClose: () => void }) {
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="tpl-dialog" role="dialog" aria-label="Šablony">
        <header className="tpl-dialog__head">
          <h3>Šablony</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Zavřít">
            <Icon name="close" />
          </button>
        </header>
        <TemplateGallery onPick={(t) => onPick(canvasFromTemplate(t), t.title)} />
      </div>
    </div>
  );
}

const AI_EXAMPLES = ["Ohmův zákon pro 8. třídu", "Koloběh vody s místem na doplnění", "Pracovní list: zlomky, 6 příkladů", "Plakát o sluneční soustavě", "Přehled vyjmenovaných slov po L"];

/** Lets the AI draw a template from a description. */
export function CanvasAiDialog({ width, height, onDone, onClose }: { width: number; height: number; onDone: (doc: CanvasDoc, title: string) => void; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { doc, title } = await window.vimmi.canvas!.generate(prompt, width, height);
      onDone(doc, title);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        className="dialog cv-ai"
        role="dialog"
        aria-label="Nakreslit s AI"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
      >
        <h3>Nakreslit s AI</h3>
        <p className="muted">Popiš, co má na plátně být. AI rozvrhne nadpis, rámečky, šipky a text. Potom si všechno upravíš.</p>
        {!settings?.hasApiKey && <p className="error-text small">Nejdřív nastav poskytovatele a klíč v Nastavení → AI.</p>}
        <textarea autoFocus rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Např. Newtonovy zákony s příklady z běžného života" disabled={busy} aria-label="Co nakreslit" />
        <div className="cv-ai-examples">
          {AI_EXAMPLES.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => setPrompt(x)} disabled={busy}>
              {x}
            </button>
          ))}
        </div>
        {error && <p className="error-text small">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Zrušit
          </button>
          <button type="submit" className="btn primary" disabled={busy || !prompt.trim() || !settings?.hasApiKey}>
            {busy ? <Icon name="spinner" size={14} className="spin" /> : <Icon name="sparkle" size={14} />} {busy ? "AI kreslí…" : "Nakreslit"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The Plátna view: new canvas (blank, template, AI) and the vault's canvases. */
export function CanvasesView() {
  const notes = useApp((s) => s.snapshot?.notes ?? []);
  const canvases = notes.filter((n) => isCanvasFrontmatter(n.frontmatter)).sort((a, b) => b.mtime - a.mtime);
  const [size, setSize] = useState(PAGE_SIZES[0].id);
  const [ai, setAi] = useState(false);
  const page = PAGE_SIZES.find((p) => p.id === size) ?? PAGE_SIZES[0];

  const create = async (title: string, doc: CanvasDoc) => {
    try {
      await createCanvasNote(title, doc);
    } catch (err) {
      toast(errorText(err), "error");
    }
  };

  return (
    <div className="view canvases-view">
      <header className="view-head">
        <h1>Plátna</h1>
      </header>
      <p className="muted">Plakáty, pracovní listy a přehledy jako v Canvě: tvary, text, šipky a kreslení. Každé plátno je poznámka ve složce Plátna, takže se synchronizuje.</p>

      <div className="cv-new">
        <div className="cv-new-blank">
          <Icon name="shapes" size={18} />
          <strong>Prázdné plátno</strong>
          <select value={size} onChange={(e) => setSize(e.target.value)} aria-label="Velikost plátna">
            {PAGE_SIZES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button className="btn primary" onClick={() => void create("Nové plátno", emptyCanvas(page.width, page.height))}>
            Vytvořit
          </button>
        </div>
        {window.vimmi.canvas && (
          <button className="cv-new-ai" onClick={() => setAi(true)}>
            <Icon name="sparkle" size={18} />
            <span>
              <strong>Nakreslit s AI</strong>
              <span className="muted small">Popíšeš, co potřebuješ, a AI navrhne šablonu.</span>
            </span>
          </button>
        )}
      </div>

      {canvases.length > 0 && (
        <>
          <h2 className="view-sub">Moje plátna</h2>
          <ul className="cv-list">
            {canvases.map((c) => (
              <li key={c.path}>
                <button className="cards-deck" onClick={() => openNote(c.path)}>
                  <Icon name="shapes" size={16} />
                  <span>
                    <strong>{c.title}</strong>
                    <span className="muted small">{new Date(c.mtime).toLocaleDateString("cs-CZ")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="view-sub">Šablony ({TEMPLATES.length})</h2>
      <TemplateGallery onPick={(t) => void create(t.title, canvasFromTemplate(t))} />

      {ai && (
        <CanvasAiDialog
          width={page.width}
          height={page.height}
          onClose={() => setAi(false)}
          onDone={(doc, title) => {
            setAi(false);
            void create(title, doc);
          }}
        />
      )}
    </div>
  );
}

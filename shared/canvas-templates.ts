// Ready-made canvases (šablony) for school subjects and general layouts. Each template builds its
// items in code, so they stay small, consistent and editable afterwards. Content is written for
// Czech primary schools; formulas use plain Unicode.
import { emptyCanvas, newId, PAGE_SIZES, type CanvasDoc, type CanvasItem, type ItemStyle } from "./canvas";

export interface CanvasTemplate {
  id: string;
  title: string;
  category: string;
  description: string;
  size: string;
  build: () => CanvasItem[];
}

export const TEMPLATE_CATEGORIES = ["Obecné", "Fyzika", "Matematika", "Chemie", "Přírodopis", "Čeština", "Dějepis", "Zeměpis", "Angličtina"];

// ---------- colours per subject ----------

interface Theme {
  soft: string;
  softer: string;
  strong: string;
}
const THEMES: Record<string, Theme> = {
  Obecné: { soft: "#fef3c7", softer: "#f3f4f6", strong: "#4b5563" },
  Fyzika: { soft: "#dbeafe", softer: "#eff6ff", strong: "#2563eb" },
  Matematika: { soft: "#ffedd5", softer: "#fff7ed", strong: "#ea580c" },
  Chemie: { soft: "#dcfce7", softer: "#f0fdf4", strong: "#16a34a" },
  Přírodopis: { soft: "#ccfbf1", softer: "#f0fdfa", strong: "#0d9488" },
  Čeština: { soft: "#ffe4e6", softer: "#fff1f2", strong: "#e11d48" },
  Dějepis: { soft: "#fef3c7", softer: "#fffbeb", strong: "#d97706" },
  Zeměpis: { soft: "#e0f2fe", softer: "#f0f9ff", strong: "#0284c7" },
  Angličtina: { soft: "#fce7f3", softer: "#fdf2f8", strong: "#db2777" },
};
const INK = "#1f2933";

// ---------- building blocks ----------

const W = 1123;
const H = 794;
const M = 48;

function item(kind: CanvasItem["kind"], x: number, y: number, w: number, h: number, style: Partial<ItemStyle>, text?: string): CanvasItem {
  const it: CanvasItem = { id: newId(), kind, x, y, w, h, style };
  if (text) it.text = text;
  return it;
}

/** The page title, centred at the top. */
function title(text: string, t: Theme, width = W): CanvasItem[] {
  return [
    item("text", M, 30, width - 2 * M, 56, { fontSize: 40, bold: true, color: INK, align: "center", font: "sans" }, text),
    item("line", width / 2 - 60, 92, 120, 0, { stroke: t.strong, strokeWidth: 4 }),
  ];
}

function box(x: number, y: number, w: number, h: number, text: string, fill: string, stroke: string, extra: Partial<ItemStyle> = {}): CanvasItem {
  return item("rect", x, y, w, h, { fill, stroke, strokeWidth: 2, radius: 14, fontSize: 20, color: INK, align: "center", ...extra }, text);
}

/** A box with a bold heading line and text below (left aligned). */
function card(x: number, y: number, w: number, h: number, heading: string, body: string, t: Theme, extra: Partial<ItemStyle> = {}): CanvasItem[] {
  return [
    item("rect", x, y, w, h, { fill: t.softer, stroke: t.strong, strokeWidth: 2, radius: 16 }),
    item("rect", x, y, w, 50, { fill: t.soft, stroke: t.strong, strokeWidth: 2, radius: 16, fontSize: 21, bold: true, color: INK }, heading),
    item("text", x + 16, y + 62, w - 32, h - 74, { fontSize: 18, color: INK, align: "left", ...extra }, body),
  ];
}

function arrow(x1: number, y1: number, x2: number, y2: number, stroke = INK, extra: Partial<ItemStyle> = {}): CanvasItem {
  return item("arrow", x1, y1, x2 - x1, y2 - y1, { stroke, strokeWidth: 3, ...extra });
}

function line(x1: number, y1: number, x2: number, y2: number, stroke = INK, extra: Partial<ItemStyle> = {}): CanvasItem {
  return item("line", x1, y1, x2 - x1, y2 - y1, { stroke, strokeWidth: 2, ...extra });
}

function text(x: number, y: number, w: number, h: number, value: string, extra: Partial<ItemStyle> = {}): CanvasItem {
  return item("text", x, y, w, h, { fontSize: 18, color: INK, align: "left", ...extra }, value);
}

function oval(x: number, y: number, w: number, h: number, value: string, fill: string, stroke: string, extra: Partial<ItemStyle> = {}): CanvasItem {
  return item("ellipse", x, y, w, h, { fill, stroke, strokeWidth: 2, fontSize: 20, color: INK, ...extra }, value);
}

/** Columns across the page: x positions and width for n columns. */
function cols(n: number, gap = 24, left = M, width = W - 2 * M): { x: number[]; w: number } {
  const w = (width - gap * (n - 1)) / n;
  return { x: Array.from({ length: n }, (_, i) => left + i * (w + gap)), w };
}

/** A grid of cards, `rows` × `n`, under the title. */
function cardGrid(entries: [string, string][], n: number, t: Theme, top = 120, bottom = H - M, gap = 22, extra: Partial<ItemStyle> = {}): CanvasItem[] {
  const rows = Math.ceil(entries.length / n);
  const { x, w } = cols(n, gap);
  const h = (bottom - top - gap * (rows - 1)) / rows;
  return entries.flatMap(([head, body], i) => card(x[i % n], top + Math.floor(i / n) * (h + gap), w, h, head, body, t, extra));
}

/** A "magic triangle" for a formula like v = s / t: top over the two bottom quantities. */
function formulaTriangle(cx: number, top: number, size: number, topLabel: string, left: string, right: string, t: Theme): CanvasItem[] {
  const h = size * 0.87;
  return [
    item("triangle", cx - size / 2, top, size, h, { fill: t.soft, stroke: t.strong, strokeWidth: 3 }),
    line(cx - size * 0.28, top + h * 0.58, cx + size * 0.28, top + h * 0.58, t.strong, { strokeWidth: 3 }),
    line(cx, top + h * 0.58, cx, top + h, t.strong, { strokeWidth: 3 }),
    text(cx - 60, top + h * 0.25, 120, 60, topLabel, { fontSize: 40, bold: true, align: "center" }),
    text(cx - size * 0.38, top + h * 0.64, size * 0.34, 56, left, { fontSize: 36, bold: true, align: "center" }),
    text(cx + size * 0.04, top + h * 0.64, size * 0.34, 56, right, { fontSize: 36, bold: true, align: "center" }),
  ];
}

function tmpl(id: string, category: string, titleText: string, description: string, build: (t: Theme) => CanvasItem[], size = "a4-landscape"): CanvasTemplate {
  return { id, title: titleText, category, description, size, build: () => build(THEMES[category]) };
}

// ---------- templates ----------

export const TEMPLATES: CanvasTemplate[] = [
  // ---- Obecné ----
  tmpl("myslenkova-mapa", "Obecné", "Myšlenková mapa", "Téma uprostřed a šest větví kolem.", (t) => {
    const cx = W / 2, cy = 440;
    const spots: [number, number][] = [[200, 230], [560, 170], [920, 230], [200, 640], [560, 700], [920, 640]];
    return [
      ...title("Myšlenková mapa", t),
      ...spots.flatMap(([x, y], i) => [line(cx, cy, x, y, t.strong, { strokeWidth: 3 }), oval(x - 120, y - 45, 240, 90, `Větev ${i + 1}`, t.softer, t.strong)]),
      oval(cx - 160, cy - 70, 320, 140, "Hlavní téma", t.soft, t.strong, { fontSize: 28, bold: true, strokeWidth: 3 }),
    ];
  }),
  tmpl("casova-osa", "Obecné", "Časová osa", "Pět událostí na ose s datem a popisem.", (t) => {
    const { x, w } = cols(5, 20);
    return [
      ...title("Časová osa", t),
      arrow(M, 400, W - M, 400, t.strong, { strokeWidth: 5 }),
      ...x.flatMap((px, i) => [
        oval(px + w / 2 - 14, 386, 28, 28, "", t.strong, t.strong),
        box(px, i % 2 ? 450 : 170, w, 190, `Rok / datum\n\nCo se stalo`, t.softer, t.strong, { fontSize: 18 }),
        line(px + w / 2, i % 2 ? 414 : 360, px + w / 2, i % 2 ? 450 : 386, t.strong),
      ]),
    ];
  }),
  tmpl("venn", "Obecné", "Vennův diagram", "Co mají dvě věci společného a čím se liší.", (t) => [
    ...title("Vennův diagram", t),
    item("ellipse", 170, 150, 480, 480, { fill: "#93c5fd", stroke: "#2563eb", strokeWidth: 3, opacity: 0.55 }),
    item("ellipse", 470, 150, 480, 480, { fill: "#fca5a5", stroke: "#dc2626", strokeWidth: 3, opacity: 0.55 }),
    text(220, 330, 230, 120, "Jen A", { fontSize: 26, bold: true, align: "center" }),
    text(480, 330, 160, 120, "Společné", { fontSize: 24, bold: true, align: "center" }),
    text(670, 330, 230, 120, "Jen B", { fontSize: 26, bold: true, align: "center" }),
    text(170, 660, 480, 40, "A: …", { fontSize: 22, align: "center" }),
    text(470, 660, 480, 40, "B: …", { fontSize: 22, align: "center" }),
  ]),
  tmpl("porovnani", "Obecné", "Porovnání dvou věcí", "Tabulka: vlastnost, první věc, druhá věc.", (t) => {
    const rows = ["Vlastnost 1", "Vlastnost 2", "Vlastnost 3", "Vlastnost 4"];
    const colX = [M, 360, 740], colW = [290, 360, 335];
    return [
      ...title("Porovnání", t),
      box(colX[1], 130, colW[1], 64, "První věc", t.soft, t.strong, { bold: true, fontSize: 24 }),
      box(colX[2], 130, colW[2], 64, "Druhá věc", t.soft, t.strong, { bold: true, fontSize: 24 }),
      ...rows.flatMap((r, i) => [
        box(colX[0], 214 + i * 136, colW[0], 120, r, t.soft, t.strong, { bold: true }),
        box(colX[1], 214 + i * 136, colW[1], 120, "", "#ffffff", t.strong),
        box(colX[2], 214 + i * 136, colW[2], 120, "", "#ffffff", t.strong),
      ]),
    ];
  }),
  tmpl("cornell", "Obecné", "Cornellovy poznámky", "Klíčová slova, poznámky a shrnutí.", (t) => [
    ...title("Téma hodiny", t),
    ...card(M, 120, 300, 500, "Klíčová slova a otázky", "", t),
    ...card(M + 320, 120, W - 2 * M - 320, 500, "Poznámky", "", t),
    ...card(M, 640, W - 2 * M, 110, "Shrnutí ve dvou větách", "", t),
  ]),
  tmpl("plakat", "Obecné", "Plakát / referát", "Nadpis, místo na obrázek a tři části textu.", (t) => [
    item("text", M, 40, W - 2 * M, 70, { fontSize: 54, bold: true, color: INK, align: "left" }, "Název referátu"),
    text(M, 116, W - 2 * M, 34, "Jméno · třída · datum", { fontSize: 20, color: "#6b7280" }),
    box(M, 170, 500, 330, "Sem dej obrázek\n(nebo nakresli)", t.softer, t.strong, { dash: true, color: "#6b7280" }),
    ...card(570, 170, W - M - 570, 330, "O čem to je", "Dvě až tři věty, které vysvětlí téma.", t),
    ...card(M, 520, 500, 230, "Zajímavosti", "• …\n• …\n• …", t),
    ...card(570, 520, W - M - 570, 230, "Zdroje", "• …\n• …", t),
  ]),
  tmpl("vyvojovy-diagram", "Obecné", "Postup krok za krokem", "Start, kroky, rozhodnutí a konec.", (t) => [
    ...title("Postup", t),
    oval(W / 2 - 110, 120, 220, 70, "Start", t.soft, t.strong, { bold: true }),
    arrow(W / 2, 190, W / 2, 230, t.strong),
    box(W / 2 - 170, 230, 340, 80, "Krok 1", "#ffffff", t.strong),
    arrow(W / 2, 310, W / 2, 350, t.strong),
    box(W / 2 - 170, 350, 340, 80, "Krok 2", "#ffffff", t.strong),
    arrow(W / 2, 430, W / 2, 470, t.strong),
    item("triangle", W / 2 - 150, 470, 300, 130, { fill: t.soft, stroke: t.strong, strokeWidth: 2, fontSize: 20, color: INK }, "\nPlatí to?"),
    arrow(W / 2 + 150, 560, W / 2 + 300, 560, t.strong),
    text(W / 2 + 170, 520, 100, 30, "ne", { fontSize: 18 }),
    box(W / 2 + 300, 520, 200, 80, "Zpět ke kroku 1", "#ffffff", t.strong),
    arrow(W / 2, 600, W / 2, 650, t.strong),
    text(W / 2 + 10, 610, 60, 30, "ano", { fontSize: 18 }),
    oval(W / 2 - 110, 650, 220, 70, "Konec", t.soft, t.strong, { bold: true }),
  ]),
  tmpl("tydenni-plan", "Obecné", "Týdenní plán učení", "Sedm dní, co se kdy naučit.", (t) => {
    const days = ["Pondělí", "Úterý", "Středa", "Čtvrtek", "Pátek", "Sobota", "Neděle"];
    const { x, w } = cols(7, 12);
    return [
      ...title("Týdenní plán učení", t),
      ...days.flatMap((d, i) => [
        box(x[i], 130, w, 56, d, i > 4 ? THEMES.Fyzika.soft : t.soft, t.strong, { bold: true, fontSize: 18, radius: 10 }),
        box(x[i], 196, w, 550, "", "#ffffff", t.strong, { radius: 10 }),
      ]),
    ];
  }),
  tmpl("kwl", "Obecné", "Vím – Chci vědět – Naučil/a jsem se", "Tabulka KWL na začátek a konec tématu.", (t) => {
    const { x, w } = cols(3);
    const heads = ["Co už vím", "Co chci vědět", "Co jsem se naučil/a"];
    const fills = [THEMES.Fyzika.soft, THEMES.Dějepis.soft, THEMES.Chemie.soft];
    return [...title("Téma:", t), ...heads.flatMap((hd, i) => [box(x[i], 130, w, 64, hd, fills[i], t.strong, { bold: true, fontSize: 22 }), box(x[i], 204, w, 546, "", "#ffffff", t.strong)])];
  }),
  tmpl("pricina-nasledek", "Obecné", "Příčiny a následky", "Co vedlo k jevu a co z něj vyplývá.", (t) => [
    ...title("Příčiny a následky", t),
    ...[0, 1, 2].flatMap((i) => [box(M, 150 + i * 200, 300, 150, `Příčina ${i + 1}`, t.softer, t.strong), arrow(M + 300, 225 + i * 200, 440, 420, t.strong)]),
    oval(440, 340, 240, 160, "Jev / událost", t.soft, t.strong, { bold: true, fontSize: 24, strokeWidth: 3 }),
    ...[0, 1, 2].flatMap((i) => [arrow(680, 420, W - M - 300, 225 + i * 200, t.strong), box(W - M - 300, 150 + i * 200, 300, 150, `Následek ${i + 1}`, t.softer, t.strong)]),
  ]),
  tmpl("slovicka", "Obecné", "Kartičky slovíček", "Osm políček: slovo a jeho význam.", (t) => {
    const { x, w } = cols(4, 20);
    return [
      ...title("Slovíčka", t),
      ...Array.from({ length: 8 }, (_, i) => box(x[i % 4], 140 + Math.floor(i / 4) * 310, w, 290, "slovo\n—\nvýznam", i % 2 ? t.soft : t.softer, t.strong, { fontSize: 22 })),
    ];
  }),

  // ---- Fyzika ----
  tmpl("newtonovy-zakony", "Fyzika", "Newtonovy zákony", "Zákon setrvačnosti, síly a akce a reakce.", (t) =>
    [
      ...title("Newtonovy pohybové zákony", t),
      ...cardGrid(
        [
          ["1. zákon setrvačnosti", "Těleso zůstává v klidu nebo v rovnoměrném přímočarém pohybu, dokud na něj nepůsobí jiné těleso silou.\n\nPříklad: v autobusu, který prudce zabrzdí, se lidé nakloní dopředu."],
          ["2. zákon síly", "Zrychlení tělesa je tím větší, čím větší síla na něj působí, a tím menší, čím větší je jeho hmotnost.\n\nF = m · a\n(síla v newtonech N, hmotnost v kg, zrychlení v m/s²)"],
          ["3. zákon akce a reakce", "Když jedno těleso působí na druhé silou, působí i druhé na první stejně velkou silou opačného směru.\n\nPříklad: odraz od břehu – loďka odjede opačným směrem."],
        ],
        3,
        t,
      ),
    ],
  ),
  tmpl("ohmuv-zakon", "Fyzika", "Ohmův zákon", "I = U / R, trojúhelník a jednotky.", (t) => [
    ...title("Ohmův zákon", t),
    ...formulaTriangle(300, 150, 400, "U", "R", "I", t),
    text(100, 520, 400, 50, "Zakryj, co hledáš: U = R · I,  I = U / R,  R = U / I", { fontSize: 18, align: "center" }),
    ...card(560, 140, W - M - 560, 260, "Veličiny a jednotky", "U – elektrické napětí, volt (V)\nI – elektrický proud, ampér (A)\nR – elektrický odpor, ohm (Ω)", t),
    ...card(560, 420, W - M - 560, 200, "Ohmův zákon", "Proud v kovovém vodiči je přímo úměrný napětí mezi jeho konci:\nI = U / R", t),
    box(100, 610, 400, 130, "Příklad: U = 12 V, R = 4 Ω\nI = 12 : 4 = 3 A", t.soft, t.strong),
    box(560, 640, W - M - 560, 100, "Doplň: U = 230 V, I = 2 A, R = ?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("rychlost", "Fyzika", "Rychlost, dráha a čas", "v = s / t, trojúhelník a převod jednotek.", (t) => [
    ...title("Rychlost, dráha, čas", t),
    ...formulaTriangle(300, 150, 400, "s", "v", "t", t),
    text(100, 520, 400, 50, "s = v · t,  v = s / t,  t = s / v", { fontSize: 22, align: "center", bold: true }),
    ...card(560, 140, W - M - 560, 240, "Veličiny a jednotky", "s – dráha (m, km)\nt – čas (s, h)\nv – rychlost (m/s, km/h)", t),
    ...card(560, 400, W - M - 560, 200, "Převod rychlosti", "1 m/s = 3,6 km/h\nkm/h → m/s: vyděl 3,6\nm/s → km/h: vynásob 3,6", t),
    box(100, 610, 400, 130, "Příklad: auto ujede 150 km za 2 h\nv = 150 : 2 = 75 km/h", t.soft, t.strong),
    box(560, 620, W - M - 560, 120, "Doplň: cyklista jede 5 m/s.\nKolik je to km/h?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("hustota", "Fyzika", "Hustota", "ρ = m / V, jednotky a příklady látek.", (t) => [
    ...title("Hustota látky", t),
    ...formulaTriangle(300, 150, 400, "m", "ρ", "V", t),
    text(100, 520, 400, 50, "ρ = m / V,  m = ρ · V,  V = m / ρ", { fontSize: 22, align: "center", bold: true }),
    ...card(560, 140, W - M - 560, 230, "Veličiny a jednotky", "ρ – hustota (kg/m³, g/cm³)\nm – hmotnost (kg, g)\nV – objem (m³, cm³)\n1 g/cm³ = 1 000 kg/m³", t),
    ...card(560, 390, W - M - 560, 230, "Hustota některých látek", "voda: 1 000 kg/m³\nled: asi 920 kg/m³\nželezo: asi 7 900 kg/m³\nvzduch: asi 1,3 kg/m³", t),
    box(100, 610, 400, 130, "Příklad: m = 600 g, V = 200 cm³\nρ = 600 : 200 = 3 g/cm³", t.soft, t.strong),
    box(560, 640, W - M - 560, 100, "Proč led plave na vodě?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("archimeduv-zakon", "Fyzika", "Archimédův zákon", "Vztlaková síla a kdy těleso plave.", (t) => [
    ...title("Archimédův zákon", t),
    ...card(M, 130, 560, 230, "Zákon", "Těleso ponořené do kapaliny je nadlehčováno vztlakovou silou, která se rovná tíze kapaliny stejného objemu, jako je ponořená část tělesa.", t),
    box(M, 380, 560, 120, "Fvz = V · ρ · g", t.soft, t.strong, { fontSize: 36, bold: true }),
    text(M, 510, 560, 110, "V – objem ponořené části tělesa (m³)\nρ – hustota kapaliny (kg/m³)\ng ≐ 10 N/kg", { fontSize: 18 }),
    ...card(640, 130, W - M - 640, 490, "Co se s tělesem stane?", "ρ tělesa > ρ kapaliny\n→ těleso klesá ke dnu\n\nρ tělesa = ρ kapaliny\n→ těleso se v kapalině vznáší\n\nρ tělesa < ρ kapaliny\n→ těleso plave na hladině", t),
    box(M, 640, W - 2 * M, 100, "Doplň: kámen o objemu 0,002 m³ ve vodě: Fvz = ?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("prace-vykon-energie", "Fyzika", "Práce, výkon a energie", "W = F · s, P = W / t, Ep a Ek.", (t) =>
    [
      ...title("Práce, výkon, energie", t),
      ...cardGrid(
        [
          ["Mechanická práce", "W = F · s\nW – práce (J, joule)\nF – síla (N)\ns – dráha ve směru síly (m)"],
          ["Výkon", "P = W / t\nP – výkon (W, watt)\nW – práce (J)\nt – čas (s)\n1 kW = 1 000 W"],
          ["Polohová energie", "Ep = m · g · h\nm – hmotnost (kg)\ng ≐ 10 N/kg\nh – výška (m)"],
          ["Pohybová energie", "Ek = ½ · m · v²\nm – hmotnost (kg)\nv – rychlost (m/s)\nDvojnásobná rychlost → čtyřnásobná energie."],
        ],
        2,
        t,
      ),
    ],
  ),
  tmpl("tlak", "Fyzika", "Tlak", "Tlak p = F / S a hydrostatický tlak.", (t) => [
    ...title("Tlak", t),
    ...card(M, 130, 500, 300, "Tlak (pevná tělesa)", "p = F / S\np – tlak (Pa, pascal)\nF – tlaková síla (N)\nS – obsah plochy (m²)\n1 kPa = 1 000 Pa", t),
    ...card(570, 130, W - M - 570, 300, "Hydrostatický tlak", "p = h · ρ · g\nh – hloubka (m)\nρ – hustota kapaliny (kg/m³)\ng ≐ 10 N/kg\nS hloubkou tlak roste.", t),
    ...card(M, 450, W - 2 * M, 150, "Proč?", "Lyže se do sněhu boří méně než boty: stejná síla se rozloží na větší plochu, tlak je menší.", t),
    box(M, 620, W - 2 * M, 120, "Doplň: jaký tlak je ve vodě v hloubce 2 m?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("zapojeni-obvodu", "Fyzika", "Sériové a paralelní zapojení", "Proud, napětí a odpor v obou zapojeních.", (t) => [
    ...title("Zapojení rezistorů", t),
    ...card(M, 130, 500, 300, "Za sebou (sériově)", "Proud je všude stejný: I = I₁ = I₂\nNapětí se sčítá: U = U₁ + U₂\nOdpor se sčítá: R = R₁ + R₂", t),
    ...card(570, 130, W - M - 570, 300, "Vedle sebe (paralelně)", "Napětí je všude stejné: U = U₁ = U₂\nProud se sčítá: I = I₁ + I₂\n1 / R = 1 / R₁ + 1 / R₂", t),
    box(M + 40, 470, 140, 60, "R₁", t.soft, t.strong, { radius: 4, bold: true }),
    box(M + 260, 470, 140, 60, "R₂", t.soft, t.strong, { radius: 4, bold: true }),
    line(M, 500, M + 40, 500, t.strong, { strokeWidth: 3 }),
    line(M + 180, 500, M + 260, 500, t.strong, { strokeWidth: 3 }),
    line(M + 400, 500, M + 460, 500, t.strong, { strokeWidth: 3 }),
    box(700, 450, 140, 56, "R₁", t.soft, t.strong, { radius: 4, bold: true }),
    box(700, 540, 140, 56, "R₂", t.soft, t.strong, { radius: 4, bold: true }),
    line(640, 478, 640, 568, t.strong, { strokeWidth: 3 }),
    line(900, 478, 900, 568, t.strong, { strokeWidth: 3 }),
    line(640, 478, 700, 478, t.strong, { strokeWidth: 3 }),
    line(640, 568, 700, 568, t.strong, { strokeWidth: 3 }),
    line(840, 478, 900, 478, t.strong, { strokeWidth: 3 }),
    line(840, 568, 900, 568, t.strong, { strokeWidth: 3 }),
    line(600, 523, 640, 523, t.strong, { strokeWidth: 3 }),
    line(900, 523, 940, 523, t.strong, { strokeWidth: 3 }),
    box(M, 640, W - 2 * M, 100, "Doplň: R₁ = 4 Ω, R₂ = 6 Ω. Kolik je R za sebou?", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("skupenstvi", "Fyzika", "Změny skupenství", "Tání, tuhnutí, vypařování, kapalnění a sublimace.", (t) => [
    ...title("Změny skupenství", t),
    oval(80, 300, 250, 150, "Pevné\n(led)", t.soft, t.strong, { bold: true, fontSize: 24 }),
    oval(437, 300, 250, 150, "Kapalné\n(voda)", t.soft, t.strong, { bold: true, fontSize: 24 }),
    oval(793, 300, 250, 150, "Plynné\n(pára)", t.soft, t.strong, { bold: true, fontSize: 24 }),
    arrow(330, 345, 437, 345, t.strong),
    text(300, 270, 170, 30, "tání", { align: "center" }),
    arrow(437, 405, 330, 405, t.strong),
    text(300, 412, 170, 30, "tuhnutí", { align: "center" }),
    arrow(687, 345, 793, 345, t.strong),
    text(640, 250, 200, 50, "vypařování, var", { align: "center" }),
    arrow(793, 405, 687, 405, t.strong),
    text(640, 412, 200, 30, "kapalnění", { align: "center" }),
    arrow(205, 300, 918, 220, t.strong, { dash: true }),
    text(420, 160, 300, 30, "sublimace", { align: "center" }),
    arrow(918, 450, 205, 530, t.strong, { dash: true }),
    text(420, 520, 300, 30, "desublimace", { align: "center" }),
    box(M, 620, W - 2 * M, 120, "Teplo dodáváme: tání, vypařování, sublimace.\nTeplo se uvolňuje: tuhnutí, kapalnění, desublimace.", t.softer, t.strong),
  ]),
  tmpl("veliciny-jednotky", "Fyzika", "Veličiny a jednotky", "Základní veličiny SI a předpony.", (t) =>
    [
      ...title("Veličiny a jednotky", t),
      ...card(M, 130, 500, 610, "Základní veličiny SI", "délka – l – metr (m)\nhmotnost – m – kilogram (kg)\nčas – t – sekunda (s)\nteplota – T – kelvin (K)\nelektrický proud – I – ampér (A)\nlátkové množství – n – mol (mol)\nsvítivost – I – kandela (cd)", t),
      ...card(570, 130, W - M - 570, 610, "Předpony", "mega (M) = 1 000 000\nkilo (k) = 1 000\nhekto (h) = 100\ndeci (d) = 0,1\ncenti (c) = 0,01\nmili (m) = 0,001\nmikro (μ) = 0,000 001", t),
    ],
  ),

  // ---- Matematika ----
  tmpl("pythagorova-veta", "Matematika", "Pythagorova věta", "Pravoúhlý trojúhelník, vzorec a trojice.", (t) => [
    ...title("Pythagorova věta", t),
    { ...item("path", 120, 160, 360, 300, { stroke: t.strong, strokeWidth: 4, fill: t.soft }), points: [0, 0, 0, 300, 360, 300, 0, 0] },
    item("rect", 120, 430, 30, 30, { fill: "transparent", stroke: t.strong, strokeWidth: 2, radius: 0 }),
    box(120, 470, 360, 60, "c² = a² + b²", t.soft, t.strong, { fontSize: 32, bold: true }),
    text(60, 290, 60, 40, "b", { fontSize: 30, bold: true, align: "center" }),
    text(270, 410, 60, 40, "a", { fontSize: 30, bold: true, align: "center" }),
    text(300, 250, 60, 40, "c", { fontSize: 30, bold: true, align: "center" }),
    ...card(560, 130, W - M - 560, 260, "Platí jen v pravoúhlém trojúhelníku", "c – přepona (naproti pravému úhlu, nejdelší)\na, b – odvěsny\nc = √(a² + b²)\na = √(c² − b²)", t),
    ...card(560, 410, W - M - 560, 170, "Pythagorejské trojice", "3, 4, 5 · 6, 8, 10 · 5, 12, 13 · 8, 15, 17", t),
    box(560, 600, W - M - 560, 140, "Doplň: odvěsny 9 cm a 12 cm.\nPřepona c = ?", "#ffffff", t.strong, { dash: true }),
    box(120, 560, 360, 180, "Úhlopříčka čtverce: a · √2\nObdélník a × b: √(a² + b²)", t.softer, t.strong, { fontSize: 18 }),
  ]),
  tmpl("obvody-obsahy", "Matematika", "Obvody a obsahy", "Čtverec, obdélník, trojúhelník a kruh.", (t) =>
    [
      ...title("Obvody a obsahy", t),
      ...cardGrid(
        [
          ["Čtverec", "o = 4 · a\nS = a · a = a²"],
          ["Obdélník", "o = 2 · (a + b)\nS = a · b"],
          ["Trojúhelník", "o = a + b + c\nS = a · vₐ / 2"],
          ["Kruh", "o = 2 · π · r = π · d\nS = π · r²\nπ ≐ 3,14"],
          ["Rovnoběžník", "o = 2 · (a + b)\nS = a · vₐ"],
          ["Lichoběžník", "S = (a + c) · v / 2"],
        ],
        3,
        t,
      ),
    ],
  ),
  tmpl("objemy-teles", "Matematika", "Objem a povrch těles", "Krychle, kvádr, hranol, válec a jehlan.", (t) =>
    [
      ...title("Objem a povrch těles", t),
      ...cardGrid(
        [
          ["Krychle", "V = a³\nS = 6 · a²"],
          ["Kvádr", "V = a · b · c\nS = 2 · (ab + bc + ac)"],
          ["Hranol", "V = Sₚ · v\nS = 2 · Sₚ + S pláště"],
          ["Válec", "V = π · r² · v\nS = 2πr² + 2πrv"],
          ["Jehlan", "V = Sₚ · v / 3"],
          ["Jednotky", "1 dm³ = 1 litr\n1 m³ = 1 000 litrů\n1 cm³ = 1 ml"],
        ],
        3,
        t,
      ),
    ],
  ),
  tmpl("procenta", "Matematika", "Procenta", "Část, základ a počet procent.", (t) => [
    ...title("Procenta", t),
    ...formulaTriangle(300, 150, 400, "část", "základ", "p/100", t),
    text(80, 520, 440, 60, "část = základ · p / 100\nzáklad = část : (p / 100)", { fontSize: 20, align: "center", bold: true }),
    ...card(560, 130, W - M - 560, 250, "Užitečné", "1 % = setina celku\n50 % = polovina · 25 % = čtvrtina\nzdražení o 15 % → · 1,15\nsleva 20 % → · 0,8", t),
    ...card(560, 400, W - M - 560, 200, "Úrok", "úrok = jistina · úroková míra\nz úroku z vkladu se platí daň 15 %", t),
    box(80, 610, 440, 130, "Příklad: 15 % z 240\n240 · 0,15 = 36", t.soft, t.strong),
    box(560, 620, W - M - 560, 120, "Doplň: 18 je 30 % z čísla …", "#ffffff", t.strong, { dash: true }),
  ]),
  tmpl("linearni-funkce", "Matematika", "Lineární funkce", "Graf y = k·x + q v soustavě souřadnic.", (t) => {
    const ox = 330, oy = 450, u = 40;
    const grid: CanvasItem[] = [];
    for (let i = -6; i <= 6; i++) {
      grid.push(line(ox + i * u, oy - 7 * u, ox + i * u, oy + 7 * u, "#d1d5db", { strokeWidth: 1 }));
      grid.push(line(ox - 6 * u, oy + i * u, ox + 6 * u, oy + i * u, "#d1d5db", { strokeWidth: 1 }));
    }
    return [
      ...title("Lineární funkce", t),
      ...grid,
      arrow(ox - 6 * u, oy, ox + 6.5 * u, oy, INK, { strokeWidth: 2 }),
      arrow(ox, oy + 7 * u, ox, oy - 7.5 * u, INK, { strokeWidth: 2 }),
      text(ox + 6.5 * u, oy + 4, 30, 30, "x", { fontSize: 20, bold: true }),
      text(ox + 8, oy - 7.6 * u, 30, 30, "y", { fontSize: 20, bold: true }),
      line(ox - 3.5 * u, oy + 6 * u, ox + 2.5 * u, oy - 6 * u, t.strong, { strokeWidth: 4 }),
      ...card(640, 130, W - M - 640, 300, "y = k · x + q", "k – směrnice: o kolik se změní y, když x vzroste o 1\nk > 0 roste, k < 0 klesá\nq – kde graf protne osu y", t),
      box(640, 450, W - M - 640, 130, "Na obrázku: y = 2x + 1", t.soft, t.strong, { fontSize: 24, bold: true }),
      box(640, 600, W - M - 640, 140, "Doplň: nakresli y = −x + 3", "#ffffff", t.strong, { dash: true }),
    ];
  }),
  tmpl("vzorce-vyrazy", "Matematika", "Vzorce pro výrazy", "(a + b)², (a − b)², a² − b².", (t) =>
    [
      ...title("Vzorce pro výrazy", t),
      ...cardGrid(
        [
          ["Druhá mocnina součtu", "(a + b)² = a² + 2ab + b²"],
          ["Druhá mocnina rozdílu", "(a − b)² = a² − 2ab + b²"],
          ["Rozdíl čtverců", "a² − b² = (a + b) · (a − b)"],
          ["Vytýkání", "6x² − 9x = 3x · (2x − 3)"],
        ],
        2,
        t,
        130,
        H - M,
        22,
        { fontSize: 26 },
      ),
    ],
  ),
  tmpl("zlomky", "Matematika", "Počítání se zlomky", "Krácení, sčítání, násobení a dělení.", (t) =>
    [
      ...title("Zlomky", t),
      ...cardGrid(
        [
          ["Krácení", "12/18 = 2/3\n(dělím čitatel i jmenovatel stejným číslem)"],
          ["Sčítání a odčítání", "2/3 + 1/4 = 8/12 + 3/12 = 11/12\n(společný jmenovatel)"],
          ["Násobení", "3/5 · 10/9 = 30/45 = 2/3\n(čitatel · čitatel, jmenovatel · jmenovatel)"],
          ["Dělení", "4/7 : 2/21 = 4/7 · 21/2 = 6\n(násobím převráceným zlomkem)"],
        ],
        2,
        t,
      ),
    ],
  ),
  tmpl("souradnice", "Matematika", "Čtverečkovaná síť s osami", "Prázdná soustava souřadnic na grafy.", (t) => {
    const ox = W / 2, oy = 440, u = 32;
    const grid: CanvasItem[] = [];
    for (let i = -16; i <= 16; i++) grid.push(line(ox + i * u, oy - 9 * u, ox + i * u, oy + 9 * u, "#d1d5db", { strokeWidth: 1 }));
    for (let i = -9; i <= 9; i++) grid.push(line(ox - 16 * u, oy + i * u, ox + 16 * u, oy + i * u, "#d1d5db", { strokeWidth: 1 }));
    return [
      ...title("Graf", t).slice(0, 1),
      ...grid,
      arrow(ox - 16 * u, oy, ox + 16.5 * u, oy, INK, { strokeWidth: 2 }),
      arrow(ox, oy + 9 * u, ox, oy - 9.5 * u, INK, { strokeWidth: 2 }),
    ];
  }),

  // ---- Chemie ----
  tmpl("stavba-atomu", "Chemie", "Stavba atomu", "Jádro, obal, protony, neutrony a elektrony.", (t) => [
    ...title("Stavba atomu", t),
    item("ellipse", 120, 170, 420, 420, { fill: "#ffffff", stroke: t.strong, strokeWidth: 2, dash: true }),
    item("ellipse", 200, 250, 260, 260, { fill: "transparent", stroke: t.strong, strokeWidth: 2, dash: true }),
    oval(290, 340, 80, 80, "jádro", t.soft, t.strong, { fontSize: 16, bold: true }),
    oval(318, 236, 28, 28, "−", "#93c5fd", "#2563eb", { fontSize: 18, bold: true }),
    oval(446, 366, 28, 28, "−", "#93c5fd", "#2563eb", { fontSize: 18, bold: true }),
    oval(150, 300, 28, 28, "−", "#93c5fd", "#2563eb", { fontSize: 18, bold: true }),
    oval(400, 560, 28, 28, "−", "#93c5fd", "#2563eb", { fontSize: 18, bold: true }),
    text(120, 610, 420, 60, "obal s elektrony", { align: "center", fontSize: 20 }),
    ...card(600, 130, W - M - 600, 290, "Jádro (kladné)", "protony p⁺ – kladný náboj\nneutrony n⁰ – bez náboje\nProtonové číslo Z = počet protonů. Určuje prvek.", t),
    ...card(600, 440, W - M - 600, 300, "Obal (záporný)", "elektrony e⁻ – záporný náboj\nV neutrálním atomu je elektronů stejně jako protonů.\nNukleonové číslo A = protony + neutrony.", t),
  ]),
  tmpl("ph-stupnice", "Chemie", "Stupnice pH", "Kyselé, neutrální a zásadité roztoky.", (t) => {
    const colors = ["#dc2626", "#ea580c", "#f97316", "#f59e0b", "#eab308", "#facc15", "#a3e635", "#22c55e", "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#7c3aed", "#9333ea", "#a21caf"];
    const u = (W - 2 * M) / 15;
    return [
      ...title("Stupnice pH", t),
      ...colors.map((c, i) => box(M + i * u, 200, u, 110, String(i), c, "#ffffff", { radius: 0, color: "#ffffff", bold: true, fontSize: 24 })),
      text(M, 320, 7 * u, 40, "← kyselé", { fontSize: 24, bold: true, color: "#dc2626" }),
      text(M + 7 * u, 320, u, 40, "7", { fontSize: 22, bold: true, align: "center" }),
      text(M + 8 * u, 320, 7 * u, 40, "zásadité →", { fontSize: 24, bold: true, color: "#7c3aed", align: "right" }),
      ...card(M, 400, 320, 340, "Kyselé (pH < 7)", "citron asi 2\nocet asi 3\nžaludeční šťáva asi 1–2", t),
      ...card(M + 341, 400, 320, 340, "Neutrální (pH = 7)", "čistá voda", t),
      ...card(M + 682, 400, W - 2 * M - 682, 340, "Zásadité (pH > 7)", "mýdlo asi 9–10\njedlá soda asi 8–9\nčisticí prostředky", t),
    ];
  }),
  tmpl("chemicka-rovnice", "Chemie", "Chemická rovnice", "Výchozí látky, produkty a vyčíslení.", (t) => [
    ...title("Chemická rovnice", t),
    box(M, 140, 420, 120, "výchozí látky\n(reaktanty)", t.soft, t.strong, { bold: true, fontSize: 24 }),
    arrow(M + 430, 200, W - M - 430, 200, t.strong, { strokeWidth: 5 }),
    box(W - M - 420, 140, 420, 120, "produkty", t.soft, t.strong, { bold: true, fontSize: 24 }),
    box(M, 300, W - 2 * M, 110, "2 H₂ + O₂ → 2 H₂O", "#ffffff", t.strong, { fontSize: 40, bold: true }),
    ...card(M, 440, 500, 300, "Zákon zachování hmotnosti", "Hmotnost výchozích látek se rovná hmotnosti produktů. Atomy nevznikají ani nezanikají.", t),
    ...card(570, 440, W - M - 570, 300, "Jak vyčíslit", "1. Spočítej atomy každého prvku vlevo i vpravo.\n2. Doplň koeficienty před vzorce, ne do nich.\n3. Na obou stranách musí být stejně atomů.", t),
  ]),
  tmpl("oddelovani-smesi", "Chemie", "Oddělování složek směsí", "Usazování, filtrace, destilace a krystalizace.", (t) =>
    [
      ...title("Oddělování složek směsí", t),
      ...cardGrid(
        [
          ["Usazování", "Těžší pevné částice klesnou ke dnu.\nPříklad: písek ve vodě."],
          ["Filtrace", "Kapalina projde filtrem, pevné částice zůstanou na něm.\nPříklad: kávová sedlina."],
          ["Destilace", "Kapalina se odpaří a páry zkapalní v chladiči. Odděluje kapaliny s různou teplotou varu."],
          ["Krystalizace", "Rozpuštěná látka se vyloučí ve formě krystalů, když se roztok ochlazuje nebo odpařuje.\nPříklad: sůl."],
        ],
        2,
        t,
      ),
    ],
  ),
  tmpl("nazvoslovi-oxidu", "Chemie", "Názvosloví: oxidační čísla", "Koncovky přídavných jmen podle oxidačního čísla.", (t) => {
    const rows: [string, string][] = [["I", "-ný"], ["II", "-natý"], ["III", "-itý"], ["IV", "-ičitý"], ["V", "-ičný / -ečný"], ["VI", "-ový"], ["VII", "-istý"], ["VIII", "-ičelý"]];
    const { x, w } = cols(4, 20);
    return [
      ...title("Oxidační čísla a koncovky", t),
      ...rows.map(([n, k], i) => box(x[i % 4], 140 + Math.floor(i / 4) * 170, w, 150, `${n}\n${k}`, i % 2 ? t.soft : t.softer, t.strong, { fontSize: 28, bold: true })),
      ...card(M, 500, W - 2 * M, 240, "Příklady", "Na₂O – oxid sodný (I)\nCaO – oxid vápenatý (II)\nCO₂ – oxid uhličitý (IV)\nSO₃ – oxid sírový (VI)", t),
    ];
  }),

  // ---- Přírodopis ----
  tmpl("kolobeh-vody", "Přírodopis", "Koloběh vody", "Výpar, kondenzace, srážky a odtok.", (t) => [
    ...title("Koloběh vody v přírodě", t),
    oval(420, 140, 300, 120, "Mraky\n(kondenzace)", "#e5e7eb", "#6b7280", { bold: true }),
    box(M, 600, W - 2 * M, 140, "Moře, řeky, jezera", "#bfdbfe", "#2563eb", { bold: true, fontSize: 26, radius: 30 }),
    oval(860, 160, 140, 140, "Slunce", "#fde68a", "#d97706", { bold: true }),
    arrow(250, 590, 420, 240, t.strong, { strokeWidth: 4 }),
    text(120, 380, 260, 60, "výpar (vypařování)", { bold: true, align: "center" }),
    arrow(720, 240, 860, 560, t.strong, { strokeWidth: 4 }),
    text(800, 380, 260, 60, "srážky (déšť, sníh)", { bold: true, align: "center" }),
    arrow(860, 590, 620, 590, t.strong, { strokeWidth: 4, dash: true }),
    text(500, 470, 380, 80, "odtok po povrchu a vsakování do půdy", { bold: true, align: "center" }),
  ]),
  tmpl("potravni-retezec", "Přírodopis", "Potravní řetězec", "Producent, konzumenti a rozkladači.", (t) => {
    const { x, w } = cols(4, 40);
    const steps: [string, string][] = [["Producent", "tráva\n(vyrábí živiny fotosyntézou)"], ["Konzument 1. řádu", "zajíc\n(býložravec)"], ["Konzument 2. řádu", "liška\n(masožravec)"], ["Konzument 3. řádu", "orel\n(vrcholový predátor)"]];
    return [
      ...title("Potravní řetězec", t),
      ...steps.flatMap(([h, b], i) => [...card(x[i], 180, w, 280, h, b, t, { align: "center" }), ...(i < 3 ? [arrow(x[i] + w + 4, 320, x[i + 1] - 4, 320, t.strong)] : [])]),
      text(M, 470, W - 2 * M, 40, "Šipka znamená „je potravou pro“.", { fontSize: 20, align: "center" }),
      box(M, 540, W - 2 * M, 200, "Rozkladači (bakterie, houby) rozkládají odumřelá těla na látky, které zase využijí rostliny.", t.soft, t.strong),
    ];
  }),
  tmpl("fotosynteza", "Přírodopis", "Fotosyntéza", "Co rostlina potřebuje a co vyrábí.", (t) => [
    ...title("Fotosyntéza", t),
    box(M, 150, 300, 110, "oxid uhličitý\nCO₂", t.softer, t.strong, { bold: true }),
    box(M, 290, 300, 110, "voda\nH₂O", t.softer, t.strong, { bold: true }),
    oval(420, 180, 280, 190, "list\n(chlorofyl, světlo)", "#bbf7d0", "#16a34a", { bold: true, fontSize: 22 }),
    box(W - M - 300, 150, 300, 110, "glukóza\nC₆H₁₂O₆", t.softer, t.strong, { bold: true }),
    box(W - M - 300, 290, 300, 110, "kyslík\nO₂", t.softer, t.strong, { bold: true }),
    arrow(M + 300, 205, 420, 260, t.strong),
    arrow(M + 300, 345, 420, 300, t.strong),
    arrow(700, 260, W - M - 300, 205, t.strong),
    arrow(700, 300, W - M - 300, 345, t.strong),
    box(M, 440, W - 2 * M, 110, "6 CO₂ + 6 H₂O → C₆H₁₂O₆ + 6 O₂", "#ffffff", t.strong, { fontSize: 34, bold: true }),
    ...card(M, 570, W - 2 * M, 170, "Kde a proč", "Probíhá v chloroplastech zelených částí rostlin za světla. Rostlina tak získává živiny a do vzduchu uvolňuje kyslík.", t),
  ]),
  tmpl("bunka", "Přírodopis", "Rostlinná a živočišná buňka", "Co mají společné a čím se liší.", (t) => [
    ...title("Rostlinná a živočišná buňka", t),
    item("ellipse", 170, 150, 480, 480, { fill: "#bbf7d0", stroke: "#16a34a", strokeWidth: 3, opacity: 0.55 }),
    item("ellipse", 470, 150, 480, 480, { fill: "#fecaca", stroke: "#dc2626", strokeWidth: 3, opacity: 0.55 }),
    text(200, 300, 260, 200, "Jen rostlinná:\nbuněčná stěna\nchloroplasty\nvelká vakuola", { fontSize: 19, align: "center" }),
    text(470, 300, 180, 200, "Obě:\njádro\ncytoplazma\nmembrána\nmitochondrie", { fontSize: 19, align: "center", bold: true }),
    text(680, 330, 240, 120, "Jen živočišná:\nbez buněčné stěny\na chloroplastů", { fontSize: 19, align: "center" }),
    text(170, 660, 480, 40, "Rostlinná buňka", { fontSize: 22, bold: true, align: "center" }),
    text(470, 660, 480, 40, "Živočišná buňka", { fontSize: 22, bold: true, align: "center" }),
  ]),
  tmpl("soustavy-tela", "Přírodopis", "Soustavy lidského těla", "Co která soustava dělá.", (t) =>
    [
      ...title("Soustavy lidského těla", t),
      ...cardGrid(
        [
          ["Oběhová", "srdce a cévy – rozvádí krev"],
          ["Dýchací", "plíce – výměna kyslíku a CO₂"],
          ["Trávicí", "zpracování potravy a vstřebání živin"],
          ["Nervová", "mozek a nervy – řízení těla"],
          ["Vylučovací", "ledviny – odstraňují odpadní látky"],
          ["Opěrná a pohybová", "kosti a svaly – opora a pohyb"],
        ],
        3,
        t,
      ),
    ],
  ),

  // ---- Čeština ----
  tmpl("slovni-druhy", "Čeština", "Slovní druhy", "Ohebné a neohebné slovní druhy.", (t) => [
    ...title("Slovní druhy", t),
    ...card(M, 130, 500, 610, "Ohebné (mění tvar)", "1. podstatná jména – pes, Praha\n2. přídavná jména – velký, jarní\n3. zájmena – já, tvůj, ten\n4. číslovky – dva, první\n5. slovesa – běžet, psát", t),
    ...card(570, 130, W - M - 570, 610, "Neohebné", "6. příslovce – rychle, zítra\n7. předložky – na, v, s\n8. spojky – a, ale, že\n9. částice – ať, kéž, prý\n10. citoslovce – haf, au", t),
  ]),
  tmpl("vetne-cleny", "Čeština", "Větné členy", "Základní skladební dvojice a rozvíjející členy.", (t) => [
    ...title("Větné členy", t),
    box(260, 140, 280, 90, "Podmět\nkdo, co?", t.soft, t.strong, { bold: true }),
    box(580, 140, 280, 90, "Přísudek\nco dělá?", t.soft, t.strong, { bold: true }),
    text(260, 236, 600, 36, "základní skladební dvojice", { align: "center", fontSize: 20 }),
    ...cardGrid(
      [
        ["Předmět", "pádové otázky kromě 1. a 5. pádu\nDal dárek sestře."],
        ["Přívlastek", "jaký, který, čí?\nzelený strom, dům u řeky"],
        ["Příslovečné určení", "kde, kdy, jak, proč…\nPřijdu zítra."],
        ["Doplněk", "rozvíjí podstatné jméno i sloveso\nVrátil se unavený."],
      ],
      4,
      t,
      300,
    ),
  ]),
  tmpl("osnova-vypravovani", "Čeština", "Osnova vypravování", "Úvod, zápletka, vyvrcholení, rozuzlení, závěr.", (t) => {
    const parts: [string, string][] = [["Úvod", "kdo, kde, kdy"], ["Zápletka", "co se začne dít"], ["Vyvrcholení", "nejnapínavější místo"], ["Rozuzlení", "jak se to vyřeší"], ["Závěr", "jak to dopadlo"]];
    const { x, w } = cols(5, 20);
    return [
      ...title("Osnova vypravování", t),
      line(M, 640, W / 2, 200, t.strong, { strokeWidth: 3, dash: true }),
      line(W / 2, 200, W - M, 640, t.strong, { strokeWidth: 3, dash: true }),
      ...parts.flatMap(([h, b], i) => card(x[i], i === 2 ? 220 : i % 4 === 0 ? 500 : 360, w, 200, h, b, t, { align: "center" })),
    ];
  }),
  tmpl("literarni-druhy", "Čeština", "Literární druhy a žánry", "Lyrika, epika, drama.", (t) =>
    [
      ...title("Literární druhy a žánry", t),
      ...cardGrid(
        [
          ["Lyrika", "city a nálady, bez děje\n\nžánry: báseň, píseň, óda, elegie"],
          ["Epika", "vypráví děj\n\nžánry: pohádka, pověst, bajka, báje, povídka, román"],
          ["Drama", "děj v rozhovorech, pro divadlo\n\nžánry: komedie, tragédie, činohra"],
        ],
        3,
        t,
      ),
    ],
  ),
  tmpl("pady", "Čeština", "Pády a pádové otázky", "Sedm pádů s otázkami.", (t) => {
    const rows: [string, string][] = [["1.", "kdo, co"], ["2.", "koho, čeho"], ["3.", "komu, čemu"], ["4.", "koho, co"], ["5.", "oslovujeme, voláme"], ["6.", "o kom, o čem"], ["7.", "s kým, s čím"]];
    return [
      ...title("Pády", t),
      ...rows.flatMap(([n, q], i) => [box(260, 130 + i * 88, 120, 76, n, t.soft, t.strong, { bold: true, fontSize: 28 }), box(400, 130 + i * 88, 460, 76, q, "#ffffff", t.strong, { fontSize: 24 })]),
    ];
  }),

  // ---- Dějepis ----
  tmpl("udalost", "Dějepis", "Historická událost", "Příčiny, průběh, důsledky a osobnosti.", (t) =>
    [
      ...title("Událost:", t),
      ...cardGrid(
        [
          ["Kdy a kde", ""],
          ["Příčiny", ""],
          ["Průběh", ""],
          ["Důsledky", ""],
          ["Důležité osobnosti", ""],
          ["Co si zapamatovat", ""],
        ],
        3,
        t,
      ),
    ],
  ),
  tmpl("osobnost", "Dějepis", "Karta osobnosti", "Život, čím se proslavil a souvislosti.", (t) => [
    ...title("Osobnost:", t),
    box(M, 130, 300, 360, "Obrázek", t.softer, t.strong, { dash: true, color: "#6b7280" }),
    ...card(370, 130, W - M - 370, 360, "Život", "Narození:\nÚmrtí:\nZemě:\nObdobí:", t),
    ...card(M, 510, (W - 2 * M - 20) / 2, 230, "Čím se proslavil/a", "", t),
    ...card(M + (W - 2 * M + 20) / 2, 510, (W - 2 * M - 20) / 2, 230, "Zajímavost", "", t),
  ]),
  tmpl("historicka-obdobi", "Dějepis", "Historická období", "Pravěk, starověk, středověk a novověk.", (t) => {
    const parts: [string, string][] = [
      ["Pravěk", "do vzniku písma\n(asi 3500 př. n. l.)"],
      ["Starověk", "asi 3500 př. n. l. – 476\n(pád Západořímské říše)"],
      ["Středověk", "476 – 1492\n(objevení Ameriky)"],
      ["Novověk", "od 1492\n(dnes nejnovější dějiny)"],
    ];
    const { x, w } = cols(4, 16);
    return [
      ...title("Historická období", t),
      arrow(M, 460, W - M, 460, t.strong, { strokeWidth: 5 }),
      ...parts.flatMap(([h, b], i) => card(x[i], 200, w, 230, h, b, t, { align: "center" })),
      box(M, 520, W - 2 * M, 220, "Data hranic jsou dohoda historiků. Ve škole se nejčastěji používají tato.", t.softer, t.strong),
    ];
  }),

  // ---- Zeměpis ----
  tmpl("svetove-strany", "Zeměpis", "Světové strany", "Kompasová růžice se zkratkami.", (t) => {
    const cx = 330, cy = 450, r = 230;
    const sides: [string, number, number][] = [["S", 0, -1], ["J", 0, 1], ["V", 1, 0], ["Z", -1, 0], ["SV", 0.7, -0.7], ["SZ", -0.7, -0.7], ["JV", 0.7, 0.7], ["JZ", -0.7, 0.7]];
    return [
      ...title("Světové strany", t),
      oval(cx - r, cy - r, 2 * r, 2 * r, "", t.softer, t.strong),
      ...sides.flatMap(([s, dx, dy]) => [arrow(cx, cy, cx + dx * (r - 40), cy + dy * (r - 40), t.strong, { strokeWidth: s.length === 1 ? 4 : 2 }), text(cx + dx * (r - 10) - 30, cy + dy * (r - 10) - 18, 60, 36, s, { fontSize: s.length === 1 ? 30 : 22, bold: true, align: "center" })]),
      ...card(640, 140, W - M - 640, 600, "Zkratky", "S – sever\nJ – jih\nV – východ\nZ – západ\nSV – severovýchod\nSZ – severozápad\nJV – jihovýchod\nJZ – jihozápad\n\nNa mapě je sever obvykle nahoře.", t),
    ];
  }),
  tmpl("stavba-zeme", "Zeměpis", "Stavba Země", "Zemská kůra, plášť a jádro.", (t) => [
    ...title("Stavba Země", t),
    oval(110, 170, 520, 520, "", "#a16207", "#713f12"),
    oval(160, 220, 420, 420, "", "#f97316", "#c2410c"),
    oval(250, 310, 240, 240, "", "#facc15", "#ca8a04"),
    oval(310, 370, 120, 120, "", "#fef08a", "#ca8a04"),
    ...card(680, 140, W - M - 680, 600, "Od povrchu ke středu", "zemská kůra – tenká, pevná\n\nplášť – nejobjemnější vrstva\n\nvnější jádro – tekuté\n\nvnitřní jádro – pevné, nejteplejší", t),
  ]),
  tmpl("profil-statu", "Zeměpis", "Profil státu", "Poloha, obyvatelstvo, hospodářství.", (t) =>
    [
      ...title("Stát:", t),
      ...cardGrid(
        [
          ["Poloha a sousedé", ""],
          ["Hlavní město", ""],
          ["Rozloha a obyvatelé", ""],
          ["Jazyk a měna", ""],
          ["Příroda a podnebí", ""],
          ["Hospodářství a zajímavosti", ""],
        ],
        3,
        t,
      ),
    ],
  ),

  // ---- Angličtina ----
  tmpl("present-simple-continuous", "Angličtina", "Present simple × continuous", "Kdy který čas, tvar a signální slova.", (t) => [
    ...title("Present simple × Present continuous", t),
    ...card(M, 130, 500, 610, "Present simple", "Co se děje pravidelně, fakta.\n\nI work. She works.\nDo you work? He doesn't work.\n\nSignální slova: always, usually, often, sometimes, never, every day", t),
    ...card(570, 130, W - M - 570, 610, "Present continuous", "Co se děje právě teď.\n\nI am working. She is working.\nAre you working? He isn't working.\n\nSignální slova: now, at the moment, today, look!", t),
  ]),
  tmpl("nepravidelna-slovesa", "Angličtina", "Nepravidelná slovesa", "Tabulka tří tvarů s příklady.", (t) => {
    const heads = ["Infinitive", "Past simple", "Past participle", "Česky"];
    const rows = [["go", "went", "gone", "jít"], ["see", "saw", "seen", "vidět"], ["write", "wrote", "written", "psát"], ["", "", "", ""], ["", "", "", ""]];
    const { x, w } = cols(4, 12);
    return [
      ...title("Nepravidelná slovesa", t),
      ...heads.map((hd, i) => box(x[i], 130, w, 60, hd, t.soft, t.strong, { bold: true, radius: 8 })),
      ...rows.flatMap((r, ri) => r.map((c, ci) => box(x[ci], 204 + ri * 108, w, 96, c, "#ffffff", t.strong, { radius: 8, fontSize: 24 }))),
    ];
  }),
];

/** A canvas made from a template, on its page size. */
export function canvasFromTemplate(t: CanvasTemplate): CanvasDoc {
  const size = PAGE_SIZES.find((s) => s.id === t.size) ?? PAGE_SIZES[0];
  const doc = emptyCanvas(size.width, size.height);
  doc.items = t.build();
  return doc;
}

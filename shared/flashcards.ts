// Flashcards (kartičky): a deck is an ordinary Markdown note, so it syncs like any other note.
//
//   ---
//   type: kartičky
//   zdroj: "[[Přídavná jména]]"
//   ---
//   # Přídavná jména – kartičky
//
//   ## Které přídavné jméno je měkké?
//   - ( ) hnědý
//   - (x) cizí
//   > Měkká přídavná jména mají -í ve všech rodech.
//
//   ## Výsledky kol
//   - 2026-12-01 18:20 · 7 z 10
//
// Answers use "( )" / "(x)" instead of task checkboxes, so they never show up as tasks. The right
// answer lives in the file and is checked by code (scoreRound); the AI only writes the cards and
// the review text.

export interface Card {
  question: string;
  answers: [string, string];
  /** Index of the right answer in `answers`. */
  correct: 0 | 1;
  explain?: string;
}

export interface Round {
  at: string;
  score: number;
  total: number;
}

export interface Deck {
  title: string;
  /** The note or topic the cards were made from. */
  source?: string;
  cards: Card[];
  rounds: Round[];
}

export const DECK_FOLDER = "Kartičky";
const RESULTS_HEADING = "Výsledky kol";

export function isDeckFrontmatter(fm: Record<string, unknown> | undefined): boolean {
  const t = typeof fm?.type === "string" ? fm.type.toLowerCase() : "";
  return t === "kartičky" || t === "karticky" || t === "flashcards";
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

// ---------- file format ----------

export function serializeDeck(deck: Deck): string {
  const out: string[] = ["---", "type: kartičky"];
  if (deck.source) out.push(`zdroj: ${JSON.stringify(deck.source)}`);
  out.push("---", "", `# ${oneLine(deck.title)}`, "");
  for (const c of deck.cards) {
    out.push(`## ${oneLine(c.question)}`);
    c.answers.forEach((a, i) => out.push(`- (${i === c.correct ? "x" : " "}) ${oneLine(a)}`));
    if (c.explain?.trim()) out.push(`> ${oneLine(c.explain)}`);
    out.push("");
  }
  if (deck.rounds.length) {
    out.push(`## ${RESULTS_HEADING}`);
    for (const r of deck.rounds) out.push(`- ${r.at} · ${r.score} z ${r.total}`);
    out.push("");
  }
  return out.join("\n");
}

/** Reads a deck from its Markdown. Cards that are not exactly two answers with one marked right are skipped. */
export function parseDeck(content: string, fallbackTitle = "Kartičky"): Deck {
  let body = content;
  const fm: Record<string, string> = {};
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (m) {
    body = content.slice(m[0].length);
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([\wěščřžýáíéůú]+):\s*(.*)$/i);
      if (kv) fm[kv[1].toLowerCase()] = kv[2].trim().replace(/^"(.*)"$/, "$1").replace(/\\"/g, '"');
    }
  }
  const deck: Deck = { title: fallbackTitle, source: fm.zdroj || fm.source || undefined, cards: [], rounds: [] };
  let card: { question: string; answers: string[]; correct: number[]; explain: string[] } | null = null;
  let inResults = false;
  const flush = () => {
    if (card && card.answers.length === 2 && card.correct.length === 1) {
      deck.cards.push({
        question: card.question,
        answers: [card.answers[0], card.answers[1]],
        correct: card.correct[0] as 0 | 1,
        explain: card.explain.join(" ").trim() || undefined,
      });
    }
    card = null;
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    let x: RegExpMatchArray | null;
    if ((x = line.match(/^# (.+)$/))) {
      deck.title = x[1].trim();
    } else if ((x = line.match(/^## (.+)$/))) {
      flush();
      inResults = x[1].trim() === RESULTS_HEADING;
      if (!inResults) card = { question: x[1].trim(), answers: [], correct: [], explain: [] };
    } else if (inResults && (x = line.match(/^- (.+?) · (\d+) z (\d+)$/))) {
      deck.rounds.push({ at: x[1], score: Number(x[2]), total: Number(x[3]) });
    } else if (card && (x = line.match(/^[-*] \(([ xX])\) (.+)$/))) {
      if (x[1] !== " ") card.correct.push(card.answers.length);
      card.answers.push(x[2].trim());
    } else if (card && (x = line.match(/^> ?(.*)$/))) {
      card.explain.push(x[1]);
    }
  }
  flush();
  return deck;
}

// ---------- making cards with AI ----------

export const FLASHCARD_SYSTEM = `You write study flashcards for the Vimmi notes app, for Czech pupils (often 9th graders preparing for the CERMAT entrance exams).

Return ONLY a JSON array, no other text and no code fences. Each item:
{"q": "question", "right": "the correct answer", "wrong": "one wrong but plausible answer", "why": "one short sentence explaining the correct answer"}

Rules:
- Exactly two answers per card: one clearly correct, one clearly wrong. Never two answers that could both be right.
- Base the cards on the given text when there is one; do not add facts that contradict it.
- Short questions and short answers (an answer is a word, a number or a short phrase). The wrong answer is a typical mistake, not nonsense.
- Write in the language of the text (usually Czech), with correct Czech spelling.
- Vary the cards: definitions, examples, typical mistakes, small calculations where it fits.`;

export function generatePrompt(input: { text?: string; topic?: string; count: number }): string {
  const what = input.text?.trim()
    ? `Make ${input.count} flashcards from this note.\n\n<note>\n${input.text.slice(0, 40_000)}\n</note>`
    : `Make ${input.count} flashcards on this topic: ${input.topic?.trim()}`;
  return `${what}\n\nReturn the JSON array only.`;
}

/** A small seeded random generator, so tests can fix the shuffle. */
export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Turns the model's reply into cards. Tolerates code fences and text around the array; drops items
 * without a question or with equal answers. The order of the two answers is shuffled here, in code,
 * so the right one is not always first.
 */
export function cardsFromModel(reply: string, random: () => number = Math.random): Card[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("AI nevrátila kartičky ve správném tvaru. Zkus to znovu.");
  let items: unknown;
  try {
    items = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new Error("AI nevrátila kartičky ve správném tvaru. Zkus to znovu.");
  }
  if (!Array.isArray(items)) throw new Error("AI nevrátila kartičky ve správném tvaru. Zkus to znovu.");
  const cards: Card[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const q = oneLine(String(o.q ?? o.question ?? ""));
    const right = oneLine(String(o.right ?? o.correct ?? ""));
    const wrong = oneLine(String(o.wrong ?? o.incorrect ?? ""));
    const why = oneLine(String(o.why ?? o.explain ?? ""));
    if (!q || !right || !wrong || right.toLowerCase() === wrong.toLowerCase() || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    const rightFirst = random() < 0.5;
    cards.push({
      question: q,
      answers: rightFirst ? [right, wrong] : [wrong, right],
      correct: rightFirst ? 0 : 1,
      explain: why || undefined,
    });
  }
  if (!cards.length) throw new Error("AI nevytvořila žádnou použitelnou kartičku. Zkus to znovu nebo s delší poznámkou.");
  return cards;
}

// ---------- a round ----------

export interface Pick {
  card: Card;
  picked: 0 | 1;
}

export interface RoundResult {
  score: number;
  total: number;
  wrong: { card: Card; picked: string; right: string }[];
}

/** Scores a round by the answers stored in the cards (never by the AI). */
export function scoreRound(picks: Pick[]): RoundResult {
  const wrong = picks
    .filter((p) => p.picked !== p.card.correct)
    .map((p) => ({ card: p.card, picked: p.card.answers[p.picked], right: p.card.answers[p.card.correct] }));
  return { score: picks.length - wrong.length, total: picks.length, wrong };
}

export const REVIEW_SYSTEM = `You are a friendly tutor in the Vimmi notes app. A pupil just finished a round of flashcards. The score was computed by the app and is correct; do not recompute or doubt it.

Write a short review in Czech Markdown (about 80–150 words), with these parts:
- **Skóre**: repeat the score as given.
- **Co šlo dobře**: one or two sentences.
- **Co zopakovat**: the topics behind the mistakes, as a short list.
- **Vysvětlení chyb**: for each mistake one short sentence why the right answer is right.
If there are no mistakes, praise briefly and suggest what to practise next. No preamble.`;

export function reviewPrompt(deckTitle: string, picks: Pick[], result: RoundResult): string {
  const lines = picks.map((p, i) => {
    const ok = p.picked === p.card.correct;
    return `${i + 1}. ${p.card.question} | odpověď žáka: ${p.card.answers[p.picked]} | ${ok ? "SPRÁVNĚ" : `ŠPATNĚ, správně: ${p.card.answers[p.card.correct]}`}${p.card.explain ? ` | vysvětlení z kartičky: ${p.card.explain}` : ""}`;
  });
  return `Sada: ${deckTitle}\nSkóre: ${result.score} z ${result.total}\n\nOdpovědi:\n${lines.join("\n")}`;
}

/** The review without AI (no key, or the AI failed): score and the mistakes with their explanations. */
export function plainReview(result: RoundResult): string {
  const head = `**Skóre: ${result.score} z ${result.total}**`;
  if (!result.wrong.length) return `${head}\n\nVšechno správně. Výborně!`;
  const list = result.wrong.map((w) => `- ${w.card.question} → správně **${w.right}**${w.card.explain ? ` (${w.card.explain})` : ""}`);
  return `${head}\n\n**Co zopakovat:**\n${list.join("\n")}`;
}

/** A file name for a new deck: "Kartičky/<title> – kartičky.md", with a number if it exists. */
export function deckPath(title: string, exists: (p: string) => boolean): string {
  const clean = title.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "Kartičky";
  for (let i = 1; ; i++) {
    const p = `${DECK_FOLDER}/${clean} – kartičky${i > 1 ? ` ${i}` : ""}.md`;
    if (!exists(p)) return p;
  }
}

export function roundStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

import { describe, expect, it } from "vitest";
import {
  cardsFromModel,
  deckPath,
  isDeckFrontmatter,
  parseDeck,
  plainReview,
  reviewPrompt,
  scoreRound,
  seededRandom,
  serializeDeck,
  type Deck,
} from "../shared/flashcards";
import { parseNote, TASK_RE } from "../shared/markdown";

const deck: Deck = {
  title: "Přídavná jména – kartičky",
  source: "[[Přídavná jména]]",
  cards: [
    { question: "Které přídavné jméno je měkké?", answers: ["hnědý", "cizí"], correct: 1, explain: "Měkká mají -í ve všech rodech." },
    { question: "Kolik je 1 + 1?", answers: ["2", "4"], correct: 0 },
  ],
  rounds: [{ at: "2026-12-01 18:20", score: 1, total: 2 }],
};

describe("flashcards file", () => {
  it("round-trips through Markdown", () => {
    const md = serializeDeck(deck);
    expect(md).toContain("type: kartičky");
    expect(md).toContain("- (x) cizí");
    expect(parseDeck(md)).toEqual(deck);
  });

  it("never looks like tasks to the vault", () => {
    const md = serializeDeck(deck);
    expect(md.split("\n").some((l) => TASK_RE.test(l))).toBe(false);
    const body = md.replace(/^---[\s\S]*?---\n/, "");
    expect(parseNote("Kartičky/x.md", body, { type: "kartičky" }, { mtime: 0, ctime: 0 }).tasks).toEqual([]);
  });

  it("skips broken cards (one answer, two right answers)", () => {
    const md = "# Sada\n\n## Jen jedna\n- (x) a\n\n## Dvě správné\n- (x) a\n- (x) b\n\n## Dobrá\n- ( ) a\n- (x) b\n";
    const d = parseDeck(md);
    expect(d.title).toBe("Sada");
    expect(d.cards.map((c) => c.question)).toEqual(["Dobrá"]);
  });

  it("recognises decks by their type", () => {
    expect(isDeckFrontmatter({ type: "kartičky" })).toBe(true);
    expect(isDeckFrontmatter({ type: "Flashcards" })).toBe(true);
    expect(isDeckFrontmatter({ type: "project" })).toBe(false);
    expect(isDeckFrontmatter(undefined)).toBe(false);
  });

  it("names new decks without clashing", () => {
    const taken = new Set(["Kartičky/Zlomky – kartičky.md"]);
    expect(deckPath("Zlomky", (p) => taken.has(p))).toBe("Kartičky/Zlomky – kartičky 2.md");
    expect(deckPath("a/b: c", () => false)).toBe("Kartičky/a b c – kartičky.md");
  });
});

describe("cards from the AI", () => {
  it("reads the JSON array even with fences and text around it, and shuffles the answers in code", () => {
    const reply = 'Tady jsou:\n```json\n[{"q":"Kolik je 2 · 3?","right":"6","wrong":"5","why":"2 · 3 = 6"},{"q":"Hlavní město ČR?","right":"Praha","wrong":"Brno"}]\n```';
    const cards = cardsFromModel(reply, seededRandom(7));
    expect(cards).toHaveLength(2);
    for (const c of cards) expect(c.answers[c.correct]).toBe(c.question.startsWith("Kolik") ? "6" : "Praha");
    // Over many cards the right answer lands in both positions.
    const many = cardsFromModel(JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ q: `Q${i}`, right: "A", wrong: "B" }))), seededRandom(3));
    expect(new Set(many.map((c) => c.correct))).toEqual(new Set([0, 1]));
  });

  it("drops unusable items and fails clearly when nothing is left", () => {
    const reply = JSON.stringify([
      { q: "Stejné", right: "a", wrong: "A" },
      { q: "", right: "a", wrong: "b" },
      { q: "Dobrá", right: "a", wrong: "b" },
      { q: "dobrá", right: "c", wrong: "d" },
    ]);
    expect(cardsFromModel(reply).map((c) => c.question)).toEqual(["Dobrá"]);
    expect(() => cardsFromModel("Promiň, nemůžu.")).toThrow(/správném tvaru/);
    expect(() => cardsFromModel("[]")).toThrow(/žádnou použitelnou/);
  });
});

describe("a round", () => {
  it("is scored by the stored answers, not by the AI", () => {
    const picks = [
      { card: deck.cards[0], picked: 0 as const },
      { card: deck.cards[1], picked: 0 as const },
    ];
    const r = scoreRound(picks);
    expect(r).toMatchObject({ score: 1, total: 2 });
    expect(r.wrong[0]).toMatchObject({ picked: "hnědý", right: "cizí" });
    expect(reviewPrompt("Sada", picks, r)).toContain("Skóre: 1 z 2");
    expect(reviewPrompt("Sada", picks, r)).toContain("ŠPATNĚ, správně: cizí");
    expect(plainReview(r)).toContain("Skóre: 1 z 2");
    expect(plainReview(scoreRound([{ card: deck.cards[1], picked: 0 }]))).toContain("Všechno správně");
  });
});

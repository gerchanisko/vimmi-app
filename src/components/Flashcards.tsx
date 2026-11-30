// Flashcards (kartičky): create a deck with AI from a note or a topic, practise it, get a review.
// A deck is a Markdown note in Kartičky/ (shared/flashcards.ts), so it syncs like any note.
// The right answers are stored in the deck and checked here, in code; the AI only writes the
// cards and the review at the end of a round.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  deckPath,
  isDeckFrontmatter,
  parseDeck,
  plainReview,
  roundStamp,
  scoreRound,
  serializeDeck,
  type Card,
  type Deck,
  type Pick,
} from "../../shared/flashcards";
import { basename } from "../../shared/markdown";
import { saveDoc } from "../lib/docs";
import { renderMarkdown } from "../lib/render";
import { errorText, getState, openNote, refreshSnapshot, setState, toast, useApp } from "../lib/store";
import { Icon } from "./Icon";

const COUNTS = [5, 10, 15, 20];

/** Opens the "new deck" dialog (from a note when given). */
export function newCards(path?: string): void {
  setState({ overlay: { type: "cards-new", path } });
}

export function playCards(path: string): void {
  setState({ overlay: { type: "cards-play", path } });
}

export function cardsAvailable(): boolean {
  return Boolean(window.vimmi.cards);
}

// ---------- new deck ----------

export function CardsNewDialog({ path }: { path?: string }) {
  const settings = useApp((s) => s.settings);
  const [from, setFrom] = useState<"note" | "topic">(path ? "note" : "topic");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => !busy && setState({ overlay: null });

  const create = async () => {
    if (from === "topic" && !topic.trim()) return;
    setBusy(true);
    setError("");
    try {
      let text: string | undefined;
      if (from === "note" && path) {
        await saveDoc(path);
        text = await window.vimmi.vault.read(path);
      }
      const cards = await window.vimmi.cards!.generate({ text, topic: from === "topic" ? topic : undefined, count });
      const title = from === "note" && path ? basename(path) : topic.trim();
      const notes = new Set((getState().snapshot?.notes ?? []).map((n) => n.path));
      const file = deckPath(title, (p) => notes.has(p));
      const deck: Deck = { title: `${title} – kartičky`, source: from === "note" && path ? `[[${basename(path)}]]` : title, cards, rounds: [] };
      const created = await window.vimmi.vault.create(file, serializeDeck(deck));
      await refreshSnapshot();
      openNote(created);
      toast(`Hotovo: ${cards.length} kartiček v ${created}.`, "ok");
      setState({ overlay: { type: "cards-play", path: created } });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        className="dialog cards-new"
        role="dialog"
        aria-label="Nové kartičky"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        onKeyDown={(e) => e.key === "Escape" && close()}
      >
        <h3>Nové kartičky</h3>
        <p className="muted">AI připraví otázky se dvěma odpověďmi. Správnou odpověď si Vimmi uloží do kartičky a sama ji vyhodnotí.</p>
        {!settings?.hasApiKey && <p className="error-text small">Kartičky vytváří AI. Nejdřív nastav poskytovatele a klíč v Nastavení → AI.</p>}
        <fieldset className="cards-from" disabled={busy}>
          {path && (
            <label className={from === "note" ? "on" : ""}>
              <input type="radio" name="from" checked={from === "note"} onChange={() => setFrom("note")} />
              <span>
                Z poznámky <b>{basename(path)}</b>
              </span>
            </label>
          )}
          <label className={from === "topic" ? "on" : ""}>
            <input type="radio" name="from" checked={from === "topic"} onChange={() => setFrom("topic")} />
            <span>Na téma</span>
          </label>
          {from === "topic" && (
            <input autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Např. Pythagorova věta, vyjmenovaná slova po B…" aria-label="Téma" />
          )}
        </fieldset>
        <label className="cards-count">
          Počet kartiček
          <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy}>
            {COUNTS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="error-text small">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Zrušit
          </button>
          <button type="submit" className="btn primary" disabled={busy || !settings?.hasApiKey || (from === "topic" && !topic.trim())}>
            {busy ? <Icon name="spinner" size={14} className="spin" /> : <Icon name="sparkle" size={14} />} {busy ? "AI píše kartičky…" : "Vytvořit kartičky"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------- practice ----------

function shuffled<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function CardsPlay({ path }: { path: string }) {
  const settings = useApp((s) => s.settings);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<Card[]>([]);
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [review, setReview] = useState("");
  const [reviewState, setReviewState] = useState<"idle" | "running" | "done" | "error">("idle");
  const reviewId = useRef("");
  const close = () => setState({ overlay: null });

  const start = (cards: Card[]) => {
    setOrder(shuffled(cards));
    setI(0);
    setPicks([]);
    setReview("");
    setReviewState("idle");
  };

  useEffect(() => {
    void (async () => {
      try {
        await saveDoc(path);
        const d = parseDeck(await window.vimmi.vault.read(path), basename(path));
        if (!d.cards.length) throw new Error("V téhle poznámce nejsou žádné kartičky (otázka jako ## nadpis a dvě odpovědi - ( ) / - (x)).");
        setDeck(d);
        start(d.cards);
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [path]);

  // The AI review streams in as quick events.
  useEffect(
    () =>
      window.vimmi.ai.onQuick((e) => {
        if (e.id !== reviewId.current) return;
        if (e.type === "delta") setReview((r) => r + e.delta);
        else if (e.type === "done") {
          setReview(e.text);
          setReviewState("done");
        } else if (e.type === "error") setReviewState("error");
      }),
    [],
  );

  const card = order[i];
  const pick = picks[i];
  const finished = order.length > 0 && picks.length === order.length && i >= order.length;
  const result = useMemo(() => (finished ? scoreRound(picks) : null), [finished, picks]);

  const choose = (k: 0 | 1) => {
    if (pick || !card) return;
    setPicks((p) => [...p, { card, picked: k }]);
  };

  const next = async () => {
    if (i + 1 < order.length) {
      setI(i + 1);
      return;
    }
    setI(order.length);
    const done = scoreRound(picks);
    // The round is written into the deck note (and syncs with it).
    try {
      const fresh = parseDeck(await window.vimmi.vault.read(path), basename(path));
      fresh.rounds.push({ at: roundStamp(), score: done.score, total: done.total });
      await window.vimmi.vault.write(path, serializeDeck({ ...fresh, rounds: fresh.rounds.slice(-20) }));
    } catch {
      // Saving the score is a nice extra; the round itself is done.
    }
    if (settings?.hasApiKey && window.vimmi.cards) {
      reviewId.current = `cards-${Date.now()}`;
      setReviewState("running");
      void window.vimmi.cards.review(reviewId.current, deck?.title ?? basename(path), picks).catch(() => setReviewState("error"));
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (!finished && !pick && (e.key === "1" || e.key === "a" || e.key === "A")) choose(0);
      else if (!finished && !pick && (e.key === "2" || e.key === "b" || e.key === "B")) choose(1);
      else if (!finished && pick && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        void next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const wrongCards = result ? result.wrong.map((w) => w.card) : [];
  const shownReview = reviewState === "running" || reviewState === "done" ? review : result ? plainReview(result) : "";

  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cards-play" role="dialog" aria-label={`Kartičky: ${deck?.title ?? basename(path)}`}>
        <header className="cards-play__head">
          <strong>{deck?.title ?? basename(path)}</strong>
          {!finished && order.length > 0 && (
            <span className="muted small">
              {Math.min(i + 1, order.length)} / {order.length}
            </span>
          )}
          <span className="grow" />
          <button className="icon-btn" onClick={close} aria-label="Zavřít">
            <Icon name="close" />
          </button>
        </header>
        {!finished && order.length > 0 && (
          <div className="cards-progress" aria-hidden="true">
            <i style={{ width: `${(picks.length / order.length) * 100}%` }} />
          </div>
        )}

        {error && <p className="error-text cards-pad">{error}</p>}
        {!deck && !error && (
          <p className="muted cards-pad">
            <Icon name="spinner" size={14} className="spin" /> Načítám…
          </p>
        )}

        {card && !finished && (
          <div className="cards-card">
            <p className="cards-q">{card.question}</p>
            <div className="cards-answers">
              {card.answers.map((a, k) => {
                const state = !pick ? "" : k === card.correct ? " is-right" : k === pick.picked ? " is-wrong" : " is-dim";
                return (
                  <button key={k} className={`cards-answer${state}`} onClick={() => choose(k as 0 | 1)} disabled={Boolean(pick)}>
                    <span className="cards-key">{k === 0 ? "A" : "B"}</span>
                    {a}
                  </button>
                );
              })}
            </div>
            {pick && (
              <div className={`cards-feedback ${pick.picked === card.correct ? "ok" : "bad"}`}>
                <b>{pick.picked === card.correct ? "Správně." : `Správně je: ${card.answers[card.correct]}`}</b>
                {card.explain && <span> {card.explain}</span>}
              </div>
            )}
            <div className="cards-actions">
              {pick ? (
                <button className="btn primary" onClick={() => void next()} autoFocus>
                  {i + 1 < order.length ? "Další" : "Výsledek"} <Icon name="arrow" size={14} />
                </button>
              ) : (
                <span className="muted small">Vyber odpověď (klávesy 1 a 2)</span>
              )}
            </div>
          </div>
        )}

        {finished && result && (
          <div className="cards-end">
            <p className="cards-score">
              <span>{result.score}</span> z {result.total}
            </p>
            <div className="cards-review markdown">
              {reviewState === "running" && !review && (
                <p className="muted">
                  <Icon name="spinner" size={14} className="spin" /> AI hodnotí kolo…
                </p>
              )}
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(shownReview) }} />
              {reviewState === "error" && <p className="muted small">AI hodnocení se nepodařilo, výše je přehled chyb.</p>}
              {!settings?.hasApiKey && <p className="muted small">S nastaveným klíčem k AI dostaneš po kole i slovní hodnocení.</p>}
            </div>
            <div className="cards-actions">
              {wrongCards.length > 0 && (
                <button className="btn primary" onClick={() => start(wrongCards)}>
                  Procvičit chyby ({wrongCards.length})
                </button>
              )}
              <button className="btn" onClick={() => deck && start(deck.cards)}>
                Celé znovu
              </button>
              <button className="btn" onClick={close}>
                Hotovo
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- list of decks ----------

export function CardsView() {
  const notes = useApp((s) => s.snapshot?.notes ?? []);
  const decks = notes.filter((n) => isDeckFrontmatter(n.frontmatter)).sort((a, b) => b.mtime - a.mtime);
  const available = cardsAvailable();
  return (
    <div className="view cards-view">
      <header className="view-head">
        <h1>Kartičky</h1>
        {available && (
          <button className="btn primary" onClick={() => newCards()}>
            <Icon name="sparkle" size={14} /> Nové kartičky
          </button>
        )}
      </header>
      <p className="muted">
        Otázky se dvěma odpověďmi z tvých poznámek. Vytvoříš je i přímo z poznámky: <b>AI → Vytvořit kartičky</b>. Každá sada je poznámka ve složce Kartičky.
      </p>
      {decks.length === 0 ? (
        <div className="cards-empty">
          <p>Zatím tu nejsou žádné kartičky.</p>
          {available && (
            <button className="btn" onClick={() => newCards()}>
              Vytvořit první sadu
            </button>
          )}
        </div>
      ) : (
        <ul className="cards-list">
          {decks.map((d) => (
            <li key={d.path}>
              <button className="cards-deck" onClick={() => openNote(d.path)}>
                <Icon name="cards" size={16} />
                <span>
                  <strong>{d.title}</strong>
                  <span className="muted small">{d.headings.filter((h) => h.level === 2 && h.text !== "Výsledky kol").length} kartiček</span>
                </span>
              </button>
              <button className="btn" onClick={() => playCards(d.path)}>
                Procvičit
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The bar on top of a deck note: how many cards, last score, practise. */
export function DeckBanner({ path, content }: { path: string; content: string | null }) {
  const deck = useMemo(() => (content ? parseDeck(content, basename(path)) : null), [content, path]);
  if (!deck) return null;
  const last = deck.rounds[deck.rounds.length - 1];
  return (
    <div className="deck-banner">
      <Icon name="cards" size={16} />
      <span>
        <b>{deck.cards.length} kartiček</b>
        {last && <span className="muted"> · naposledy {last.score} z {last.total}</span>}
      </span>
      <span className="grow" />
      <button className="btn primary" onClick={() => playCards(path)} disabled={!deck.cards.length}>
        Procvičit
      </button>
    </div>
  );
}

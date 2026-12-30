"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StaticBoard } from "../../components/StaticBoard";
import { DiagramPlayer } from "../../components/library/DiagramPlayer";
import { PositionEditor } from "../../components/library/PositionEditor";
import { useMe } from "../../hooks/useMe";
import { Engine } from "../../lib/engine";
import { getJson } from "../../lib/fetchRetry";
import { dueLabel } from "../../lib/finales";
import { OUTCOME_LABEL, tweakLabel } from "../../lib/forge";
import { formatLine, parseLine } from "../../lib/bookLine";
import { ExposeViewer } from "../../components/library/Expose";
import { PlayOut } from "../../components/library/PlayOut";
import { BookStudy } from "../../components/library/BookStudy";
import { bookCourse, chapterOf, chapterQueue, chapterStats, groupChapters, keyQueue, mastered, ruleState, searchBook, type CourseSection, type RuleState, type Step } from "../../lib/bookCourse";
import { coachBrief, FRESH_PER_DAY, PACES } from "../../lib/coach";
import { CoachSession } from "../../components/library/CoachSession";
import { bookEnd, needsForge, bookNote, diagramsOf, fitLine, lineOf, forgeDiagram, gamesOf, importPlan, newId, parseDiagramPgn, positionProblem, reviewQueue, RULE_MAX, type Book, type Diagram, type Game, type ImportedDiagram } from "../../lib/library";
import { makeOracle } from "../../lib/oracle";
import { asDoc, dayOf, recordBook, streakOf, type RepertoireDoc } from "../../lib/repertoire";
import { afterSave, saveRepertoire } from "../../lib/repertoireSync";

const EMPTY = "8/8/8/8/8/8/8/8 w - - 0 1";
const SUGGESTED = "Manuel des finales (Dvoretsky)";
/** diagrammes forgés au plus par visite (on ménage les tables de finales de Lichess, avec une pause entre deux) */
const FORGE_PER_VISIT = 400;
const GAME_LABEL: Record<Game, string> = { spar: "♟ Contre l'ordi", rule: "📜 Quelle règle ?", line: "🧠 Rejouer de mémoire", verdict: "⚡ Verdict", key: "🔑 Coup unique", pair: "⚖ Paire minimale", prove: "♟ Démontre-le" };
const SHORT: Record<string, string> = { w: "1-0", draw: "½-½", b: "0-1" };

type Draft = { id?: string; fen: string; chapter: string; page: string; label: string; note: string; rule: string; key: boolean; line: string };
type Play = { game: Game | "view" | "learn" | "spar"; diagram: Diagram } | null;

/**
 * Ma bibliothèque : tu recopies les diagrammes de tes livres (la position, pas le texte), la forge en tire les
 * exercices toute seule (verdict, coup unique, paire minimale, démontre-le) et la révision espacée fait le reste.
 */
export default function BibliothequePage() {
  const me = useMe();
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [bookId, setBookId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [play, setPlay] = useState<Play>(null);
  const [forging, setForging] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** le dernier enregistrement a échoué : on le dit, sinon on croit sa progression gardée */
  const [unsaved, setUnsaved] = useState<null | "lourd" | "réseau">(null);
  const [study, setStudy] = useState<Step[] | null>(null);
  const [coaching, setCoaching] = useState(false);
  const [sheet, setSheet] = useState(false);
  /** le chapitre ouvert (un seul à la fois : le livre se lit comme un sommaire) */
  const [openChap, setOpenChapState] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  /** la propriété qu'on vient de chercher : on y descend et elle s'allume un instant */
  const [flashRule, setFlashRule] = useState<number | null>(null);
  const scrollTo = useRef<string | null>(null);
  const [importing, setImporting] = useState<{ text: string; name?: string } | null>(null);
  /** diagrammes que la forge n'a pas pu traiter pendant cette visite (tables injoignables) : on réessaiera à la prochaine */
  const skipped = useRef(new Set<string>());
  const forgedThisVisit = useRef(0);
  const dirty = useRef(false);
  const base = useRef<RepertoireDoc | null>(null);
  const engine = useRef<Engine | null>(null);
  const oracle = useMemo(() => makeOracle(() => {
    if (!engine.current) { try { engine.current = new Engine(undefined, 32); } catch { engine.current = null; } }
    return engine.current;
  }), []);
  useEffect(() => () => engine.current?.terminate(), []);

  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown }>("/api/repertoire", () => setErr("Le serveur se réveille…")).then((r) => {
      if (!r.ok) { setErr("fail"); return; }
      setErr(null);
      const d = asDoc(r.data.data); base.current = d; setDoc((cur) => cur ?? d);
    });
  }, [me]);
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc((d) => (d ? f(d) : d)); }, []);
  useEffect(() => {
    if (!dirty.current || !doc) return;
    const t = setTimeout(() => {
      dirty.current = false;
      const snap = doc;
      void saveRepertoire(snap, base.current).then((r) => { if (!r.ok) { dirty.current = true; setUnsaved(r.status === 413 ? "lourd" : "réseau"); return; } setUnsaved(null); base.current = r.saved; setDoc((cur) => afterSave(cur, snap, r.saved)); });
    }, 800);
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setOpen(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 5000); return () => clearTimeout(t); }, [notice]);

  const books = useMemo(() => Object.values(doc?.books ?? {}).sort((a, b) => b.updated.localeCompare(a.updated)), [doc]);
  const book: Book | null = (bookId && doc?.books?.[bookId]) || books[0] || null;
  const diagrams = useMemo(() => (book ? diagramsOf(doc?.diagrams, book.id) : []), [doc, book]);
  const prog = doc?.dprog;
  const now = Date.now();
  const course = useMemo(() => (book ? bookCourse(book.id, diagrams) : []), [book, diagrams]);
  // le rythme : idées nouvelles par jour (gardé sur l'appareil)
  const [pace, setPaceState] = useState<number>(FRESH_PER_DAY);
  useEffect(() => { try { const v = Number(localStorage.getItem("arena.coachPace")); if ((PACES as readonly number[]).includes(v)) setPaceState(v); } catch { /* rien */ } }, []);
  const setPace = (v: number) => { setPaceState(v); try { localStorage.setItem("arena.coachPace", String(v)); } catch { /* rien */ } };
  const brief = useMemo(() => coachBrief(course, prog, Date.now(), pace), [course, prog, pace]);
  const keySteps = useMemo(() => keyQueue(course, prog, Date.now()), [course, prog]);
  const allRules = course.flatMap((s) => s.rules);
  const chapters = useMemo(() => groupChapters(course), [course]);
  const chapKey = book ? `arena.libChap.${book.id}` : null;
  const setOpenChap = (name: string | null, scroll?: string) => {
    setOpenChapState(name);
    if (scroll) scrollTo.current = scroll;
    try { if (chapKey) localStorage.setItem(chapKey, name ?? ""); } catch { /* rien */ }
  };
  // à l'arrivée : le dernier chapitre ouvert, sinon celui où l'on en est (du travail à revoir, puis une idée nouvelle)
  useEffect(() => {
    if (!chapters.length || openChap !== null) return;
    let saved: string | null = null;
    try { saved = chapKey ? localStorage.getItem(chapKey) : null; } catch { /* rien */ }
    if (saved !== null && (saved === "" || chapters.some((c) => c.name === saved))) { setOpenChapState(saved); return; }
    const t = Date.now();
    const st = chapters.map((c) => chapterStats(c.sections, doc?.dprog, t));
    const i = [st.findIndex((x) => x.due > 0), st.findIndex((x) => x.seen < x.rules), st.findIndex((x) => x.fresh > 0)].find((k) => k >= 0) ?? 0;
    setOpenChapState(chapters[i]?.name ?? null);
  }, [chapters, openChap, chapKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = scrollTo.current;
    if (!id) return;
    scrollTo.current = null;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [openChap, flashRule]);
  useEffect(() => { if (flashRule === null) return; const x = setTimeout(() => setFlashRule(null), 2200); return () => clearTimeout(x); }, [flashRule]);
  const hits = useMemo(() => (query.trim().length >= 2 ? searchBook(course, query) : []), [course, query]);
  const goHit = (h: ReturnType<typeof searchBook>[number]) => {
    setQuery("");
    if (h.kind === "diagram") { setOpenChap(chapterOf(h.chapter).chapter); setOpen(h.diagram.id); setConfirmDel(false); }
    else { setSheet(false); setOpenChap(chapterOf(h.rule.chapter).chapter, `prop-${h.rule.n}`); setFlashRule(h.rule.n); }
  };
  const studyChapter = (secs: readonly CourseSection[]) => { const q = chapterQueue(secs, doc?.dprog, Date.now()); if (q.length) setStudy(q); };
  const seenRules = allRules.filter((r) => prog?.[r.key]).length;
  const acquired = allRules.filter((r) => ruleState(r, prog, now) === "acquise").length;
  const essentials = diagrams.filter((d) => d.key);
  const essDone = essentials.filter((d) => mastered(d, prog)).length;

  // la forge travaille en fond, un diagramme à la fois
  const forgeOne = useCallback(async (d: Diagram) => {
    setForging(d.id);
    let forged: Awaited<ReturnType<typeof forgeDiagram>>;
    try { forged = await forgeDiagram(d.fen, oracle, new Date(), bookEnd(d)); } catch { forged = null; }
    forgedThisVisit.current += 1;
    // un temps de pause entre deux diagrammes : on ménage les tables de finales de Lichess (7 pièces au plus) ;
    // au-delà, seul le moteur du navigateur travaille
    const small = d.fen.split(" ")[0]!.replace(/[^a-zA-Z]/g, "").length <= 7;
    await new Promise((r) => setTimeout(r, small ? 1200 : 150));
    setForging(null);
    if (!forged) { skipped.current.add(d.id); return; }
    const result = forged;
    update((x) => {
      const cur = x.diagrams?.[d.id];
      if (!cur || cur.fen !== d.fen) return x;
      return { ...x, diagrams: { ...x.diagrams, [d.id]: { ...cur, forged: result, updated: new Date().toISOString() } } };
    });
  }, [oracle, update]);
  useEffect(() => {
    if (forging || !doc) return;
    const waiting = (d: Diagram | undefined): d is Diagram => !!d && needsForge(d) && !skipped.current.has(d.id);
    // d'abord la position que tu regardes, puis celles de ta séance : elles ne comptent pas dans la limite de la visite
    const urgent = [open ? doc.diagrams?.[open] : undefined, ...(study ?? []).map((s) => (s.kind === "intro" ? undefined : doc.diagrams?.[s.diagram.id]))].find(waiting);
    if (urgent) { void forgeOne(urgent); return; }
    if (forgedThisVisit.current >= FORGE_PER_VISIT) return;
    // ensuite le livre ouvert, dans l'ordre du livre
    const all = Object.values(doc.diagrams ?? {}).filter(waiting).sort((a, b) => a.created.localeCompare(b.created));
    const next = all.find((d) => d.book === bookId) ?? all[0];
    if (next) void forgeOne(next);
  }, [doc, forging, forgeOne, bookId, open, study]);

  const addBook = (title: string) => {
    const t = title.trim();
    if (!t) return;
    const id = newId("bk"), at = new Date().toISOString();
    update((d) => ({ ...d, books: { ...(d.books ?? {}), [id]: { id, title: t, created: at, updated: at } } }));
    setBookId(id); setNewTitle("");
  };
  const draftLine = useMemo(() => (draft?.line.trim() ? parseLine(draft.fen, draft.line) : null), [draft?.fen, draft?.line]);
  const saveDraft = (andNext: boolean) => {
    if (!draft || !book || positionProblem(draft.fen) || (draftLine && "error" in draftLine)) return;
    const at = new Date().toISOString();
    const id = draft.id ?? newId("dg");
    const prev = doc?.diagrams?.[id];
    const d: Diagram = {
      id, book: book.id, fen: draft.fen, created: prev?.created ?? at, updated: at,
      ...(draft.chapter.trim() ? { chapter: draft.chapter.trim() } : {}), ...(draft.page.trim() ? { page: draft.page.trim() } : {}),
      ...(draft.label.trim() ? { label: draft.label.trim() } : {}), ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
      ...(draft.rule.trim() ? { rule: draft.rule.trim().slice(0, RULE_MAX) } : {}),
      ...(draft.key ? { key: true } : {}),
      ...(draftLine && !("error" in draftLine) && draftLine.moves ? { line: fitLine(draftLine.tree) } : {}),
      // la position a changé : la forge recommence ; sinon on garde son travail
      ...(prev && prev.fen === draft.fen && prev.forged ? { forged: prev.forged } : {}),
    };
    update((x) => ({ ...x, diagrams: { ...(x.diagrams ?? {}), [id]: d }, books: { ...(x.books ?? {}), [book.id]: { ...book, updated: at } } }));
    if (andNext) {
      const n = Number(draft.label);
      setDraft({ fen: draft.fen, chapter: draft.chapter, page: draft.page, label: Number.isFinite(n) && draft.label.trim() ? String(n + 1) : "", note: "", rule: draft.rule, key: false, line: "" });
      setNotice("Diagramme enregistré : la forge s'en occupe. Modifie la position pour le suivant.");
    } else { setDraft(null); setNotice("Diagramme enregistré : la forge s'en occupe."); }
  };
  const plan = useMemo(() => (importing ? importPlan(parseDiagramPgn(importing.text), diagrams) : null), [importing, diagrams]);
  const doImport = (items: readonly ImportedDiagram[], dups: readonly ImportedDiagram[] = []) => {
    if (!book || (!items.length && !dups.length)) return;
    const base0 = Date.now();
    update((x) => {
      const next = { ...(x.diagrams ?? {}) };
      // déjà dans le livre (même position, même page) : le fichier fait foi pour le chapitre, le numéro, la règle et
      // les coups ; ta note, la forge et ta progression restent
      const at0 = new Date().toISOString();
      for (const it of dups) {
        const k = `${it.fen.split(" ").slice(0, 2).join(" ")}|${it.page ?? ""}`;
        const cur = Object.values(next).find((d) => d.book === book.id && `${d.fen.split(" ").slice(0, 2).join(" ")}|${d.page ?? ""}` === k);
        if (!cur) continue;
        const { chapter: _c, label: _l, key: _k, rule: _r, line: _li, ...keep } = cur;
        next[cur.id] = { ...keep, updated: at0, ...(it.chapter ? { chapter: it.chapter } : {}), ...(it.label ? { label: it.label } : {}), ...(it.key ? { key: true } : {}), ...(it.rule ? { rule: it.rule } : {}), ...(it.line ? { line: it.line } : {}) };
      }
      items.forEach((it, i) => {
        // l'ordre du fichier est l'ordre du livre : les dates de création le gardent
        const at = new Date(base0 + i).toISOString();
        const id = newId("dg");
        next[id] = { id, book: book.id, fen: it.fen, created: at, updated: at, ...(it.chapter ? { chapter: it.chapter } : {}), ...(it.page ? { page: it.page } : {}), ...(it.label ? { label: it.label } : {}), ...(it.key ? { key: true } : {}), ...(it.rule ? { rule: it.rule } : {}), ...(it.line ? { line: it.line } : {}) };
      });
      return { ...x, diagrams: next, books: { ...(x.books ?? {}), [book.id]: { ...book, updated: new Date().toISOString() } } };
    });
    setImporting(null);
    setNotice([items.length ? `${items.length} diagramme${items.length > 1 ? "s" : ""} importé${items.length > 1 ? "s" : ""}` : "", dups.length ? `${dups.length} mis à jour` : ""].filter(Boolean).join(", ") + (items.length ? " : la forge les prépare au fil de l'eau." : "."));
  };
  const remove = (id: string) => {
    update((x) => {
      const diagramsLeft = { ...(x.diagrams ?? {}) }; delete diagramsLeft[id];
      const progLeft = { ...(x.dprog ?? {}) }; delete progLeft[id];
      return { ...x, diagrams: diagramsLeft, dprog: progLeft };
    });
    setOpen(null); setConfirmDel(false);
  };
  const record = (id: string, ok: boolean) => update((x) => recordBook(x, id, ok));

  if (coaching && book) {
    return (
      <main className="arena-app">
        <CoachSession sections={course} bookTitle={book.title} diagramsOf={() => diagrams} prog={doc?.dprog} onRecord={record} onExit={() => setCoaching(false)} pace={pace} />
      </main>
    );
  }
  if (study && book) {
    return (
      <main className="arena-app">
        <BookStudy steps={study} bookTitle={(id) => doc?.books?.[id]?.title ?? book.title} diagramsOf={(id) => diagramsOf(doc?.diagrams, id)} prog={doc?.dprog}
          onRecord={record} onExit={(n) => { setStudy(null); if (n) setNotice(n >= study.length ? `Séance terminée : ${n} étape${n > 1 ? "s" : ""}. Ce que tu as raté revient en priorité.` : `Séance interrompue après ${n} étape${n > 1 ? "s" : ""} : ta progression est enregistrée.`); }} />
      </main>
    );
  }

  if (play && book) {
    const { game, diagram } = play;
    if (game === "spar") {
      return (
        <main className="arena-app">
          <PlayOut key={diagram.id} fen={diagram.fen} title={[book.title, diagram.chapter, diagram.page ? `p. ${diagram.page}` : "", diagram.label ?? ""].filter(Boolean).join(" · ")} onDone={() => setPlay(null)} />
        </main>
      );
    }
    const tree = game === "view" ? lineOf(diagram) : null;
    if (game === "view") {
      return tree ? (
        <main className="arena-app">
          <ExposeViewer fen={diagram.fen} tree={tree} title={[book.title, diagram.page ? `p. ${diagram.page}` : "", diagram.label ?? ""].filter(Boolean).join(" · ")} diagram={diagram}
            onDone={() => setPlay(null)} onTrain={() => setPlay({ game: "line", diagram })} onLearn={() => setPlay({ game: "learn", diagram })} />
        </main>
      ) : null;
    }
    // « Suivante ▶ » : le diagramme suivant du livre qui se joue de la même façon (on avance dans le livre sans revenir au sommaire)
    const at = diagrams.findIndex((x) => x.id === diagram.id);
    const nextD = at < 0 ? undefined : diagrams.slice(at + 1).find((x) => (game === "learn" || game === "line" ? !!lineOf(x) : gamesOf(x).includes(game)));
    return (
      <main className="arena-app">
        <DiagramPlayer diagram={diagram} bookTitle={book.title} game={game} others={diagrams} onResult={(ok) => record(diagram.id, ok)} onDone={() => setPlay(null)}
          onNext={nextD ? () => { setPlay({ game, diagram: nextD }); if (nextD.chapter && nextD.chapter !== diagram.chapter) setOpenChap(chapterOf(nextD.chapter).chapter); } : undefined} />
      </main>
    );
  }
  if (!me) return null;

  const openD = open ? doc?.diagrams?.[open] ?? null : null;
  const chapterNames = [...new Set(diagrams.map((d) => d.chapter).filter(Boolean))] as string[];
  const tile = (d: Diagram, compact: boolean) => {
    const f = d.forged && d.forged !== "unsure" ? d.forged : null;
    const p = prog?.[d.id];
    const state = !gamesOf(d).length ? null : !p ? "nouveau" : Date.parse(p.due) <= now ? "à revoir" : mastered(d, prog) ? "maîtrisé" : dueLabel(p, now);
    const name = compact ? d.label?.split(" · ")[0] ?? (d.page ? `p. ${d.page}` : "Diagramme") : [d.page && `p. ${d.page}`, d.label].filter(Boolean).join(" · ") || "Diagramme";
    return (
      <button type="button" onClick={() => { setOpen(d.id); setConfirmDel(false); }} title={[d.label, d.page && `page ${d.page}`].filter(Boolean).join(", ")}
        className={`flex w-full min-w-0 flex-col gap-1 rounded-xl p-1.5 text-left transition ${d.key ? "bg-gold/10 ring-1 ring-gold/40 hover:bg-gold/15" : "bg-surface-2/60 hover:bg-surface-2"}`}>
        <StaticBoard fen={d.fen} label={[d.page && `page ${d.page}`, d.label].filter(Boolean).join(", ") || "Diagramme"} />
        <span className="flex items-center justify-between gap-1 px-0.5 text-[12px]">
          <b className="min-w-0 truncate">{d.key ? "★ " : ""}{name}</b>
          <span className="shrink-0 text-muted" title="Ce que la forge a trouvé">
            {d.line ? "📖" : ""}{forging === d.id ? "⚒…" : d.forged === "unsure" ? (d.line ? "" : "?") : !d.forged ? "⏳" : compact ? "" : <>{f!.unique ? "🔑" : ""}{f!.pair ? "⚖" : ""}</>}
          </span>
        </span>
        {state && <span className={`px-0.5 text-[11px] ${state === "à revoir" ? "font-semibold text-neon" : state === "maîtrisé" ? "text-win" : "text-muted"}`}>{state}</span>}
      </button>
    );
  };

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Mes livres" active="/bibliotheque" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-4 sm:p-5" aria-label="Mes livres">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-gold/10 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Mes livres</h1>
          <p className="mt-1 max-w-[64ch] text-sm text-muted">Tu lis ton livre, tu recopies un diagramme en dix secondes : la forge en tire les exercices toute seule, vérifiés par les tables de finales. Le texte reste dans ton livre ; ici, tout est privé.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {books.map((b) => (
              <button key={b.id} type="button" onClick={() => { setBookId(b.id); setDraft(null); }} aria-pressed={book?.id === b.id}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${book?.id === b.id ? "bg-gold/15 text-gold ring-1 ring-gold/50" : "border border-line hover:border-gold/50"}`}>📖 {b.title}</button>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); addBook(newTitle); }} className="flex items-center gap-1.5">
              <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Titre d'un livre" aria-label="Titre d'un nouveau livre" disabled={!doc}
                className="w-44 rounded-lg border border-line bg-surface-2/60 px-3 py-1.5 text-sm outline-none focus:border-gold/60" />
              <button type="submit" disabled={!newTitle.trim()} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-gold/50 disabled:opacity-40">＋ Livre</button>
            </form>
            {doc && !books.some((b) => b.title === SUGGESTED) && (
              <button type="button" onClick={() => addBook(SUGGESTED)} className="rounded-lg border border-dashed border-gold/50 px-3 py-1.5 text-sm text-gold hover:bg-gold/10">＋ {SUGGESTED}</button>
            )}
          </div>
          {notice && <p role="status" className="mt-3 rounded-lg bg-win/10 px-3 py-2 text-sm text-win">{notice}</p>}
          {unsaved && <p role="alert" className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{unsaved === "lourd" ? "Ta bibliothèque dépasse la place disponible : tes derniers changements ne sont pas enregistrés. Supprime un livre que tu n'utilises plus." : "Tes derniers changements ne sont pas encore enregistrés (serveur injoignable) : nouvel essai au prochain coup joué."}</p>}
          {err === "fail" ? <p className="mt-2 text-sm text-danger">Impossible de charger ta bibliothèque pour l&apos;instant.</p> : err ? <p className="mt-2 text-sm text-muted">{err}</p> : null}
        </section>

        {doc && !book && (
          <section className="panel grid gap-3 p-5 sm:grid-cols-3" aria-label="Comment ça marche">
            {[
              ["📖", "Ajoute ton livre", "Le Dvoretsky, un recueil d'études, tes cours : un livre par rayon."],
              ["⌨", "Recopie un diagramme", "Pièces à cliquer ou à taper (« Rb8 Td1 b7 »), la page, ton idée en une phrase."],
              ["⚒", "La forge s'occupe du reste", "Verdict, coup unique, paire minimale, démontre-le : vérifiés par les tables, révisés au bon moment."],
            ].map(([i, t, x]) => (
              <div key={t} className="flex flex-col gap-1 rounded-xl bg-surface-2/50 p-4">
                <span className="text-2xl" aria-hidden>{i}</span>
                <b className="font-display">{t}</b>
                <span className="text-sm text-muted">{x}</span>
              </div>
            ))}
          </section>
        )}

        {book && (
          <section className="panel flex flex-col gap-4 p-3 sm:p-4" aria-label={book.title}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-semibold">📖 {book.title}</h2>
                <p className="text-xs text-muted">{allRules.length ? `${allRules.length} propriété${allRules.length > 1 ? "s" : ""} · ` : ""}{diagrams.length} diagramme{diagrams.length > 1 ? "s" : ""}{forging ? ` · ⚒ exercices préparés : ${diagrams.length - diagrams.filter(needsForge).length} / ${diagrams.length}` : ""}</p>
                {(() => {
                  const st = streakOf(doc);
                  const td = doc?.log?.[dayOf(new Date())];
                  if (!st.days && !td?.b) return null;
                  return <p className="mt-0.5 text-xs">{st.days > 0 && <b className="text-gold">🔥 {st.days} jour{st.days > 1 ? "s" : ""} d&apos;affilée</b>}{td?.b ? <span className="text-muted">{st.days ? " · " : ""}aujourd&apos;hui : {td.b} position{td.b > 1 ? "s" : ""}, {td.bok ?? 0} juste{(td.bok ?? 0) > 1 ? "s" : ""}</span> : st.days ? <span className="text-muted"> · à garder aujourd&apos;hui</span> : null}</p>;
                })()}
              </div>
              <div className="flex flex-wrap gap-2">
                {diagrams.length > 0 && <button type="button" onClick={() => setCoaching(true)} className="neon-btn rounded-xl px-5 py-2 text-sm font-semibold">{brief.work ? "▶ Séance avec le coach" : "✓ À jour · renforcer"}</button>}
                {essentials.length > 0 && <button type="button" onClick={() => setStudy(keySteps)} disabled={!keySteps.length} title="Rejouer de mémoire les diagrammes essentiels du livre : ce qui est à revoir d'abord, puis les nouveaux"
                  className="rounded-xl border border-gold/60 px-4 py-2 text-sm font-semibold text-gold hover:bg-gold/10 disabled:opacity-40">★ Positions clés</button>}
                <button type="button" onClick={() => { setImporting(null); setDraft({ fen: EMPTY, chapter: chapterNames.at(-1) ?? "", page: "", label: "", note: "", rule: "", key: false, line: "" }); }}
                  className="rounded-xl border border-line px-3 py-2 text-sm hover:border-gold/50">＋ Diagramme</button>
                <button type="button" onClick={() => { setDraft(null); setImporting({ text: "" }); }} title="Ajouter d'un coup les diagrammes d'un fichier PGN"
                  className="rounded-xl border border-line px-3 py-2 text-sm hover:border-gold/50">⇪ Importer</button>
              </div>
            </div>
            {brief.text && (
              <div className="flex flex-col gap-2 rounded-xl border border-gold/35 bg-gold/10 px-3 py-2 text-sm leading-snug" aria-label="Le coach">
                <p className="flex items-start gap-2"><span aria-hidden className="text-gold">♔</span><span className="min-w-0 flex-1"><b>Le coach :</b> {brief.text}</span></p>
                {allRules.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs" role="radiogroup" aria-label="Idées nouvelles par jour">
                    <span className="text-muted">Rythme :</span>
                    {PACES.map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={pace === v} onClick={() => setPace(v)}
                        className={`rounded-lg px-2 py-0.5 font-semibold ${pace === v ? "bg-gold/25 text-gold ring-1 ring-gold/50" : "text-muted hover:text-text"}`}>{v}{v === FRESH_PER_DAY ? " (conseillé)" : ""}</button>
                    ))}
                    <span className="text-muted">idées nouvelles par jour{(() => { const left = allRules.length - seenRules; return left > 0 ? ` · le livre entier en ${Math.ceil(left / pace)} jour${Math.ceil(left / pace) > 1 ? "s" : ""}` : ""; })()}</span>
                  </div>
                )}
              </div>
            )}
            {(allRules.length > 0 || essentials.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2" aria-label="Ta progression">
                {allRules.length > 0 && <Meter label="Propriétés acquises" value={acquired} total={allRules.length} hint={seenRules < allRules.length ? `${seenRules} vue${seenRules > 1 ? "s" : ""} sur ${allRules.length}` : "toutes vues"} />}
                {essentials.length > 0 && <Meter label="Diagrammes essentiels maîtrisés" value={essDone} total={essentials.length} hint="réussis deux fois de suite" />}
              </div>
            )}
            {allRules.length > 0 && seenRules === 0 && (
              <p className="rounded-xl bg-surface-2/50 px-3 py-2.5 text-sm text-muted"><b className="text-text">Comment ça marche :</b> appuie sur « ▶ Séance avec le coach » et laisse-toi guider. Le coach choisit chaque position : ce qui est à revoir d&apos;abord, une idée nouvelle quand c&apos;est le moment, et ce que tu rates revient plus vite. Arrête-toi quand tu veux, rien n&apos;est perdu.</p>
            )}

            {importing && (
              <div className="flex flex-col gap-3 rounded-xl border border-gold/40 bg-surface-2/40 p-3 text-sm" aria-label="Importer des diagrammes">
                <p className="font-display text-base font-semibold">Importer des diagrammes dans « {book.title} »</p>
                <p className="text-xs text-muted">Un fichier PGN de positions : une partie par diagramme, la position dans [FEN], et si tu veux [Chapitre], [Page], [Diagramme], [Essentiel &quot;1&quot;] et [Regle &quot;…&quot;] (la règle en français). Les coups du livre, suite et variantes, sont gardés pour rejouer l&apos;exposé, avec leurs signes (! ? !! ?? !? ?!) et leurs commentaires entre accolades.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="cursor-pointer rounded-lg border border-line px-3 py-1.5 hover:border-gold/50">
                    📄 Choisir un fichier
                    <input type="file" accept=".pgn,.txt,text/plain,application/x-chess-pgn" className="sr-only"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((text) => setImporting({ text, name: f.name })); }} />
                  </label>
                  {importing.name && <span className="text-xs text-muted">{importing.name}</span>}
                </div>
                <textarea value={importing.text} onChange={(e) => setImporting({ text: e.target.value })} rows={5} spellCheck={false} placeholder={'…ou colle le PGN ici\n[Chapitre "1. Finales de pions"]\n[Page "12"]\n[FEN "7k/8/8/8/p3K3/8/8/8 w - - 0 1"]'}
                  className="resize-y rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 font-mono text-xs outline-none focus:border-gold/60" />
                {plan && importing.text.trim() && (
                  <p className="text-xs">
                    <b className="text-win">{plan.add.length}</b> à ajouter{plan.add.some((x) => x.rule) ? <>, <b>{new Set(plan.add.map((x) => x.rule).filter(Boolean)).size}</b> règle{new Set(plan.add.map((x) => x.rule).filter(Boolean)).size > 1 ? "s" : ""}</> : null}{plan.add.some((x) => x.line) ? <>, dont <b>{plan.add.filter((x) => x.line).length}</b> avec les coups du livre</> : null}
                    {plan.add.some((x) => x.lineProblem) ? <> · <span className="text-gold">coups illisibles pour {plan.add.filter((x) => x.lineProblem).length} (la position est gardée) : {plan.add.filter((x) => x.lineProblem).slice(0, 2).map((x) => `${x.page ? `p. ${x.page}` : x.label ?? "?"} : ${x.lineProblem}`).join(" ; ")}</span></> : null}
                    {plan.dup.length ? <> · {plan.dup.length} déjà dans le livre : mis à jour avec le fichier (ta progression est gardée)</> : null}
                    {plan.bad.length ? <> · <span className="text-gold">{plan.bad.length} impossible{plan.bad.length > 1 ? "s" : ""} ({plan.bad.slice(0, 3).map((b) => `${b.page ? `p. ${b.page}` : b.label ?? "?"} : ${b.problem}`).join(" ; ")})</span></> : null}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => plan && doImport(plan.add, plan.dup)} disabled={!plan?.add.length && !plan?.dup.length} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40">{!plan?.add.length && plan?.dup.length ? `Mettre à jour ${plan.dup.length} diagramme${plan.dup.length > 1 ? "s" : ""}` : `Importer ${plan?.add.length ? plan.add.length : ""} diagramme${(plan?.add.length ?? 0) > 1 ? "s" : ""}`}</button>
                  <button type="button" onClick={() => setImporting(null)} className="rounded-lg px-3 py-2 text-sm text-muted hover:text-text">Annuler</button>
                </div>
              </div>
            )}

            {draft && (
              <div className="grid gap-4 rounded-xl border border-gold/40 bg-surface-2/40 p-3 md:grid-cols-[minmax(0,400px)_1fr]" aria-label="Recopier un diagramme">
                <PositionEditor fen={draft.fen} onChange={(fen) => setDraft((x) => (x ? { ...x, fen } : x))} />
                <form className="flex min-w-0 flex-col gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); saveDraft(false); }}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveDraft(true); } }}>
                  <p className="font-display text-base font-semibold">{draft.id ? "Modifier le diagramme" : "Recopier un diagramme"}</p>
                  <div className="grid grid-cols-[1fr_5rem_6rem] gap-2">
                    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">Chapitre
                      <input list="lib-chapters" value={draft.chapter} onChange={(e) => setDraft({ ...draft, chapter: e.target.value })} placeholder="Finales de pions"
                        className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-sm text-text outline-none focus:border-gold/60" />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted">Page
                      <input inputMode="numeric" value={draft.page} onChange={(e) => setDraft({ ...draft, page: e.target.value })} placeholder="12"
                        className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-sm text-text outline-none focus:border-gold/60" />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted">Diagramme
                      <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="1-12"
                        className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-sm text-text outline-none focus:border-gold/60" />
                    </label>
                    <datalist id="lib-chapters">{chapterNames.map((c) => <option key={c} value={c} />)}</datalist>
                  </div>
                  <label className="flex flex-col gap-1 text-xs text-muted">📜 La règle du livre (en gras), en français (facultatif)
                    <textarea value={draft.rule} onChange={(e) => setDraft({ ...draft, rule: e.target.value })} rows={2} placeholder="Le roi défenseur se place devant le pion ; s'il ne peut pas, il le bloque de côté…"
                      className="resize-y rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-sm text-text outline-none focus:border-gold/60" />
                    <span>Elle reste d&apos;un diagramme au suivant : plusieurs diagrammes illustrent souvent la même règle.</span>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">Les coups du livre (facultatif)
                    <textarea value={draft.line} onChange={(e) => setDraft({ ...draft, line: e.target.value })} rows={3} spellCheck={false} placeholder="1.Td4 Ta1 2.Rc7 Tc1+ 3.Rb6 (variantes entre parenthèses)"
                      className={`resize-y rounded-lg border bg-surface-2/60 px-2.5 py-2 font-mono text-sm text-text outline-none focus:border-gold/60 ${draftLine && "error" in draftLine ? "border-danger/60" : "border-line"}`} />
                    {draftLine && ("error" in draftLine
                      ? <span className="text-danger">{draftLine.error}</span>
                      : <span className="text-win">✓ {draftLine.moves} coup{draftLine.moves > 1 ? "s" : ""} lu{draftLine.moves > 1 ? "s" : ""} : tu pourras rejouer l&apos;exposé et le revoir de mémoire.</span>)}
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">Ton idée à retenir (facultatif)
                    <textarea value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} rows={3} placeholder="Dans tes mots : le roi va devant le pion, la tour coupe…"
                      className="resize-y rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-sm text-text outline-none focus:border-gold/60" />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.checked })} className="size-4 accent-[var(--color-gold)]" />
                    ★ Position essentielle <span className="text-xs text-muted">(révisée en priorité)</span>
                  </label>
                  <p className="text-xs text-muted">Recopie la position, pas le texte du livre : la note, c&apos;est ta propre formulation.</p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <button type="submit" disabled={!!positionProblem(draft.fen) || !!(draftLine && "error" in draftLine)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40">Enregistrer ⚒</button>
                    {!draft.id && <button type="button" onClick={() => saveDraft(true)} disabled={!!positionProblem(draft.fen) || !!(draftLine && "error" in draftLine)} title="Enregistrer et recopier le suivant (Ctrl+Entrée)"
                      className="rounded-lg border border-gold/50 px-4 py-2 text-sm font-semibold text-gold hover:bg-gold/10 disabled:opacity-40">Enregistrer + suivant</button>}
                    <button type="button" onClick={() => setDraft(null)} className="rounded-lg px-3 py-2 text-sm text-muted hover:text-text">Annuler</button>
                  </div>
                </form>
              </div>
            )}

            {!diagrams.length && !draft && (
              <p className="rounded-xl bg-surface-2/40 p-4 text-sm text-muted">Aucun diagramme pour l&apos;instant. Ouvre ton livre au premier diagramme qui compte, et clique sur « ＋ Diagramme ».</p>
            )}
            {diagrams.length > 8 && (
              <div className="relative">
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Aller à un diagramme, une page ou une propriété"
                  onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { e.preventDefault(); goHit(hits[0]); } else if (e.key === "Escape") setQuery(""); }}
                  placeholder="Aller à… 15-37, p. 340, zugzwang, roi au bord"
                  className="w-full rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5 text-sm outline-none focus:border-gold/60" />
                {query.trim().length >= 2 && (
                  <ul className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-80 flex-col overflow-y-auto rounded-xl border border-line bg-ink p-1 shadow-2xl" aria-label="Résultats">
                    {hits.length ? hits.map((h, i) => (
                      <li key={i}>
                        <button type="button" onClick={() => goHit(h)} className="flex w-full items-baseline gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2">
                          {h.kind === "diagram"
                            ? <><b className="shrink-0">{d0(h.diagram)}</b><span className="min-w-0 truncate text-muted">{[h.diagram.page && `p. ${h.diagram.page}`, h.chapter, h.diagram.label?.split(" · ").slice(1).join(" · ")].filter(Boolean).join(" · ")}</span></>
                            : <><b className="shrink-0 text-gold">Propriété {h.rule.n}</b><span className="min-w-0 truncate"><b>{h.rule.title}</b> <span className="text-muted">· {h.rule.chapter}</span></span></>}
                        </button>
                      </li>
                    )) : <li className="px-3 py-2 text-sm text-muted">Rien trouvé. Essaie un numéro (15-37), une page (p. 340) ou un mot d&apos;une propriété.</li>}
                  </ul>
                )}
              </div>
            )}
            {allRules.length > 0 && (
              <div className="flex items-center gap-1 self-start rounded-xl bg-surface-2/60 p-1 text-sm" role="tablist" aria-label="Affichage du livre">
                <button type="button" role="tab" aria-selected={!sheet} onClick={() => setSheet(false)} className={`rounded-lg px-3 py-1 ${!sheet ? "bg-surface font-semibold" : "text-muted hover:text-text"}`}>Cours</button>
                <button type="button" role="tab" aria-selected={sheet} onClick={() => setSheet(true)} className={`rounded-lg px-3 py-1 ${sheet ? "bg-surface font-semibold" : "text-muted hover:text-text"}`}>📜 Fiche des propriétés</button>
              </div>
            )}
            {sheet && (
              <ol className="flex flex-col gap-4" aria-label="Fiche des propriétés">
                {course.filter((sec) => sec.rules.length).map((sec) => (
                  <li key={sec.name}>
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-[.12em] text-muted">{sec.name}</p>
                    <ol className="flex flex-col gap-2">
                      {sec.rules.map((r) => (
                        <li key={r.key}>
                          <button type="button" onClick={() => { setOpen(r.main.id); setConfirmDel(false); }} className="flex w-full items-start gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-surface-2/60">
                            <span className="tabular w-6 shrink-0 pt-0.5 text-right font-semibold text-gold">{r.n}</span>
                            <span className="min-w-0 flex-1 text-sm leading-relaxed"><b>{r.title ?? `Propriété ${r.n}`}</b> · {r.body}</span>
                            <StateChip state={ruleState(r, prog, now)} />
                          </button>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ol>
            )}
            {!sheet && chapters.map((ch, ci) => {
              const st = chapterStats(ch.sections, prog, now);
              const isOpen = openChap === ch.name;
              const seenPct = st.rules ? (100 * st.seen) / st.rules : st.diagrams ? (100 * st.practiced) / st.diagrams : 0;
              const okPct = st.rules ? (100 * st.acquired) / st.rules : 0;
              const subs = ch.sections.map((x) => chapterOf(x.name).section).filter((x) => x !== ch.name);
              return (
                <section key={ch.name} id={`chap-${ci}`} className="flex scroll-mt-3 flex-col gap-2.5" aria-label={ch.name}>
                  <button type="button" onClick={() => setOpenChap(isOpen ? "" : ch.name, isOpen ? undefined : `chap-${ci}`)} aria-expanded={isOpen}
                    className={`flex w-full flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition ${isOpen ? "border-gold/50 bg-gold/5" : "border-line bg-surface-2/35 hover:border-gold/40"}`}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-display text-base font-semibold sm:text-lg">{ch.name}</span>
                        {subs.length > 0 && <span className="mt-0.5 block truncate text-xs text-muted">{subs.slice(0, 6).join(" · ")}{subs.length > 6 ? ` · +${subs.length - 6}` : ""}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs">
                        {st.due > 0 && <span className="rounded-full bg-neon/15 px-2 py-0.5 font-semibold text-neon">{st.due} à revoir</span>}
                        <span className="tabular text-muted">{st.rules ? `${st.acquired}/${st.rules}` : `${st.practiced}/${st.diagrams}`}</span>
                        <span aria-hidden className={`text-lg leading-none text-muted transition ${isOpen ? "rotate-90" : ""}`}>›</span>
                      </span>
                    </span>
                    <span className="relative h-1 overflow-hidden rounded-full bg-line" aria-hidden>
                      <span className="absolute inset-y-0 left-0 rounded-full bg-gold/40" style={{ width: `${seenPct}%` }} />
                      <span className="absolute inset-y-0 left-0 rounded-full bg-win" style={{ width: `${okPct}%` }} />
                    </span>
                  </button>
                  {isOpen && (
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <button type="button" onClick={() => studyChapter(ch.sections)} className="neon-btn rounded-xl px-4 py-2 text-sm font-semibold">
                        {st.due ? `▶ Étudier ce chapitre (${st.due} à revoir)` : st.seen < st.rules || st.fresh ? "▶ Étudier ce chapitre" : "↻ Réviser ce chapitre"}</button>
                      <span className="text-xs text-muted">{st.rules ? `${st.seen}/${st.rules} propriété${st.rules > 1 ? "s" : ""} vue${st.seen > 1 ? "s" : ""}, ${st.acquired} acquise${st.acquired > 1 ? "s" : ""} · ` : ""}{st.practiced}/{st.diagrams} diagramme{st.diagrams > 1 ? "s" : ""} travaillé{st.practiced > 1 ? "s" : ""}</span>
                    </div>
                  )}
                  {isOpen && ch.sections.map((sec) => {
                    const ss = chapterStats(sec, prog, now);
                    const sub = chapterOf(sec.name).section;
                    return (
                      <div key={sec.name} className="flex flex-col gap-2.5">
                        {ch.sections.length > 1 && (
                          <h3 className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5 pt-1">
                            <span className="min-w-0 font-display text-[15px] font-semibold">{sub}</span>
                            <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                              {ss.due > 0 && <span className="font-semibold text-neon">{ss.due} à revoir</span>}
                              {ss.rules ? <span className="tabular">{ss.acquired}/{ss.rules}</span> : null}
                              <button type="button" onClick={() => studyChapter([sec])} title={`Étudier seulement « ${sub} »`} className="rounded-lg border border-line px-2 py-0.5 font-semibold text-text hover:border-neon/50">▶</button>
                            </span>
                          </h3>
                        )}
                        {sec.rules.map((r) => (
                          <article key={r.key} id={`prop-${r.n}`} className={`scroll-mt-3 rounded-xl border bg-surface-2/35 p-3 transition-shadow sm:p-4 ${flashRule === r.n ? "border-gold ring-2 ring-gold/60" : "border-line"}`}>
                            <div className="flex items-start justify-between gap-3">
                              <h4 className="min-w-0 text-[15px] font-semibold leading-snug"><span className="text-gold">Propriété {r.n}</span>{r.title ? <> · {r.title}</> : null}</h4>
                              <StateChip state={ruleState(r, prog, now)} />
                            </div>
                            <p className="mt-1.5 max-w-[75ch] text-sm leading-relaxed">{r.body}</p>
                            <ul className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1" aria-label={`Diagrammes de la propriété ${r.n}`}>
                              {r.diagrams.map((d) => <li key={d.id} className="w-[112px] shrink-0">{tile(d, true)}</li>)}
                            </ul>
                          </article>
                        ))}
                        {sec.others.length > 0 && (
                          <div className="flex flex-col gap-2">
                            {sec.rules.length > 0 && <p className="text-xs font-semibold uppercase tracking-[.12em] text-muted">Exercices et autres positions</p>}
                            <ul className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-6">
                              {sec.others.map((d) => <li key={d.id}>{tile(d, false)}</li>)}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </section>
        )}
        <p className="text-xs text-muted">Ta bibliothèque est privée : toi seul vois tes livres, tes diagrammes et tes notes.</p>
      </div>

      {openD && book && (() => {
        const f = openD.forged && openD.forged !== "unsure" ? openD.forged : null;
        const games = gamesOf(openD).filter((g) => g !== "spar");
        return (
          <div role="dialog" aria-modal="true" aria-label="Diagramme" className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:items-center" onClick={() => setOpen(null)}
>
            <div className="panel flex max-h-[92dvh] w-full max-w-md flex-col gap-3 overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{book.title}{openD.chapter ? ` · ${openD.chapter}` : ""}</p>
                  <h2 className="font-display text-xl font-bold">{openD.key ? "★ " : ""}{[openD.page && `Page ${openD.page}`, openD.label && `diagramme ${openD.label}`].filter(Boolean).join(", ") || "Diagramme"}</h2>
                </div>
                <button type="button" onClick={() => setOpen(null)} aria-label="Fermer" className="rounded-lg px-2 py-1 text-muted hover:text-text">✕</button>
              </div>
              <StaticBoard fen={openD.fen} label="Diagramme" />
              <p className="text-xs text-muted">{openD.fen.split(" ")[1] === "b" ? "Les Noirs jouent" : "Les Blancs jouent"}</p>
              {openD.rule && <p className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-sm"><b className="text-gold">📜 Règle du livre : </b>{openD.rule}</p>}
              {bookNote(openD) && <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-sm leading-relaxed"><b>📖 Le livre : </b>{bookNote(openD)}</p>}
              {openD.note && <p className="text-sm"><b>Ton idée : </b>{openD.note}</p>}
              {openD.forged === "unsure" && <p className="text-xs text-muted">Plus de 7 pièces : les tables de finales ne tranchent pas, et sur ces positions le livre a souvent raison contre le moteur. Pas de verdict automatique{openD.line ? " : on apprend la voie du livre" : ""}.</p>}
              {!openD.forged && <p className="text-xs text-muted">⚒ La forge travaille sur cette position…</p>}
              {f && (
                <details className="rounded-lg bg-surface-2/50 px-3 py-2 text-xs">
                  <summary className="cursor-pointer text-muted">Ce que la forge a trouvé (attention, ça dévoile la solution)</summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    <li>Verdict : <b>{OUTCOME_LABEL[f.outcome]}</b> ({SHORT[f.outcome]}) · {f.source === "tables" ? "tables de finales" : "Stockfish"}</li>
                    <li>{f.unique ? <>Coup unique : <b>{f.unique.san}</b></> : "Plusieurs coups gardent le résultat (ou pas de tables) : pas de question « coup unique »."}</li>
                    <li>{f.pair ? <>Paire minimale : <b>{tweakLabel(f.pair.tweak)}</b> → {OUTCOME_LABEL[f.pair.outcome].toLowerCase()}</> : "Pas de paire minimale nette autour de cette position."}</li>
                  </ul>
                </details>
              )}
              {lineOf(openD) && (
                <button type="button" onClick={() => { setOpen(null); setPlay({ game: "learn", diagram: openD }); }}
                  className="neon-btn flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-sm">
                  <span><b>🎓 Comprendre l&apos;exposé</b><span className="block text-xs opacity-80">Tu réfléchis sur les coups qui comptent, avec indices ; le livre t&apos;explique le reste, variantes comprises</span></span><span aria-hidden>→</span>
                </button>
              )}
              {lineOf(openD) && (
                <button type="button" onClick={() => { setOpen(null); setPlay({ game: "view", diagram: openD }); }}
                  className="flex items-center justify-between gap-2 rounded-xl border border-gold/50 bg-gold/10 px-3.5 py-2.5 text-left text-sm hover:bg-gold/15">
                  <span><b className="text-gold">📖 Voir l&apos;exposé</b><span className="block text-xs text-muted">Les coups du livre, variantes comprises, sur l&apos;échiquier</span></span><span aria-hidden className="text-gold">→</span>
                </button>
              )}
              <button type="button" onClick={() => { setOpen(null); setPlay({ game: "spar", diagram: openD }); }}
                className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-sm ${lineOf(openD) ? "border border-line hover:border-neon/50" : "neon-btn"}`}>
                <span><b>♟ Jouer la position contre l&apos;ordi</b><span className={`block text-xs ${lineOf(openD) ? "text-muted" : "opacity-80"}`}>{lineOf(openD) ? "Défense parfaite (tables de finales) ou Stockfish ; tu peux reprendre tes coups" : "Exercice : vérifie ta solution en la jouant, l'ordi défend parfaitement"}</span></span><span aria-hidden>→</span>
              </button>
              {games.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {games.map((g, i) => (
                    <button key={g} type="button" onClick={() => { setOpen(null); setPlay({ game: g, diagram: openD }); }}
                      className={i === 0 ? "neon-btn rounded-lg px-3.5 py-2 text-sm font-semibold" : "rounded-lg border border-line px-3.5 py-2 text-sm hover:border-neon/50"}>{GAME_LABEL[g]}</button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3 text-sm">
                <button type="button" onClick={() => { setDraft({ id: openD.id, fen: openD.fen, chapter: openD.chapter ?? "", page: openD.page ?? "", label: openD.label ?? "", note: openD.note ?? "", rule: openD.rule ?? "", key: !!openD.key, line: (() => { const t = lineOf(openD); return t ? formatLine(openD.fen, t) : (openD.line ?? ""); })() }); setOpen(null); }}
                  className="rounded-lg border border-line px-3 py-1.5 hover:border-gold/50">✎ Modifier</button>
                {!confirmDel ? (
                  <button type="button" onClick={() => setConfirmDel(true)} className="rounded-lg px-3 py-1.5 text-muted hover:text-danger">Supprimer</button>
                ) : (
                  <span className="flex items-center gap-2"><span className="text-danger">Supprimer ce diagramme ?</span>
                    <button type="button" onClick={() => remove(openD.id)} className="rounded-lg bg-danger/15 px-3 py-1.5 font-semibold text-danger">Oui</button>
                    <button type="button" onClick={() => setConfirmDel(false)} className="rounded-lg px-2 py-1.5 text-muted">Non</button>
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
}

const STATE_STYLE: Record<RuleState, string> = {
  nouvelle: "border border-line text-muted",
  "à revoir": "bg-neon/15 font-semibold text-neon",
  "en cours": "bg-surface-2 text-text",
  acquise: "bg-win/15 font-semibold text-win",
};
/** le numéro d'un diagramme (« 15-37 »), sinon sa page */
const d0 = (d: Diagram) => d.label?.split(" · ")[0] ?? (d.page ? `p. ${d.page}` : "Diagramme");

function StateChip({ state }: { state: RuleState }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${STATE_STYLE[state]}`}>{state === "acquise" ? "✓ acquise" : state}</span>;
}

function Meter({ label, value, total, hint }: { label: string; value: number; total: number; hint: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="rounded-xl bg-surface-2/50 px-3 py-2.5">
      <p className="flex items-baseline justify-between gap-2 text-sm"><span>{label}</span><b className="tabular">{value}/{total}</b></p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={total} aria-label={label}>
        <div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-muted">{hint}</p>
    </div>
  );
}

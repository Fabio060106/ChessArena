"use client";
import { Fragment, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import type { Color, RepertoireGame } from "@chessarena/shared";
import { PageHeader } from "../../../../components/PageHeader";
import { GameBoard } from "../../../../components/GameBoard";
import { StaticBoard } from "../../../../components/StaticBoard";
import { CourseGames } from "../../../../components/CourseGames";
import { LineDrill } from "../../../../components/LineDrill";
import { MistakeTrainer } from "../../../../components/MistakeTrainer";
import { MemoEditor } from "../../../../components/MemoEditor";
import { CourseEngine } from "../../../../components/CourseEngine";
import { loadModels, ModelGames, type CourseModels } from "../../../../components/ModelGames";
import { MasterTable } from "../../../../components/MasterTable";
import { RefGames } from "../../../../components/MasterExplorer";
import { Chess } from "chess.js";
import { useSettings } from "../../../../lib/settings";
import { asDoc, compareStudyOrder, emptyDoc, LINE_MASTERED, memoKey, migrateGrown, setMemo, MISTAKE_MASTERED, mistakesOf, pickNewLines, syncMistakes, type RepertoireDoc } from "../../../../lib/repertoire";
import { loadMasterMeta, masterEval, masterMoves, scoreFor, type MasterMeta, type MasterMove } from "../../../../lib/masterDb";
import { asBases, baseOpening, baseToCourse, isGenericName, BASE_LIMITS } from "../../../../lib/bases";
import { loadOpeningBook } from "../../../../lib/openingBook";
import type { BasesDoc, UserBase } from "@chessarena/shared";
import { isStale, saveBases, saveBasesMerged, syncBase } from "../../../../lib/lichessSync";
import { getJson } from "../../../../lib/fetchRetry";
import { afterSave, saveRepertoire } from "../../../../lib/repertoireSync";
import { applyEdits, branchDepth, promoteAt, removeAt, arrowsAt, chapters, courseLines, searchMoves, linesThrough, courseMistakes, uncovered, type Uncovered, type CourseLine, fenAfter, frSan, LEVELS, moveNumber, nodeAt, pathVisible, sansAt, SYMBOL_TEXT, visibleKids, type Course, type CourseNode } from "../../../../lib/course";

/**
 * Cours de répertoire « comme un livre » : l'arbre complet des variantes avec les signes et les commentaires du coach,
 * l'échiquier qui suit (flèches ← → pour avancer et reculer, ↑ ↓ pour passer d'une variante à l'autre), les plans,
 * et toutes les variantes à rejouer de mémoire (répétition espacée).
 */
type Tab = "cours" | "plans" | "rejouer" | "manque" | "parties" | "erreurs";

export default function CoursePage() {
  return <Suspense fallback={null}><CourseView /></Suspense>;
}

function CourseView() {
  const { id } = useParams<{ id: string }>();
  const personal = id.startsWith("base-");
  const [course, setCourse] = useState<Course | null | undefined>(undefined);
  const [synced, setSynced] = useState<string | null>(null);
  // ton fichier : tu peux y jouer de nouveaux coups dans « Lire » ; en quittant, tu choisis de les enregistrer ou non
  const [allBases, setAllBases] = useState<BasesDoc | null>(null);
  const [base, setBase] = useState<UserBase | null>(null);
  const [orig, setOrig] = useState<Course | null>(null);
  const [leave, setLeave] = useState<{ tab?: Tab; href?: string } | null>(null);
  const [editMsg, setEditMsg] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  // promouvoir ou supprimer une variante : dans ton fichier (à enregistrer), ou sur un cours tout fait (gardé dans ta progression)
  const [editCount, setEditCount] = useState(0);
  const [raw, setRaw] = useState<Course | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [lastEdit, setLastEdit] = useState<{ kind: "promote" | "hide"; sans: string } | null>(null);
  const leaving = useRef(false);
  const [tab, setTab] = useState<Tab>("cours");
  // lien direct vers une rubrique : …#rejouer pour s'entraîner tout de suite
  const [autoSession, setAutoSession] = useState(false);
  useEffect(() => {
    const pick = () => {
      const h = window.location.hash.slice(1);
      if (h === "seance") { setTab("rejouer"); setAutoSession(true); }
      else if (h === "rejouer" || h === "parties" || h === "plans" || h === "erreurs") setTab(h as Tab);
    };
    pick();
    window.addEventListener("hashchange", pick);
    return () => window.removeEventListener("hashchange", pick);
  }, []);
  const [path, setPath] = useState<number[]>([]);
  const [chapter, setChapter] = useState<number[] | null>(null);
  const [settings] = useSettings();
  const [meta, setMeta] = useState<MasterMeta | null>(null);
  const [masters, setMasters] = useState<MasterMove[]>([]);
  const [doc, setDoc] = useState<RepertoireDoc>(emptyDoc);
  const [docReady, setDocReady] = useState(false);
  const [drillOn, setDrillOn] = useState(false);
  const [drillChapter, setDrillChapter] = useState<string>("all");
  const dirty = useRef(false);
  // la dernière version de ta progression que l'on sait enregistrée (pour fusionner avec un autre appareil)
  const repBase = useRef<RepertoireDoc | null>(null);
  const wheelAt = useRef(0);
  // niveau du joueur : choisi une fois, gardé sur cet appareil ; tant qu'il n'est pas choisi, tout l'arbre est montré
  const [level, setLevelState] = useState<number | null>(null);
  useEffect(() => { try { const v = Number(localStorage.getItem("arena.courseLevel")); if (v >= 1 && v <= 4) setLevelState(v); } catch { /* rien */ } }, []);
  const setLevel = (v: number) => { setLevelState(v); setPath([]); setChapter(null); try { localStorage.setItem("arena.courseLevel", String(v)); } catch { /* rien */ } };
  const game = course?.kind === "game";
  const lv = personal || game ? 4 : level ?? 4;

  const [loadTry, setLoadTry] = useState(0);
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  useEffect(() => {
    if (personal) {
      // une base importée par le joueur (son propre fichier), lue depuis son compte ; si le serveur dort, on attend
      setLoadMsg(null);
      void getJson<{ data: unknown }>("/api/bases", () => setLoadMsg("Le serveur se réveille, ça peut prendre jusqu'à une minute…")).then((res) => {
        if (!res.ok) { setLoadMsg(res.status === 401 ? "Connecte-toi pour retrouver tes fichiers." : "Impossible de charger ton fichier pour l'instant."); setCourse(null); return; }
        setLoadMsg(null);
        const d = res.data;
        const all = asBases(d?.data);
        const b = all.bases.find((x) => `base-${x.id}` === id);
        setAllBases(all);
        // un fichier au nom par défaut (« Base transférable ») prend le nom de son ouverture
        const show = (base: UserBase) => {
          const c = baseToCourse(base);
          setCourse(c); setBase(base);
          if (isGenericName(base.name)) void loadOpeningBook().then((book) => { const l = baseOpening(base.lines, book, base.side).label; if (l) setCourse((x) => (x && x.id === c.id ? { ...x, title: l } : x)); });
        };
        if (b) show(b); else setCourse(null);
        // base connectée à une étude Lichess : on va chercher ses changements en arrière-plan
        if (b && isStale(b)) void syncBase(b).then(async (r) => {
          if ("error" in r) return;
          const next = { v: 1 as const, bases: all.bases.map((x) => (x.id === b.id ? r.base : x)) };
          const saved = await saveBases(next, all);
          if (!saved) return;
          setAllBases(saved);
          if (r.added || r.removed) { show(r.base); setSynced(`Ton étude Lichess a changé : ${r.added} ligne${r.added > 1 ? "s" : ""} ajoutée${r.added > 1 ? "s" : ""}, ${r.removed} retirée${r.removed > 1 ? "s" : ""}.`); }
        });
      });
      return;
    }
    fetch(`/courses/${id}.json`).then((r) => (r.ok ? r.json() : null)).then((c: Course | null) => { setRaw(c); if (!c) setCourse(null); }).catch(() => setCourse(null));
  }, [id, personal, loadTry]);
  useEffect(() => { void loadMasterMeta().then(setMeta); }, []);
  const [games, setGames] = useState<RepertoireGame[]>([]);
  // la progression ne compte comme chargée que si elle l'a vraiment été : sinon on réessaie, et on n'enregistre rien
  // (un document vide enregistré par-dessus effacerait tout ce que le joueur a appris)
  const [docError, setDocError] = useState(false);
  const [waking, setWaking] = useState(false);
  const loadRep = useCallback((withDoc: boolean) => {
    if (withDoc) setDocError(false);
    void getJson<{ data: unknown; games?: RepertoireGame[] }>("/api/repertoire", () => setWaking(true)).then((r) => {
      setWaking(false);
      if (r.ok) { if (withDoc) { const d = asDoc(r.data.data); repBase.current = d; setDoc(d); setDocReady(true); } setGames(r.data.games ?? []); }
      else if (withDoc && r.status !== 401) setDocError(true);
    });
  }, []);
  useEffect(() => { loadRep(true); }, [loadRep]);
  // révision ciblée (tes oublis) : des lignes choisies hors chapitres
  const [drillCustom, setDrillCustom] = useState<{ title: string; lines: CourseLine[] } | null>(null);
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc(f); }, []);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => {
    if (!dirty.current || !docReady) return;
    const t = setTimeout(() => {
      dirty.current = false;
      setSaveState("saving");
      const snap = doc;
      void saveRepertoire(snap, repBase.current).then((r) => {
        setSaveState(r.ok ? "saved" : "error");
        if (!r.ok) { dirty.current = true; return; }
        repBase.current = r.saved; setDoc((cur) => afterSave(cur, snap, r.saved) ?? cur);
      });
    }, 800);
    return () => clearTimeout(t);
  }, [doc, docReady]);
  // si l'onglet se ferme avec une séance pas encore enregistrée, on tente un dernier envoi
  useEffect(() => {
    const flush = () => { if (dirty.current && docReady) void fetch("/api/repertoire", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: doc }), keepalive: true }).catch(() => {}); };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); };
  }, [doc, docReady]);

  const sans = useMemo(() => (course ? sansAt(course.tree, path) : []), [course, path]);
  const { fen, lastUci } = useMemo(() => fenAfter(sans), [sans]);
  const node = course ? nodeAt(course.tree, path) : null;

  // ——— jouer de nouveaux coups dans ton fichier (« Lire ») ———
  const draftCount = useMemo(() => { let n = 0; const walk = (x: CourseNode) => { if (x.dr) n++; x.k?.forEach(walk); }; if (course && orig) walk(course.tree); return n; }, [course, orig]);
  // changements pas encore enregistrés dans ton fichier : coups ajoutés, variantes promues ou supprimées
  const pending = orig ? draftCount + editCount : 0;
  /** un coup joué sur l'échiquier : s'il est déjà dans le fichier on y va, sinon il s'ajoute (en orange) */
  const playMove = (from: string, to: string) => {
    if (!course || !personal) return false;
    let san: string;
    try { san = new Chess(fen).move({ from, to, promotion: "q" }).san; } catch { return false; }
    const here = nodeAt(course.tree, path);
    const at = (here?.k ?? []).findIndex((k) => k.m === san);
    if (at >= 0) { setPath([...path, at]); return true; }
    if (path.length >= BASE_LIMITS.plies) { setEditMsg(`Les lignes s'arrêtent à ${BASE_LIMITS.plies / 2} coups.`); return false; }
    const put = (n: CourseNode, depth: number): CourseNode => depth === path.length ? { ...n, k: [...(n.k ?? []), { m: san, dr: 1 }] } : { ...n, k: n.k!.map((k, i) => (i === path[depth] ? put(k, depth + 1) : k)) };
    if (!orig) setOrig(course);
    setCourse({ ...course, tree: put(course.tree, 0) });
    setPath([...path, here?.k?.length ?? 0]);
    setEditMsg(null);
    return true;
  };
  /** retire le dernier coup ajouté (celui affiché, s'il est nouveau et sans suite) */
  const undoMove = () => {
    if (!course || !node?.dr || node.k?.length) return;
    const parent = path.slice(0, -1);
    const cut = (n: CourseNode, depth: number): CourseNode => depth === parent.length ? { ...n, k: n.k!.filter((_, i) => i !== path[path.length - 1]) } : { ...n, k: n.k!.map((k, i) => (i === parent[depth] ? cut(k, depth + 1) : k)) };
    setCourse({ ...course, tree: cut(course.tree, 0) });
    setPath(parent);
  };
  const discardDraft = () => { if (orig) { setCourse(orig); setOrig(null); setEditCount(0); setPath((p) => (pathVisible(orig.tree, p, 4) ? p : [])); } };
  // les cours tout faits : tes changements s'appliquent à la copie affichée
  useEffect(() => {
    if (personal || raw === null) return;
    const edited = applyEdits(raw.tree, doc.edits?.[raw.id]);
    setCourse({ ...raw, tree: edited });
  }, [raw, doc.edits, personal]);
  const courseEdits = !personal && course ? doc.edits?.[course.id] : undefined;
  const editsCount = (courseEdits?.promote?.length ?? 0) + (courseEdits?.hide?.length ?? 0);
  /** promouvoir la variante affichée, ou la supprimer avec toute sa suite */
  const editVariation = (kind: "promote" | "hide") => {
    if (!course) return;
    const r = kind === "promote" ? promoteAt(course.tree, path, lv) : removeAt(course.tree, path);
    setConfirmDel(false);
    if (!r) return;
    if (personal) {
      if (!orig) setOrig(course);
      setCourse({ ...course, tree: r.tree }); setPath(r.path); setEditCount((n) => n + 1); setEditMsg(null);
      return;
    }
    update((d) => {
      const e = d.edits?.[course.id] ?? {};
      const next = kind === "promote" ? { ...e, promote: [...(e.promote ?? []).filter((x) => x !== r.sans), r.sans] } : { ...e, hide: [...(e.hide ?? []).filter((x) => x !== r.sans), r.sans] };
      return { ...d, edits: { ...(d.edits ?? {}), [course.id]: next } };
    });
    setPath(r.path);
    setLastEdit({ kind, sans: r.sans });
  };
  const undoEdit = () => {
    if (!course || !lastEdit) return;
    update((d) => {
      const e = d.edits?.[course.id] ?? {};
      const next = lastEdit.kind === "promote" ? { ...e, promote: (e.promote ?? []).filter((x) => x !== lastEdit.sans) } : { ...e, hide: (e.hide ?? []).filter((x) => x !== lastEdit.sans) };
      return { ...d, edits: { ...(d.edits ?? {}), [course.id]: next } };
    });
    setLastEdit(null);
  };
  const resetEdits = () => { if (!course) return; update((d) => { const { [course.id]: _x, ...rest } = d.edits ?? {}; return { ...d, edits: rest }; }); setLastEdit(null); setPath([]); };
  /** enregistre les coups ajoutés : chaque nouvelle fin de ligne devient une ligne du fichier (et entre dans les révisions) */
  const saveDraft = async () => {
    if (!course || !base || !allBases || !orig) return true;
    // le fichier devient exactement l'arbre affiché : chaque fin de variante est une ligne, dans l'ordre (principale d'abord)
    const lines: string[] = [];
    const walk = (x: CourseNode, sns: string[]) => { const here = x.m ? [...sns, x.m] : sns; if (!x.k?.length) { if (here.length) lines.push(here.join(" ")); return; } x.k.forEach((k) => walk(k, here)); };
    walk(course.tree, []);
    if (!lines.length) { setEditMsg("Un fichier doit garder au moins une ligne."); return false; }
    const before = new Set(base.lines);
    const leaves = lines.filter((l) => !before.has(l));
    const gone = base.lines.filter((l) => !lines.includes(l) && !lines.some((x) => x.startsWith(l + " "))).length;
    const nextBase: UserBase = { ...base, lines };
    const next: BasesDoc = { v: 1, bases: allBases.bases.map((x) => (x.id === base.id ? nextBase : x)) };
    setSavingDraft(true);
    const r = await saveBasesMerged(next, allBases, () => setEditMsg("Le serveur se réveille, enregistrement en cours…"));
    setSavingDraft(false);
    if (!r.ok) { setEditMsg("Enregistrement impossible pour l'instant : réessaie dans un instant."); return false; }
    setAllBases(r.saved); setBase(nextBase);
    const c = baseToCourse(nextBase);
    setCourse({ ...c, title: course.title }); setOrig(null); setEditCount(0);
    setPath((p) => (pathVisible(c.tree, p, 4) ? p : []));
    // la progression des lignes supprimées disparaît (celle des lignes prolongées ou raccourcies suit)
    update((d) => {
      const drills = Object.fromEntries(Object.entries(d.drills ?? {}).filter(([k]) => { if (!k.startsWith(`${course.id}:`)) return true; const m = k.slice(course.id.length + 1); return lines.some((l) => l === m || l.startsWith(m + " ") || m.startsWith(l + " ")); }));
      return Object.keys(drills).length === Object.keys(d.drills ?? {}).length ? d : { ...d, drills };
    });
    setEditMsg(`Enregistré${leaves.length ? ` : ${leaves.length} ligne${leaves.length > 1 ? "s" : ""} ajoutée${leaves.length > 1 ? "s" : ""} ou prolongée${leaves.length > 1 ? "s" : ""}${leaves.length ? " (dans tes révisions)" : ""}` : ""}${gone ? `${leaves.length ? "," : " :"} ${gone} supprimée${gone > 1 ? "s" : ""}` : ""}.`);
    return true;
  };
  // quitter « Lire » (autre onglet, autre page) avec des coups pas encore enregistrés : on demande
  const goTab = (k: Tab) => {
    if (k !== "cours" && pending > 0) { setLeave({ tab: k }); return; }
    setTab(k); setDrillOn(false); setDrillCustom(null); setMistOn(null); setModelFocus(null);
  };
  useEffect(() => {
    if (!pending) return;
    const onBefore = (e: BeforeUnloadEvent) => { if (leaving.current) return; e.preventDefault(); e.returnValue = ""; };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey) return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("#")) return;
      e.preventDefault(); e.stopPropagation();
      setLeave({ href: a.href });
    };
    window.addEventListener("beforeunload", onBefore);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("beforeunload", onBefore); document.removeEventListener("click", onClick, true); };
  }, [pending]);
  const finishLeave = async (save: boolean) => {
    const to = leave;
    if (save && !(await saveDraft())) return;
    if (!save) discardDraft();
    setLeave(null);
    if (to?.tab) { setTab(to.tab); setDrillOn(false); setDrillCustom(null); setMistOn(null); setModelFocus(null); }
    if (to?.href) { leaving.current = true; window.location.href = to.href; }
  };

  useEffect(() => { if (personal) return; let off = false; void masterMoves(fen).then((m) => { if (!off) setMasters(m); }); return () => { off = true; }; }, [fen, personal]);

  // l'ordinateur (Stockfish) dans la lecture : allumé ou éteint, gardé sur cet appareil
  const [engineOn, setEngineOnState] = useState(false);
  const [engBest, setEngBest] = useState<string | null>(null);
  useEffect(() => { try { setEngineOnState(localStorage.getItem("arena.courseEngine") === "1"); } catch { /* rien */ } }, []);
  const setEngineOn = (v: boolean) => { setEngineOnState(v); if (!v) setEngBest(null); try { localStorage.setItem("arena.courseEngine", v ? "1" : "0"); } catch { /* rien */ } };
  // comme dans ChessBase : avancer d'un coup là où il y a plusieurs suites ouvre un choix (↑ ↓ puis Entrée)
  const [choose, setChoose] = useState<{ at: number[]; sel: number } | null>(null);
  const chooseKids = useMemo(() => (course && choose ? visibleKids(nodeAt(course.tree, choose.at), lv) : []), [course, choose, lv]);
  useEffect(() => { setChoose(null); }, [tab, lv, chapter]);
  // un clic dans le texte ailleurs ferme le choix
  useEffect(() => { setChoose((c) => (c && c.at.join() !== path.join() ? null : c)); }, [path]);
  const stepForward = useCallback(() => {
    if (!course) return;
    const kids = visibleKids(nodeAt(course.tree, path), lv);
    if (kids.length === 1) setPath([...path, kids[0]!.i]);
    else if (kids.length > 1) setChoose({ at: path, sel: 0 });
  }, [course, path, lv]);
  const pickKid = useCallback((j: number) => {
    if (!choose) return;
    const k = chooseKids[j];
    setChoose(null);
    if (k) setPath([...choose.at, k.i]);
  }, [choose, chooseKids]);
  // clavier : ← → dans la ligne, ↑ ↓ d'une variante à l'autre (au dernier embranchement) ; dans le choix, ↑ ↓ Entrée Échap
  useEffect(() => {
    if (!course || tab !== "cours") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (choose) {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", "Escape"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") setChoose({ ...choose, sel: (choose.sel + (e.key === "ArrowDown" ? 1 : chooseKids.length - 1)) % Math.max(1, chooseKids.length) });
        else if (e.key === "Enter" || e.key === "ArrowRight") pickKid(choose.sel);
        else setChoose(null);
        return;
      }
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      if (e.key === "ArrowRight") { stepForward(); return; }
      setPath((p) => {
        if (e.key === "ArrowLeft") return p.slice(0, -1);
        for (let d = p.length; d >= 1; d--) {
          const sib = visibleKids(nodeAt(course.tree, p.slice(0, d - 1)), lv);
          if (sib.length > 1) {
            const at = Math.max(0, sib.findIndex((x) => x.i === p[d - 1]));
            const j = (at + (e.key === "ArrowDown" ? 1 : sib.length - 1)) % sib.length;
            return [...p.slice(0, d - 1), sib[j]!.i];
          }
        }
        return p;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [course, tab, lv, choose, chooseKids, pickKid, stepForward]);

  // le coup courant reste visible dans le texte
  useEffect(() => { document.querySelector("[data-current=true]")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [path]);

  // tes fichiers : l'entraînement s'arrête au 20e coup par défaut (au-delà, ce sont souvent des parties modèles) ;
  // la lecture montre tout. Réglage gardé sur cet appareil (0 = jusqu'au bout).
  const [cap, setCapState] = useState(20);
  useEffect(() => { try { const v = localStorage.getItem("arena.fileCap"); if (v !== null && !Number.isNaN(Number(v))) setCapState(Number(v)); } catch { /* rien */ } }, []);
  const setCap = (v: number) => { setCapState(v); try { localStorage.setItem("arena.fileCap", String(v)); } catch { /* rien */ } };
  const maxPly = personal && cap > 0 ? (course?.side === "w" ? 2 * cap - 1 : 2 * cap) : undefined;
  const lines = useMemo(() => (course ? courseLines(course, lv, maxPly) : []), [course, lv, maxPly]);
  const chaps = useMemo(() => (course ? chapters(course, lv) : []), [course, lv]);
  // chercher un coup dans tout le fichier (« Fg5 », « 6.Fg5 », « Cxd4 Cf6 »)
  const [query, setQuery] = useState("");
  const allLines = useMemo(() => (course && query.trim() ? courseLines(course, lv) : []), [course, lv, query]);
  const found = useMemo(() => searchMoves(allLines, query), [allLines, query]);
  const drillLines = useMemo(() => {
    const chosen = drillCustom ? drillCustom.lines : drillChapter === "all" ? lines : drillChapter === "erreurs" ? lines.filter((l) => { const d = doc.drills?.[l.key]; return !!d && d.streak === 0 && d.fail > 0; }) : lines.filter((l) => { const c = chaps.find((x) => x.title === drillChapter); return c && c.path.every((v, i) => l.path[i] === v); });
    return chosen.map((l) => ({ key: l.key, rep: course?.id ?? "", name: l.name, moves: l.moves, note: personal ? "" : l.note }));
  }, [lines, chaps, drillChapter, course, drillCustom]); // eslint-disable-line react-hooks/exhaustive-deps
  const missed = useMemo(() => lines.filter((l) => { const d = doc.drills?.[l.key]; return !!d && d.streak === 0 && d.fail > 0; }).length, [lines, doc.drills]);
  // les lignes nouvelles arrivent des plus importantes (niveau 1) aux plus pointues
  const rank = useMemo(() => {
    const m = new Map<string, number>();
    if (course && !personal && !game) for (let v = lv; v >= 1; v--) for (const l of courseLines(course, v)) m.set(l.key, v);
    return m;
  }, [course, lv, personal, game]);
  // la séance du jour : les lignes à revoir (les plus en retard d'abord), puis quelques lignes nouvelles, dans l'ordre du cours
  const today = useMemo(() => {
    const now = Date.now();
    const due = lines.filter((l) => { const d = doc.drills?.[l.key]; return !!d && Date.parse(d.due) <= now; })
      .sort((a, b) => Date.parse(doc.drills![a.key]!.due) - Date.parse(doc.drills![b.key]!.due));
    const freshAll = lines.filter((l) => !doc.drills?.[l.key]);
    // les sous-lignes d'abord, puis retour au coup principal et on enchaîne : c'est le site qui gère l'ordre
    // pas de limite : après les révisions, toutes les lignes nouvelles à la suite ; on s'arrête quand on veut
    const fresh = pickNewLines(freshAll, freshAll.length, rank);
    const next = lines.map((l) => doc.drills?.[l.key]?.due).filter((d): d is string => !!d && Date.parse(d) > now).sort()[0];
    // les lignes ratées passent en premier (le site garde tes erreurs en mémoire)
    const failed = due.filter((l) => { const d = doc.drills![l.key]!; return d.streak === 0 && d.fail > 0; }).length;
    return { due, failed, fresh, freshAll: freshAll.length, next };
  }, [lines, doc.drills, rank]);
  // le parcours : les chapitres dans l'ordre où le site les fait travailler (sous-lignes d'abord, ligne principale ensuite)
  const route = useMemo(() => {
    const nextKey = today.fresh[0]?.key;
    return [...chaps].sort((a, b) => compareStudyOrder(a.path, b.path)).map((c) => {
      const own = lines.filter((l) => c.path.every((v, i) => l.path[i] === v));
      const done = own.filter((l) => doc.drills?.[l.key]).length;
      return { title: c.title, total: own.length, done, current: own.some((l) => l.key === nextKey) };
    });
  }, [chaps, lines, doc.drills, today.fresh]);
  const startSession = useCallback(() => {
    const ls = [...today.due, ...today.fresh];
    if (!ls.length) return;
    setDrillCustom({ title: "Séance du jour", lines: ls });
    setDrillOn(true);
  }, [today]);
  useEffect(() => {
    if (!autoSession || !docReady || !lines.length) return;
    // la progression des lignes prolongées doit d'abord passer aux nouvelles lignes
    if (course && !orig && migrateGrown(doc, course.id, lines) !== doc) return;
    setAutoSession(false);
    startSession();
  }, [autoSession, docReady, lines, startSession, course, orig, doc]);

  // « pas encore couvert » : seulement les coups adverses qui valent d'être préparés — joués par les maîtres
  // (au moins 8 parties) et pas clairement mauvais selon l'évaluation précalculée quand elle existe
  const rawGaps = useMemo<Uncovered[]>(() => (course && games.length && !personal ? uncovered(course, games, lv) : []), [course, games, lv, personal]);
  const [gaps, setGaps] = useState<Uncovered[]>([]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const keep: Uncovered[] = [];
      for (const g of rawGaps) {
        const { fen } = fenAfter(g.before);
        const mv = (await masterMoves(fen)).find((m) => m.san === g.move);
        if (!mv || mv.games < 8) continue;
        const c = new Chess(fen); c.move(g.move);
        const ev = await masterEval(c.fen());
        if (ev) { const forUs = course?.side === "w" ? ev[0] : -ev[0]; if (forUs > 90) continue; }
        else if (scoreFor(mv, course?.side === "w" ? "b" : "w") < 35) continue;
        keep.push(g);
      }
      if (live) setGaps(keep);
    })();
    return () => { live = false; };
  }, [rawGaps, course]);

  // cours approfondi : la progression des anciennes lignes passe à leurs prolongements (rien n'est perdu)
  useEffect(() => {
    // (pas pendant que des coups ajoutés à ton fichier attendent d'être enregistrés)
    if (!docReady || !course || orig || !lines.length) return;
    if (migrateGrown(doc, course.id, lines) !== doc) update((d) => migrateGrown(d, course.id, lines));
  }, [docReady, course, orig, lines, doc, update]);
  // tes erreurs de répertoire dans tes parties deviennent des exercices qui reviennent les jours suivants
  const foundMistakes = useMemo(() => (course && !personal && !game && games.length ? courseMistakes(course, games, lv) : []), [course, personal, game, games, lv]);
  useEffect(() => {
    if (!docReady || !course || !foundMistakes.length) return;
    if (syncMistakes(doc, course.id, foundMistakes) !== doc) update((d) => syncMistakes(d, course.id, foundMistakes));
  }, [docReady, course, foundMistakes, doc, update]);
  const mist = useMemo(() => mistakesOf(doc, course?.id ?? id), [doc, course, id]);
  const [mistOn, setMistOn] = useState<typeof mist.due | null>(null);
  // « Revoir mes erreurs maintenant » à la fin d'une séance : on ouvre « Tes erreurs » et on lance l'exercice
  const [startErr, setStartErr] = useState(false);
  useEffect(() => { if (startErr && tab === "erreurs" && docReady) { setStartErr(false); if (mist.due.length) setMistOn(mist.due); } }, [startErr, tab, docReady, mist.due]);
  // parties modèles de forts joueurs, par variante
  const [models, setModels] = useState<CourseModels | null>(null);
  const [modelFocus, setModelFocus] = useState<string | null>(null);
  useEffect(() => { if (course && !personal && !game) void loadModels(course.id).then(setModels); }, [course, personal, game]);
  const modelLine = useMemo(() => (models && tab === "cours" ? lines.find((l) => path.every((v, i) => l.path[i] === v) && models.lines[l.moves]?.length) ?? null : null), [models, tab, lines, path]);

  if (course === undefined) return <main className="arena-app"><PageHeader title="Cours" active={personal ? "/repertoire" : "/arme-secrete"} /><p className="p-6 text-sm text-muted">{loadMsg ?? (personal ? "Chargement de ton fichier…" : "Chargement du cours…")}</p></main>;
  if (!course) return (
    <main className="arena-app"><PageHeader title="Cours" active={personal ? "/repertoire" : "/arme-secrete"} />
      <div className="flex flex-col items-start gap-2 p-6 text-sm text-muted">
        <p>{loadMsg ?? (personal ? "Ce fichier n'est plus dans ton compte." : "Ce cours n'existe pas.")}</p>
        {loadMsg && <button type="button" onClick={() => { setCourse(undefined); setLoadTry((n) => n + 1); }} className="neon-btn rounded-lg px-3 py-1.5 font-semibold">Réessayer</button>}
        <a href={personal ? "/repertoire" : "/arme-secrete"} className="text-neon hover:underline">{personal ? "Retour au répertoire" : "Retour à l'arme secrète"}</a>
      </div>
    </main>
  );
  const side: Color = course.side;
  const rootPath = chapter ?? [];
  const shown = nodeAt(course.tree, rootPath)!;
  const learned = lines.filter((l) => doc.drills?.[l.key]?.streak).length;

  return (
    <main className="arena-app pb-16">
      <PageHeader title={course.title} active={personal ? "/repertoire" : "/arme-secrete"} />
      <div className="mx-auto max-w-[1280px] px-3 sm:px-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <p className="max-w-3xl text-sm text-muted">{synced ? <b className="text-neon">{synced}</b> : tab === "cours" ? course.intro : ""}</p>
          <p className="text-xs text-muted">{lines.length} variantes · {learned} apprises{saveState === "saving" ? " · enregistrement…" : saveState === "saved" ? " · progression enregistrée ✓" : ""}{saveState === "error" && <b className="text-danger"> · progression pas encore enregistrée, nouvel essai à la prochaine ligne</b>}</p>
        </div>
        {!personal && !game && <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-xl p-2 ${level == null ? "border border-gold/50 bg-gold/10" : "bg-surface-2/50"}`}>
          <span className="text-sm font-semibold">{level == null ? "Ton niveau ? Le cours s'adapte :" : "Niveau du cours :"}</span>
          {LEVELS.map((x) => <Chip key={x.v} on={level === x.v} onClick={() => setLevel(x.v)}>{x.label}</Chip>)}
          <span className="text-xs text-muted">{level == null ? "Tout l'arbre est affiché tant que tu n'as pas choisi." : `${LEVELS[lv - 1]!.hint} · ${lines.length} variantes. Monte de niveau quand tu progresses.`}</span>
        </div>}
        <div className={`mb-3 flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1 ${game ? "hidden" : ""}`} role="tablist" aria-label="Rubriques du cours">
          {([["cours", "Lire"], ["rejouer", "S'entraîner"], ...(models && Object.keys(models.lines).length ? [["plans", "Plans et parties modèles"] as const] : course.plans.length || course.ideas.length ? [["plans", "Plans et idées"] as const] : []), ...(game ? [] : [["erreurs", mist.due.length ? `Tes erreurs (${mist.due.length})` : "Tes erreurs"] as const]), ...(personal ? [] : [["parties", "Tes parties"] as const]), ...(gaps.length && !personal ? [["manque", `Pas encore couvert (${gaps.length})`] as const] : [])] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => goTab(k)}
              className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${tab === k ? "bg-ink text-text ring-1 ring-neon/40" : "text-muted hover:text-text"} ${k === "erreurs" && mist.due.length ? "!text-danger ring-1 ring-danger/50" : ""}`}>{l}</button>
          ))}
        </div>

        {tab === "cours" && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:items-start">
            <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-3 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-3 max-lg:pb-2 lg:sticky lg:top-3">
              <section onWheel={(e) => {
                // molette sur l'échiquier : on fait défiler les coups (comme dans les logiciels d'échecs)
                const now = Date.now(); if (now - wheelAt.current < 90) return; wheelAt.current = now;
                if (choose) { if (e.deltaY !== 0) setChoose({ ...choose, sel: (choose.sel + (e.deltaY > 0 ? 1 : chooseKids.length - 1)) % Math.max(1, chooseKids.length) }); return; }
                if (e.deltaY > 0) stepForward();
                else if (e.deltaY < 0) setPath((p) => p.slice(0, -1));
              }} className="relative mx-auto flex w-full flex-col gap-2 max-w-[min(100%,40dvh)] sm:max-w-[min(100%,52dvh)] lg:max-w-[min(100%,calc(100dvh_-_150px))]">
                <GameBoard fen={fen} serverFen={fen} orientation={side} myColor={personal ? (fen.split(" ")[1] as Color) : side} interactive={personal} myTurn={personal}
                  lastMove={lastUci} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
                  autoQueen onMove={playMove} onCancelPremoves={() => {}} arrows={[...arrowsAt(sans, node, lv), ...(engineOn && engBest ? [{ from: engBest.slice(0, 2), to: engBest.slice(2, 4), color: "#c084fc" }] : [])]} marks={node?.h ?? []} />
                {choose && chooseKids.length > 1 && (
                  <div role="dialog" aria-label="Choisis la suite" className="absolute left-1/2 top-[18%] z-40 w-[min(300px,86%)] -translate-x-1/2 rounded-xl border border-neon/50 bg-ink/95 p-2 shadow-2xl backdrop-blur">
                    <p className="px-2 pb-1 text-xs font-semibold text-muted">Plusieurs suites : laquelle ?</p>
                    <ul className="max-h-[50dvh] overflow-y-auto">
                      {chooseKids.map((k, j) => (
                        <li key={k.i}>
                          <button type="button" autoFocus={j === choose.sel} onMouseEnter={() => setChoose({ ...choose, sel: j })} onClick={() => pickKid(j)}
                            className={`flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left font-sans text-sm ${choose.sel === j ? "bg-neon/20 text-text" : "text-muted hover:text-text"}`}>
                            <b className={j === 0 ? "text-text" : "font-semibold"}>{moveNumber(choose.at.length, true)}{frSan(k.node.m)}{k.node.n ?? ""}</b>
                            <span className="min-w-0 truncate text-xs text-muted">{j === 0 ? "ligne principale" : k.node.t ?? ""}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="px-2 pt-1 text-[11px] text-muted">↑ ↓ puis Entrée · Échap pour annuler</p>
                  </div>
                )}
                <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_auto] gap-1.5">
                  <NavBtn label="Début" onClick={() => setPath(rootPath)}>⏮</NavBtn>
                  <NavBtn label="Coup précédent" onClick={() => { setChoose(null); setPath((p) => p.slice(0, -1)); }}>◀</NavBtn>
                  <NavBtn label="Coup suivant" onClick={stepForward}>▶</NavBtn>
                  <NavBtn label="Fin de la variante" onClick={() => setPath((p) => { let q = [...p]; for (let k = visibleKids(nodeAt(course.tree, q), lv)[0]; k; k = visibleKids(nodeAt(course.tree, q), lv)[0]) q = [...q, k.i]; return q; })}>⏭</NavBtn>
                  <button type="button" aria-pressed={engineOn} onClick={() => setEngineOn(!engineOn)} title={engineOn ? "Éteindre l'ordinateur" : "Allumer l'ordinateur (Stockfish)"}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold ${engineOn ? "bg-neon/20 text-neon ring-1 ring-neon/50" : "bg-surface-2 text-muted hover:text-text"}`}>{engineOn ? "Ordi ✓" : "Allumer l'ordi"}</button>
                </div>
                {!game && path.length > 0 && !pending && (() => {
                  // les lignes qui passent par cette position : où tu en es, et s'entraîner dessus tout de suite
                  const through = linesThrough(lines, path);
                  if (!through.length) return null;
                  const st = { m: 0, bad: 0, fresh: 0 };
                  for (const l of through) { const d = doc.drills?.[l.key]; if (!d) st.fresh++; else if (d.streak >= LINE_MASTERED) st.m++; else if (d.streak === 0 && d.fail > 0) st.bad++; }
                  const here = `${moveNumber(sans.length - 1, true)}${frSan(sans[sans.length - 1]!)}`;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2/60 px-3 py-2 text-xs">
                      <span className="text-muted">Depuis {here} : <b className="text-text">{through.length} ligne{through.length > 1 ? "s" : ""}</b>{st.m ? <> · <span className="text-gold">{st.m} maîtrisée{st.m > 1 ? "s" : ""}</span></> : null}{st.bad ? <> · <span className="text-danger">{st.bad} ratée{st.bad > 1 ? "s" : ""}</span></> : null}{st.fresh ? <> · {st.fresh} jamais vue{st.fresh > 1 ? "s" : ""}</> : null}</span>
                      <button type="button" disabled={!docReady} onClick={() => { setDrillCustom({ title: `Depuis ${here}`, lines: through }); setTab("rejouer"); setDrillOn(true); }} className="rounded-lg border border-neon/50 px-2.5 py-1 font-semibold text-neon hover:bg-neon/10 disabled:opacity-50">⚡ S&apos;entraîner sur ces lignes</button>
                    </div>
                  );
                })()}
                {!personal && <p className="text-center text-xs text-muted"><span className="text-win">vert</span> : {game ? "le coup de la partie" : "la suite du cours"} · <span className="text-muted">gris</span> : {game ? "les variantes d'analyse" : "les autres variantes"} · <span style={{ color: "#3b82f6" }}>bleu</span> : le plan · <span className="text-gold">orange</span> : l'idée du coach{engineOn ? <> · <span style={{ color: "#c084fc" }}>violet</span> : le coup de l'ordinateur</> : null} · cases encadrées : avant-postes (vert), faiblesses (rouge), roi exposé (orange)</p>}
                <p className="hidden text-center text-xs text-muted lg:block">Clavier : ← → pour reculer ou avancer (à un embranchement, tu choisis la suite avec ↑ ↓ puis Entrée) · molette sur l'échiquier pour faire défiler</p>
              </section>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              {personal && (pending > 0 || editMsg) && (
                <div role="status" className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${pending ? "border-gold/50 bg-gold/10" : "border-win/40 bg-win/10"}`}>
                  <span className="min-w-0 flex-1">{pending ? <><b className="text-gold">{[draftCount ? `${draftCount} coup${draftCount > 1 ? "s" : ""} ajouté${draftCount > 1 ? "s" : ""}` : "", editCount ? `${editCount} variante${editCount > 1 ? "s" : ""} promue${editCount > 1 ? "s" : ""} ou supprimée${editCount > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ")}</b>{draftCount ? " (en orange dans le texte)" : ""}, pas encore enregistré.{editMsg ? ` ${editMsg}` : ""}</> : editMsg}</span>
                  {pending > 0 && <>
                    <button type="button" disabled={savingDraft} onClick={() => void saveDraft()} className="neon-btn rounded-lg px-3 py-1 text-sm font-semibold disabled:opacity-50">{savingDraft ? "Enregistrement…" : "Enregistrer"}</button>
                    {node?.dr && !node.k?.length && <button type="button" onClick={undoMove} className="rounded-lg border border-line px-2 py-1 text-xs text-muted hover:text-text">Retirer ce coup</button>}
                    <button type="button" onClick={discardDraft} className="rounded-lg px-2 py-1 text-xs text-muted hover:text-danger">Tout annuler</button>
                  </>}
                  {!pending && <button type="button" onClick={() => setEditMsg(null)} aria-label="Fermer" className="text-muted hover:text-text">×</button>}
                </div>
              )}
              {!personal && lastEdit && (
                <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">{lastEdit.kind === "hide" ? "Variante supprimée de ton cours (et de tes révisions)." : "Variante promue : c'est maintenant la suite principale."}</span>
                  <button type="button" onClick={undoEdit} className="rounded-lg border border-line px-2 py-1 text-xs font-semibold hover:text-text">Annuler</button>
                  <button type="button" onClick={() => setLastEdit(null)} aria-label="Fermer" className="text-muted hover:text-text">×</button>
                </div>
              )}
              {!game && path.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted">Cette variante :</span>
                  <button type="button" disabled={branchDepth(course.tree, path, lv) < 0} onClick={() => editVariation("promote")} title="Elle devient la suite principale à son embranchement"
                    className="rounded-lg bg-surface-2 px-2.5 py-1 font-semibold text-muted hover:text-text disabled:opacity-40">⬆ Promouvoir</button>
                  {confirmDel ? (
                    <span className="flex flex-wrap items-center gap-1.5 rounded-lg border border-danger/50 bg-danger/10 px-2 py-1">
                      Supprimer <b>{moveNumber(path.length - 1, true)}{frSan(node?.m ?? "")}</b> et toute sa suite ?
                      <button type="button" onClick={() => editVariation("hide")} className="rounded bg-danger/20 px-2 py-0.5 font-semibold text-danger">Supprimer</button>
                      <button type="button" onClick={() => setConfirmDel(false)} className="px-1 text-muted hover:text-text">Non</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDel(true)} title="Supprime ce coup et tout ce qui suit" className="rounded-lg bg-surface-2 px-2.5 py-1 font-semibold text-muted hover:text-danger">🗑 Supprimer</button>
                  )}
                  {!personal && editsCount > 0 && <button type="button" onClick={resetEdits} className="ml-auto text-muted hover:text-text hover:underline">Rétablir le cours d&apos;origine ({editsCount} changement{editsCount > 1 ? "s" : ""})</button>}
                </div>
              )}
              {personal && !pending && !editMsg && <p className="text-xs text-muted">Joue un coup sur l&apos;échiquier pour l&apos;ajouter à ton fichier, ou promeus / supprime une variante : à la fin, tu choisis d&apos;enregistrer (les nouvelles lignes entrent dans tes révisions) ou non.</p>}
              {engineOn && <CourseEngine fen={fen} onBest={setEngBest} onOff={() => setEngineOn(false)} analyseHref={(pv) => {
                const c = new Chess(); const ucis: string[] = [];
                for (const s of sans) { try { const m = c.move(s); ucis.push(m.from + m.to + (m.promotion ?? "")); } catch { break; } }
                return `/analyse?m=${[...ucis, ...pv].join(",")}`;
              }} />}
              {game && course.game && (
                <div className="panel p-3">
                  <p className="font-display text-lg font-semibold">{course.game.white} – {course.game.black} <span className="tabular ml-1 text-gold">{course.game.result.replace("1/2-1/2", "½-½")}</span></p>
                  <p className="text-xs text-muted">{course.game.event}{course.game.date ? ` · ${course.game.date}` : ""}</p>
                </div>
              )}
              <div className={`flex flex-wrap gap-1.5 ${game ? "hidden" : ""}`} role="group" aria-label="Chapitres">
                <Chip on={!chapter} onClick={() => { setChapter(null); setPath([]); }}>Tout le cours</Chip>
                {chaps.map((c) => <Chip key={c.title} on={chapter?.join() === c.path.join()} onClick={() => { setChapter(c.path); setPath(c.path); }}>{c.title} <span className="font-normal opacity-70">{c.lines}</span></Chip>)}
              </div>
              {!game && (
                <div className="relative">
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) { setChapter(null); setPath(found[0].path); setQuery(""); } else if (e.key === "Escape") setQuery(""); }}
                    placeholder="Chercher un coup : Fg5, 6.Fg5, Cxd4 Cf6…" aria-label="Chercher un coup dans le fichier"
                    className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-neon/60" />
                  {query.trim() && (
                    <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-2xl" role="listbox" aria-label="Positions trouvées">
                      {found.length ? found.map((f) => (
                        <li key={f.path.join(".")}>
                          <button type="button" role="option" aria-selected={false} onClick={() => { setChapter(null); setPath(f.path); setQuery(""); }} className="flex w-full items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface-2">
                            <span className="min-w-0 truncate font-serif">{f.sans.length > 6 ? "… " : ""}{f.sans.slice(-6).map((m, i, a) => { const ply = f.sans.length - a.length + i; return `${ply % 2 === 0 || i === 0 ? moveNumber(ply, true) : ""}${frSan(m)}`; }).join(" ")}</span>
                            <span className="shrink-0 text-xs text-muted">{f.count} ligne{f.count > 1 ? "s" : ""}</span>
                          </button>
                        </li>
                      )) : <li className="px-2.5 py-2 text-sm text-muted">Aucune position avec « {query.trim()} » dans ce fichier.</li>}
                    </ul>
                  )}
                </div>
              )}
              {node && (node.c || node.s) && (
                <div className="panel p-3 text-sm">
                  <p className="font-semibold">{sans.length ? `${moveNumber(sans.length - 1, true)}${frSan(node.m)}${node.n ?? ""}` : "Position de départ"} {node.s && <span className="ml-1 text-gold" title={SYMBOL_TEXT[node.s]}>{node.s}</span>}</p>
                  {node.c && <p className="mt-1 font-serif text-[15px] leading-relaxed">{node.c}</p>}
                </div>
              )}
              {!game && docReady && <MemoEditor key={`${course.id}|${sans.join(" ")}`} value={doc.memos?.[memoKey(course.id, sans)]} onSave={(t) => update((d) => setMemo(d, memoKey(course.id, sans), t))} compact={!doc.memos?.[memoKey(course.id, sans)]} />}
              <section className="panel max-h-[70dvh] overflow-y-auto p-3 font-serif text-[15px] leading-relaxed lg:max-h-[calc(100dvh_-_260px)]" aria-label="Texte du cours">
                {rootPath.length > 0 && <p className="mb-2 text-sm text-muted">{sansAt(course.tree, rootPath).map((s, i) => `${moveNumber(i, i === 0)}${frSan(s)}`).join(" ")}</p>}
                {game
                  ? <div><GameText parent={course.tree} path={[]} start={0} current={path} onPick={setPath} root={course.tree} side={side} depth={0} /></div>
                  : <Notation parent={shown} path={rootPath} first={0} current={path} onPick={setPath} depth={0} level={lv} root={course.tree} side={side} />}
              </section>
              {modelLine && (
                <button type="button" onClick={() => { setModelFocus(modelLine.moves); setTab("plans"); window.scrollTo({ top: 0 }); }} className="panel flex items-center justify-between gap-2 p-3 text-left text-sm hover:border-neon/60">
                  <span><b>Parties modèles de cette variante</b><span className="block text-xs text-muted">Comment de forts joueurs mènent la suite : {models!.lines[modelLine.moves]!.length} partie{models!.lines[modelLine.moves]!.length > 1 ? "s" : ""} à rejouer</span></span>
                  <span className="font-semibold text-neon">Voir →</span>
                </button>
              )}
              {!personal && <section className="panel p-3 empty:hidden">
                <RefGames fen={fen} hint="Clique sur une partie pour la rejouer dans l’analyse." onPick={(_, moves) => {
                  const c = new Chess(); const ucis: string[] = [];
                  for (const s of moves) { try { const m = c.move(s); ucis.push(m.from + m.to + (m.promotion ?? "")); } catch { break; } }
                  window.location.href = `/analyse?m=${ucis.join(",")}`;
                }} />
              </section>}
              {!personal && meta && masters.length > 0 && (
                <details className="panel p-3 text-sm">
                  <summary className="cursor-pointer font-semibold">Ce que jouent les maîtres dans cette position</summary>
                  <div className="mt-2"><MasterTable meta={meta} moves={masters} side={side} highlight={new Set((node?.k ?? []).map((k) => k.m))} onPlay={(uci) => {
                    const hit = visibleKids(node, lv).find((k) => { try { return fenAfter([...sans, k.node.m]).lastUci === uci; } catch { return false; } });
                    if (hit) setPath((p) => [...p, hit.i]);
                  }} /></div>
                </details>
              )}
            </div>
          </div>
        )}

        {tab === "plans" && (() => {
          const ideas = course.plans.length || course.ideas.length ? (
            <details className="panel p-4" open={!models}>
              <summary className="cursor-pointer font-display text-lg font-semibold">Les idées et les plans à retenir</summary>
              {course.ideas.length > 0 && <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">{course.ideas.map((x) => <li key={x}>{x}</li>)}</ul>}
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {course.plans.map((p) => (
                  <section key={p.title} className="rounded-lg bg-surface-2/50 p-3">
                    <h3 className="font-display text-base font-semibold">{p.title}</h3>
                    {p.line && <p className="mt-1 text-xs text-muted">{p.line}</p>}
                    <p className="mt-2 font-serif text-[15px] leading-relaxed">{p.text}</p>
                  </section>
                ))}
              </div>
            </details>
          ) : null;
          return models ? <ModelGames courseId={course.id} lines={lines} chapters={chaps} side={side} focus={modelFocus} header={ideas} /> : ideas;
        })()}

        {tab === "manque" && (
          <section className="panel flex flex-col gap-2 p-4">
            <h2 className="font-display text-lg font-semibold">Ce que tes parties rencontrent et que le cours ne couvre pas encore</h2>
            <p className="text-sm text-muted">D'après tes parties importées avec les {side === "w" ? "Blancs" : "Noirs"}. Seuls les coups adverses sérieux sont listés : les écarts de ta part et les coups faibles de l'adversaire ne comptent pas.</p>
            {gaps.map((g) => (
              <div key={g.path.join(".") + g.move} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/60 py-2 text-sm">
                <span>Après <b>{g.before.map((m, i) => `${moveNumber(i, i === 0)}${frSan(m)}`).join(" ") || "le début"}</b>, ton adversaire a joué <b>{frSan(g.move)}</b>, un coup sérieux que le cours ne traite pas encore ({g.count} fois)</span>
                <button type="button" onClick={() => { setTab("cours"); setChapter(null); setPath(g.path); }} className="text-xs font-semibold text-neon hover:underline">Voir dans le cours →</button>
              </div>
            ))}
          </section>
        )}

        {tab === "rejouer" && !drillOn && (
          <section className="panel flex flex-col gap-3 p-4 sm:p-5">
            {docReady && mist.due.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/50 bg-danger/10 p-3">
                <span className="text-2xl" aria-hidden>✗</span>
                <span className="min-w-0 flex-1 text-sm"><b className="text-danger">{mist.due.length} erreur{mist.due.length > 1 ? "s" : ""} à revoir</b> — les positions où tu t&apos;es trompé{personal ? "" : " (à l'entraînement ou dans tes parties)"}. Corrige-les d&apos;abord pour qu&apos;elles ne reviennent plus.</span>
                <button type="button" onClick={() => { setTab("erreurs"); setMistOn(mist.due); }} className="rounded-lg bg-danger/20 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/30">Revoir mes erreurs</button>
              </div>
            )}
            <h2 className="font-display text-xl font-semibold">Ta séance du jour</h2>
            {!docReady ? (docError ? (
              <div className="flex flex-col items-start gap-2 text-sm">
                <p className="text-danger">Impossible de charger ta progression pour l'instant. Pour ne rien effacer, l'entraînement attend qu'elle soit chargée.</p>
                <button type="button" onClick={() => loadRep(true)} className="neon-btn rounded-lg px-3 py-1.5 font-semibold">Réessayer</button>
              </div>
            ) : <p className="text-sm text-muted">{waking ? "Le serveur se réveille, ça peut prendre jusqu'à une minute…" : "Chargement de ta progression…"}</p>) : today.due.length + today.fresh.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-2 text-sm">
                  {today.failed > 0 && <span className="rounded-lg bg-danger/10 px-3 py-1.5"><b className="text-danger">{today.failed}</b> ligne{today.failed > 1 ? "s" : ""} ratée{today.failed > 1 ? "s" : ""} à reprendre</span>}
                  {today.due.length - today.failed > 0 && <span className="rounded-lg bg-gold/10 px-3 py-1.5"><b className="text-gold">{today.due.length - today.failed}</b> ligne{today.due.length - today.failed > 1 ? "s" : ""} à revoir</span>}
                  {today.fresh.length > 0 && <span className="rounded-lg bg-neon/10 px-3 py-1.5"><b className="text-neon">{today.fresh.length}</b> nouvelle{today.fresh.length > 1 ? "s" : ""} ligne{today.fresh.length > 1 ? "s" : ""} à découvrir</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => startSession()} className="neon-btn rounded-xl px-6 py-3 text-base font-semibold">{today.due.length ? "Commencer la séance" : "Continuer à apprendre"}</button>
                  {personal && <a href={`/repertoire/test?f=${encodeURIComponent(id.slice(5))}`} className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-muted hover:border-neon/60 hover:text-text" title="Des positions au hasard de ce fichier, à trouver du premier coup">⚡ Test éclair</a>}
                </div>
                {personal && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <span>Lignes travaillées jusqu&apos;au coup :</span>
                    {[15, 20, 25, 30, 0].map((v) => <Chip key={v} on={cap === v} onClick={() => setCap(v)}>{v || "la fin"}</Chip>)}
                    <span className="basis-full sm:basis-auto">Au-delà, ce sont souvent des parties modèles : elles restent dans « Lire ».</span>
                  </div>
                )}
                <p className="text-sm text-muted">Pas de limite : {today.due.length ? "d'abord ce que tu as raté et ce qui est à revoir, puis " : ""}les lignes nouvelles à la suite, à ton rythme. Arrête quand tu veux (✕), tout est gardé. Le site te redemande chaque ligne au bon moment : plus tard si tu la sais, dès demain si tu t&apos;es trompé.</p>
              </>
            ) : (
              <>
                <p className="text-sm"><b className="text-win">Tout est à jour.</b> {today.next ? `Prochaine révision ${dueLabel(today.next)}.` : ""} {lines.length ? `Tu connais les ${lines.length} lignes.` : ""}</p>
                {missed > 0 && <button type="button" onClick={() => { setDrillChapter("erreurs"); setDrillCustom(null); setDrillOn(true); }} className="neon-btn self-start rounded-xl px-5 py-2.5 text-sm font-semibold">Revoir les lignes ratées ({missed})</button>}
              </>
            )}
            {docReady && route.length > 1 && (
              <div className="text-sm">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Ton parcours : les sous-lignes d'abord, la ligne principale ensuite</p>
                <ol className="flex flex-wrap gap-1.5">
                  {route.map((r) => (
                    <li key={r.title} className={`rounded-full border px-2.5 py-1 text-xs ${r.done === r.total ? "border-win/40 text-win" : r.current ? "border-neon/60 bg-neon/10 font-semibold text-neon" : "border-line text-muted"}`}>
                      {r.done === r.total ? "✓ " : r.current ? "▶ " : ""}{r.title} <span className="tabular opacity-70">{r.done}/{r.total}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <details className="rounded-lg border border-line p-3 text-sm">
              <summary className="cursor-pointer font-semibold text-muted">Choisir d'autres lignes</summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Chip on={drillChapter === "all"} onClick={() => setDrillChapter("all")}>Tout ({lines.length})</Chip>
                {missed > 0 && <Chip on={drillChapter === "erreurs"} onClick={() => setDrillChapter("erreurs")}>Lignes ratées ({missed})</Chip>}
                {chaps.map((c) => <Chip key={c.title} on={drillChapter === c.title} onClick={() => setDrillChapter(c.title)}>{c.title} ({c.lines})</Chip>)}
              </div>
              <button type="button" disabled={!docReady} onClick={() => { setDrillCustom(null); setDrillOn(true); }} className="mt-2 rounded-lg border border-neon/50 px-4 py-1.5 text-sm font-semibold text-neon disabled:opacity-50">Rejouer ces lignes ({drillLines.length})</button>
            </details>
          </section>
        )}
        {tab === "erreurs" && mistOn && <MistakeTrainer memos={doc?.memos} key={mistOn.map((m) => m.key).join(",")} items={mistOn} course={course} color={side} update={update} onDone={() => setMistOn(null)} />}
        {tab === "erreurs" && !mistOn && (
          <section className="flex flex-col gap-3">
            <div className="panel flex flex-col gap-3 p-4 sm:p-5">
              <div>
                <h2 className="font-display text-xl font-semibold">Tes erreurs à corriger</h2>
                <p className="mt-1 text-sm text-muted">Les positions où tu t&apos;es trompé{personal ? " à l'entraînement" : ", à l'entraînement ou dans tes parties (quand tu as quitté ton répertoire)"}, comme des exercices de tactique sur tes propres positions : trouve le bon coup. Chacune revient les jours suivants jusqu&apos;à ce que le bon coup soit automatique (maîtrisée après {MISTAKE_MASTERED} réussites d&apos;affilée).</p>
              </div>
              {!docReady ? <p className="text-sm text-muted">{docError ? "Impossible de charger ta progression pour l'instant." : waking ? "Le serveur se réveille, ça peut prendre jusqu'à une minute…" : "Chargement de ta progression…"}</p> : mist.all.length ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <Stat value={mist.due.length} label="à revoir aujourd'hui" tone={mist.due.length ? "text-gold" : undefined} />
                    <Stat value={mist.later.filter((c) => c.streak < MISTAKE_MASTERED).length} label="en cours d'apprentissage" />
                    <Stat value={mist.mastered} label="maîtrisées" tone={mist.mastered ? "text-win" : undefined} />
                  </div>
                  {mist.due.length > 0
                    ? <button type="button" onClick={() => setMistOn(mist.due)} className="neon-btn self-start rounded-xl px-6 py-3 text-base font-semibold">Corriger mes erreurs ({mist.due.length})</button>
                    : <p className="text-sm"><b className="text-win">Rien à revoir aujourd&apos;hui.</b> {mist.later[0] ? `Prochaine erreur à revoir ${dueLabel(mist.later[0].due)}.` : ""}</p>}
                </>
              ) : (
                <p className="text-sm text-muted">Aucune erreur pour l&apos;instant. Chaque coup raté à l&apos;entraînement arrive ici{personal ? "" : ", ainsi que les positions de tes parties où tu as quitté ton répertoire"}.{!personal && !games.length && <> <button type="button" onClick={() => setTab("parties")} className="font-semibold text-neon hover:underline">Connecte tes parties Lichess →</button></>}</p>
              )}
            </div>
            {mist.all.length > 0 && (
              <div className="panel flex flex-col p-4">
                <h3 className="mb-1 font-display font-semibold">Toutes tes erreurs</h3>
                {[...mist.due, ...mist.later].map((m) => {
                  const before = m.before.split(" ").filter(Boolean);
                  const days = Math.ceil((Date.parse(m.due) - Date.now()) / 86_400_000);
                  return (
                    <div key={m.key} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0">
                      <span className="min-w-0">Après <b>{before.map((x, i) => `${moveNumber(i, i === 0)}${frSan(x)}`).join(" ") || "le début"}</b>, {m.played ? <>tu as joué <b className="text-danger">{moveNumber(before.length, true)}{frSan(m.played)}</b> au lieu de</> : "tu avais oublié"} <b className="text-win">{m.expected.map((x) => `${moveNumber(before.length, true)}${frSan(x)}`).join(" ou ")}</b>{m.times > 1 ? ` (${m.times} fois)` : ""} <span className="text-xs text-muted">· {m.src === "drill" ? "à l'entraînement" : "dans tes parties"}</span></span>
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${m.streak >= MISTAKE_MASTERED ? "bg-win/10 text-win" : days <= 0 ? "bg-gold/10 text-gold" : "bg-surface-2 text-muted"}`}>{m.streak >= MISTAKE_MASTERED ? "✓ maîtrisée" : days <= 0 ? "à revoir" : days === 1 ? "demain" : `dans ${days} j`}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
        {tab === "parties" && (
          <CourseGames course={course} games={games} level={lv} lines={lines} serious={new Set(gaps.map((g) => `${g.path.join(".")}|${g.move}`))}
            onShow={(p) => { setTab("cours"); setChapter(null); setPath(p); }}
            onDrill={(ls, title) => { setDrillCustom({ title, lines: ls }); setTab("rejouer"); setDrillOn(true); }}
            onSynced={() => loadRep(false)} onTrain={() => setTab("erreurs")} />
        )}
        {tab === "rejouer" && drillOn && drillCustom && <p className="mb-2 text-sm text-muted"><b className="text-text">{drillCustom.title}</b> · {drillCustom.lines.length} ligne{drillCustom.lines.length > 1 ? "s" : ""}</p>}
        {tab === "rejouer" && drillOn && <LineDrill key={drillCustom?.title ?? drillChapter} lines={drillLines} context={lines} color={side} doc={doc} update={update} onDone={() => { setDrillOn(false); setDrillCustom(null); }} fmt={frSan}
          onReviewErrors={() => { setDrillOn(false); setDrillCustom(null); setTab("erreurs"); setStartErr(true); }}
          afterLine={(l) => {
            const n = models?.lines[l.moves]?.length ?? 0;
            return n ? <button type="button" onClick={() => { setModelFocus(l.moves); setDrillOn(false); setDrillCustom(null); setTab("plans"); window.scrollTo({ top: 0 }); }} className="mt-2 text-left text-sm font-semibold text-neon hover:underline">Voir comment de forts joueurs mènent la suite : {n} partie{n > 1 ? "s" : ""} modèle{n > 1 ? "s" : ""} →</button> : null;
          }} />}

        <p className="mt-6 text-xs text-muted">{course.source}</p>
      </div>
      {leave && (
        <div className="fixed inset-0 z-[110] grid place-items-center bg-ink/70 p-4 backdrop-blur-sm" role="dialog" aria-label="Enregistrer les changements ?">
          <div className="panel flex w-full max-w-md flex-col gap-3 p-5">
            <h2 className="font-display text-lg font-semibold">Enregistrer tes changements ?</h2>
            <p className="text-sm">Tu as modifié « {course.title} » : <b className="text-gold">{[draftCount ? `${draftCount} coup${draftCount > 1 ? "s" : ""} ajouté${draftCount > 1 ? "s" : ""}` : "", editCount ? `${editCount} variante${editCount > 1 ? "s" : ""} promue${editCount > 1 ? "s" : ""} ou supprimée${editCount > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ")}</b>.</p>
            <p className="text-sm text-muted">Enregistré, ton fichier change pour de bon : les nouvelles lignes entrent dans tes révisions, les variantes supprimées en sortent. Sinon, tout revient comme avant.{base?.source?.lichess ? " Attention : ce fichier est connecté à une étude Lichess, ses mises à jour remplaceront tes ajouts." : ""}</p>
            {editMsg && <p className="text-sm text-danger">{editMsg}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={savingDraft} onClick={() => void finishLeave(true)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{savingDraft ? "Enregistrement…" : "Enregistrer"}</button>
              <button type="button" disabled={savingDraft} onClick={() => void finishLeave(false)} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-danger">Ne pas enregistrer</button>
              <button type="button" onClick={() => setLeave(null)} className="ml-auto rounded-lg px-3 py-2 text-sm text-muted hover:text-text">Continuer à jouer</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone?: string }) {
  return <div className="rounded-lg bg-surface-2/60 p-3"><div className={`font-display text-2xl font-semibold tabular ${tone ?? ""}`}>{value}</div><div className="text-xs text-muted">{label}</div></div>;
}
function dueLabel(iso: string): string {
  const days = Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000);
  return days <= 1 ? "demain" : `dans ${days} jours`;
}

function NavBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} onClick={onClick} className="rounded-lg bg-surface-2 py-2 text-muted hover:text-text">{children}</button>;
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>{children}</button>;
}

/**
 * Partie commentée, à la manière d'un livre : la partie se lit d'un trait, et chaque variante s'insère juste après le coup
 * qu'elle remplace (en retrait), avant que la partie ne reprenne.
 */
function GameText({ parent, path, start, current, onPick, root, side, depth }: { parent: CourseNode; path: number[]; start: number; current: number[]; onPick: (p: number[]) => void; root: CourseNode; side: Color; depth: number }) {
  const isCur = (q: number[]) => q.length === current.length && q.every((v, i) => v === current[i]);
  const out: ReactNode[] = [];
  let par = parent, pp = path, idx = start, fresh = true;
  for (let guard = 0; guard < 400; guard++) {
    const node = par.k?.[idx];
    if (!node) break;
    const np = [...pp, idx];
    const key = np.join(".");
    out.push(
      <Fragment key={key}>
        {node.t && depth === 0 && <span className="mt-2 block font-sans text-xs font-bold uppercase tracking-wide text-neon">{node.t}</span>}
        <button type="button" data-current={isCur(np)} onClick={() => onPick(np)}
          className={`rounded px-0.5 font-sans text-[14px] ${depth ? "font-medium" : "font-semibold"} ${isCur(np) ? "bg-neon/20 text-neon" : "hover:bg-surface-2"}`}>
          {moveNumber(np.length - 1, fresh || !!node.t)}{frSan(node.m)}{node.n ?? ""}
        </button>
        {node.s && <span className="ml-0.5 font-sans text-[13px] text-gold" title={SYMBOL_TEXT[node.s]}>{node.s}</span>}
        {node.c && <span className="text-muted"> {node.c}</span>}{" "}
        {node.d && (
          <button type="button" onClick={() => onPick(np)} className="my-2 block w-[min(280px,80%)]" aria-label="Aller à cette position">
            <StaticBoard fen={fenAfter(sansAt(root, np)).fen} orientation={side} arrows={(node.a ?? []).map((u) => ({ uci: u, color: "#f59e0b" }))} marks={node.h ?? []} label={`Diagramme après ${frSan(node.m)}`} />
          </button>
        )}
      </Fragment>,
    );
    fresh = !!node.c || !!node.d;
    // les variantes qui remplacent ce coup, juste après lui
    if (idx === 0 && (par.k?.length ?? 0) > 1) {
      out.push(
        <span key={`${key}-v`} className="my-1 block border-l border-gold/40 pl-3 text-[14px]">
          {par.k!.slice(1).map((_, j) => (
            <span key={j} className="block">
              <GameText parent={par} path={pp} start={j + 1} current={current} onPick={onPick} root={root} side={side} depth={depth + 1} />
            </span>
          ))}
        </span>,
      );
      fresh = true;
    }
    par = node; pp = np; idx = 0;
  }
  return <>{out}</>;
}

/**
 * Notation comme dans ChessBase : tous les coups à la suite, dans un seul texte. La ligne principale est en gras ; chaque
 * variante s'insère juste après le coup qu'elle remplace, entre crochets [ ] (puis parenthèses pour les sous-variantes),
 * et la ligne reprend avec son numéro de coup : 6…g6 [6…e6 7.g4 (7.Fe2 Fe7) 7…Fe7] 7.h3.
 */
function Notation({ parent, path, first, current, onPick, depth, level, root, side }: { parent: CourseNode; path: number[]; first: number; current: number[]; onPick: (p: number[]) => void; depth: number; level: number; root: CourseNode; side: Color }) {
  const isCur = (q: number[]) => q.length === current.length && q.every((v, i) => v === current[i]);
  const out: ReactNode[] = [];
  let par = parent, pp = path, k = visibleKids(parent, level)[first], fresh = true, sep = false;
  for (let guard = 0; k && guard < 600; guard++) {
    const node = k.node;
    const np = [...pp, k.i];
    const key = np.join(".");
    const sibs = visibleKids(par, level);
    // dans les variantes, les commentaires longs sont abrégés : le texte entier s'affiche au-dessus en cliquant le coup
    const note = node.c && depth > 0 && node.c.length > 120 ? `${node.c.slice(0, node.c.lastIndexOf(" ", 110))}…` : node.c;
    out.push(
      <Fragment key={key}>
        {sep ? " " : ""}
        {node.t && <><span className="font-sans text-[12px] font-semibold text-neon">{node.t} :</span>{" "}</>}
        <button type="button" data-current={isCur(np)} onClick={() => onPick(np)}
          className={`rounded-sm px-[1px] font-sans text-[14px] leading-7 ${node.e ? "font-normal italic text-muted" : depth === 0 ? "font-bold" : "font-normal"} ${node.dr && !isCur(np) ? "text-gold underline decoration-dotted underline-offset-4" : ""} ${isCur(np) ? "bg-neon/25 text-neon" : "hover:bg-surface-2"}`}>
          {moveNumber(np.length - 1, fresh || !!node.t)}{frSan(node.m)}{node.n ?? ""}
        </button>
        {node.s && <span className="ml-0.5 font-sans text-[13px] font-semibold text-gold" title={SYMBOL_TEXT[node.s]}>{node.s}</span>}
        {note && <span className="font-serif text-[14.5px] text-[#7fb2e5]" title={note !== node.c ? node.c : undefined}> {note}</span>}
        {node.x && pathVisible(root, node.x, level) && <button type="button" onClick={() => onPick(node.x!)} className="ml-1 font-sans text-xs font-semibold text-neon hover:underline">voir →</button>}
        {node.d && (
          <button type="button" onClick={() => onPick(np)} className="my-2 block w-[min(280px,80%)]" aria-label="Aller à cette position">
            <StaticBoard fen={fenAfter(sansAt(root, np)).fen} orientation={side} arrows={(node.a ?? []).map((u) => ({ uci: u, color: "#f59e0b" }))} marks={node.h ?? []} label={`Diagramme après ${frSan(node.m)}`} />
          </button>
        )}
      </Fragment>,
    );
    sep = true;
    fresh = !!node.c || !!node.d;
    // le coup principal d'un embranchement : ses variantes suivent, puis la ligne reprend avec son numéro de coup
    if (sibs[0]?.i === k.i && sibs.length > 1) {
      const [o, c] = depth === 0 ? ["[", "]"] : ["(", ")"];
      out.push(
        <Fragment key={`${key}-vars`}>
          {sibs.slice(1).map((_, j) => (
            <span key={j} className={depth === 0 ? "text-text" : "text-text/85"}>
              {" "}{o}<Notation parent={par} path={pp} first={j + 1} current={current} onPick={onPick} depth={depth + 1} level={level} root={root} side={side} />{c}
            </span>
          ))}
        </Fragment>,
      );
      fresh = true;
    }
    par = node; pp = np; k = visibleKids(node, level)[0]!;
  }
  return <>{out}</>;
}

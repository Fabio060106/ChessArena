"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import { baseOpening, baseTreePgn, baseTrunk, guessSide, isGenericName, movesText, parseBasePgn, pgnInfo, sameName, sideLabel, splitChapters, BASE_LIMITS } from "../lib/bases";
import { loadOpeningBook, type OpeningBook } from "../lib/openingBook";
import { ClubShareRow } from "./ClubShareRow";
import { fetchStudy, saveBases, saveBasesMerged, syncBase, syncStale } from "../lib/lichessSync";

/** place disponible pour tous les fichiers d'un joueur (le serveur accepte 4 Mo) */
const BASES_SPACE = 4_100_000;
const SIDES = ["w", "b"] as const;

/**
 * Tes fichiers, rangés par couleur : en tête de chaque colonne l'arme de ce camp (passée par la page), puis tes fichiers
 * ChessBase, Lichess ou PGN, un par ligne, avec leur ouverture, leur progression et un seul bouton pour réviser.
 * Un import ne demande rien : le camp et le nom se trouvent tout seuls, et se changent ensuite dans le menu ⋯.
 */
/** Le fichier en PGN (toutes les variantes, annotations comprises), téléchargé dans le navigateur. */
function downloadPgn(b: UserBase) {
  const blob = new Blob([baseTreePgn(b)], { type: "application/x-chess-pgn" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${b.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "repertoire"}.pgn`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function BasesManager({ doc, onChange, progress, adding, setAdding, top, status }: {
  doc: BasesDoc | null;
  onChange: (d: BasesDoc) => void;
  progress: (id: string) => { learned: number; due: number; mistakes?: number };
  /** panneau d'import ouvert (éventuellement depuis la colonne d'un camp) */
  adding: Color | boolean;
  setAdding: (v: Color | boolean) => void;
  /** en tête de chaque colonne : l'arme de ce camp */
  top?: (side: Color) => ReactNode;
  /** message quand les fichiers ne sont pas encore là (serveur qui se réveille, erreur) */
  status?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone?: "ok" | "err"; open?: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [connectFor, setConnectFor] = useState<string | null>(null);
  const [connectUrl, setConnectUrl] = useState("");
  const [syncing, setSyncing] = useState<string | null>(null);
  const [lichessUrl, setLichessUrl] = useState("");
  const [paste, setPaste] = useState("");
  const [drag, setDrag] = useState(false);
  // les fichiers qui viennent d'être importés sont mis en avant
  const [fresh, setFresh] = useState<string[]>([]);
  // le livre d'ouvertures sert à reconnaître chaque fichier (« Défense sicilienne : variante Najdorf · 6.Df3 »)
  const [book, setBook] = useState<OpeningBook | null>(null);
  useEffect(() => { void loadOpeningBook().then(setBook); }, []);

  const save = async (next: BasesDoc) => {
    setBusy(true);
    const r = await saveBasesMerged(next, doc, () => setNote({ text: "Le serveur se réveille, enregistrement en cours (jusqu'à une minute)…" }));
    setBusy(false);
    if (!r.ok) { setNote({ tone: "err", text: r.status === 413 ? "Plus assez de place : supprime un fichier ou importe moins de lignes." : "Enregistrement impossible pour l'instant. Garde ton fichier et réessaie." }); return false; }
    onChange(r.saved); return true;
  };
  /** le nom d'un fichier importé : le sien s'il dit quelque chose, sinon l'ouverture reconnue */
  const nameFor = (raw: string | null | undefined, lines: string[], side: Color) => {
    const nm = (raw ?? "").trim();
    if (nm && !isGenericName(nm)) return nm.slice(0, 60);
    return baseOpening(lines, book, side).label ?? (nm || `Base ${sideLabel(side)}`);
  };

  // les fichiers connectés à une étude Lichess se remettent à jour tout seuls (au plus toutes les 30 minutes)
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!doc || autoSynced.current) return;
    autoSynced.current = true;
    void syncStale(doc).then(async (r) => { if (!r) return; const saved = await saveBases(r.doc, doc); if (saved) { onChange(saved); if (r.summary) setNote({ text: r.summary }); } });
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const syncNow = async (b: UserBase) => {
    if (!doc) return;
    setSyncing(b.id);
    const r = await syncBase(b);
    setSyncing(null);
    if ("error" in r) { setNote({ tone: "err", text: r.error }); return; }
    const next: BasesDoc = { v: 1, bases: doc.bases.map((x) => (x.id === b.id ? r.base : x)) };
    const saved = await saveBases(next, doc);
    if (saved) { onChange(saved); setConnectFor(null); setNote({ text: r.added || r.removed ? `${b.name} : ${r.added} ligne${r.added > 1 ? "s" : ""} ajoutée${r.added > 1 ? "s" : ""}, ${r.removed} retirée${r.removed > 1 ? "s" : ""}. Ta progression sur les autres lignes est gardée.` : `${b.name} est à jour.` }); }
  };

  /**
   * Import : chaque source devient un fichier (une base de chapitres, un fichier par chapitre), camp et nom trouvés
   * tout seuls. Un chapitre qui correspond à un fichier déjà importé (même nom, ou même ouverture du même camp) le met à
   * jour au lieu d'en créer un double : la progression est gardée sur les lignes qui n'ont pas changé.
   */
  const importAll = async (items: Array<{ name: string; read: () => Promise<string>; linked?: string }>) => {
    if (!doc || !items.length) return;
    setBusy(true);
    const made: UserBase[] = [];
    const updated: Array<{ base: UserBase; added: number; removed: number }> = [];
    const skipped: string[] = [];
    let bases = [...doc.bases];
    let size = JSON.stringify(doc).length;
    for (const [n, it] of items.entries()) {
      setNote({ text: `Lecture… ${items.length > 1 ? `${n + 1}/${items.length} : ` : ""}${it.name}` });
      try {
        const raw = await it.read();
        const parts = it.linked ? [{ name: null, pgn: raw }] : splitChapters(raw);
        for (const part of parts) {
          const label = part.name ?? it.name;
          const info = pgnInfo(part.pgn);
          const r = parseBasePgn(part.pgn);
          if (!r.lines.length) { skipped.push(`${label} (aucune ligne jouable depuis la position de départ)`); continue; }
          const side = info.side ?? guessSide(r.lines);
          const lines = r.lines.map((l) => l.join(" "));
          const notes = Object.keys(r.notes).length ? r.notes : undefined;
          const trunk = baseTrunk(lines).join(" ");
          const prev = it.linked ? undefined : bases.find((x) => !x.source && x.side === side && !made.some((m) => m.id === x.id) && !updated.some((u) => u.base.id === x.id)
            && ((part.name && sameName(x.name, part.name)) || (trunk.split(" ").length >= 6 && baseTrunk(x.lines).join(" ") === trunk)));
          if (prev) {
            const next: UserBase = { ...prev, lines, ...(notes ? { notes } : {}) };
            if (!notes) delete next.notes;
            const old = new Set(prev.lines);
            const added = lines.filter((l) => !old.has(l)).length, removed = prev.lines.filter((l) => !lines.includes(l)).length;
            size += JSON.stringify(next).length - JSON.stringify(prev).length;
            if (size > BASES_SPACE) { skipped.push(`${label} (plus de place)`); size -= JSON.stringify(next).length - JSON.stringify(prev).length; continue; }
            bases = bases.map((x) => (x.id === prev.id ? next : x));
            updated.push({ base: next, added, removed });
            continue;
          }
          const b: UserBase = {
            id: Math.random().toString(36).slice(2, 10), name: nameFor(info.name ?? label, lines, side), side, lines, createdAt: new Date().toISOString(),
            ...(notes ? { notes } : {}), ...(it.linked ? { source: { lichess: it.linked, syncedAt: new Date().toISOString() } } : {}),
          };
          const add = JSON.stringify(b).length + 1;
          if (size + add > BASES_SPACE) { skipped.push(`${label} (plus de place)`); continue; }
          size += add; made.push(b); bases = [...bases, b];
        }
      } catch (e) {
        skipped.push(`${it.name} (${(e as Error).message})`);
      }
    }
    setBusy(false);
    if (!made.length && !updated.length) { setNote({ tone: "err", text: `Rien d'importé. ${skipped.join(" · ")}` }); return; }
    if (await save({ v: 1, bases })) {
      setFresh([...made, ...updated.map((u) => u.base)].map((b) => b.id)); setAdding(false); setLichessUrl(""); setPaste("");
      const plural = (k: number, w: string) => `${k} ${w}${k > 1 ? "s" : ""}`;
      const texts: string[] = [];
      if (made.length) texts.push(`${made.length > 1 ? `${made.length} nouveaux fichiers` : "Nouveau fichier"} : ${made.map((b) => `« ${b.name} » (${sideLabel(b.side)}, ${plural(b.lines.length, "ligne")})`).join(", ")}`);
      if (updated.length) texts.push(`${updated.length > 1 ? `${updated.length} fichiers mis à jour` : "Fichier mis à jour"} : ${updated.map((u) => `« ${u.base.name} » (${plural(u.base.lines.length, "ligne")}${u.added || u.removed ? ` dont ${plural(u.added, "nouvelle")}, ${plural(u.removed, "retirée")}` : ", rien n'a changé"})`).join(", ")} — ta progression est gardée sur les lignes inchangées`);
      const one = made.length + updated.length === 1 ? (made[0] ?? updated[0]!.base).id : undefined;
      setNote({ tone: "ok", open: one, text: `${texts.join(". ")}.${skipped.length ? ` Pas importé : ${skipped.join(" · ")}.` : ""}` });
    }
  };
  const onFiles = async (list: FileList | File[] | null) => {
    const all = Array.from(list ?? []);
    if (!all.length) return;
    const baseName = (n: string) => n.replace(/\.(pgn|cbv|cbh|cbg|cbp|cbt)$/i, "");
    const { isChessbaseName, readChessbase } = await import("../lib/chessbase");
    // une base ChessBase en plusieurs morceaux (.cbh, .cbg, .cbp, .cbt du même nom) forme un seul fichier
    const groups = new Map<string, File[]>();
    for (const f of all) {
      const k = /\.(cbh|cbg|cbp|cbt)$/i.test(f.name) ? `cb:${baseName(f.name).toLowerCase()}` : `f:${f.name}`;
      groups.set(k, [...(groups.get(k) ?? []), f]);
    }
    await importAll([...groups.values()].map((files) => {
      const main = files.find((f) => /\.(cbv|cbh|pgn)$/i.test(f.name)) ?? files[0]!;
      return {
        name: baseName(main.name),
        read: async () => {
          if (!files.some((f) => isChessbaseName(f.name))) return main.text();
          const data = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
          const r = readChessbase(data, BASE_LIMITS.lines, BASE_LIMITS.plies);
          if (!r.games) throw new Error("aucune partie lisible");
          return r.pgn;
        },
      };
    }));
  };
  const fromLichess = async () => {
    const url = lichessUrl.trim();
    if (!url) return;
    await importAll([{ name: "Étude Lichess", linked: url, read: async () => { const r = await fetchStudy(url); if ("error" in r) throw new Error(r.error); return r.pgn; } }]);
  };

  const open = adding !== false;
  const panel = useRef<HTMLElement | null>(null);
  useEffect(() => { if (open) panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [open, adding]);
  const bases = doc?.bases ?? [];
  const rename = (id: string, raw: string) => {
    const nm = raw.trim();
    if (!nm) return;
    void save({ v: 1, bases: bases.map((x) => (x.id === id ? { ...x, name: nm.slice(0, 60) } : x)) }).then((ok) => ok && setRenaming(null));
  };
  const setSide = (b: UserBase, side: Color) => void save({ v: 1, bases: bases.map((x) => (x.id === b.id ? { ...x, side } : x)) });

  const row = (b: UserBase) => {
    const pr = progress(b.id);
    const learned = Math.min(pr.learned, b.lines.length);
    const pct = b.lines.length ? Math.round((learned / b.lines.length) * 100) : 0;
    const op = baseOpening(b.lines, book, b.side);
    const title = isGenericName(b.name) && op.label ? op.label : b.name;
    const sub = op.label && op.label !== title ? op.label : op.trunk.length ? movesText(op.trunk) : null;
    const href = `/repertoire/cours/base-${b.id}#seance`;
    const isNew = fresh.includes(b.id);
    const menu = menuFor === b.id;
    return (
      <li key={b.id} className={`relative rounded-xl border bg-surface-2/40 transition hover:border-neon/60 ${isNew ? "border-neon/70 shadow-[0_0_0_1px_rgba(34,211,238,.35)]" : "border-line"}`}>
        <div className="flex items-center gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            {/* toute la ligne ouvre la séance : un fichier se rejoue à tout moment */}
            {renaming?.id === b.id ? (
              // renommer directement sur la carte : Entrée pour garder, Échap pour annuler
              <form className="relative z-10 flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); rename(b.id, renaming.name); }}>
                <input autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: b.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setRenaming(null); }} onFocus={(e) => e.currentTarget.select()}
                  maxLength={60} aria-label="Nouveau nom du fichier" className="min-w-0 flex-1 rounded-md border border-neon/60 bg-surface-2 px-2 py-1 text-sm font-semibold" />
                <button type="submit" disabled={!renaming.name.trim() || busy} aria-label="Garder ce nom" className="rounded-md bg-neon/15 px-2 py-1 text-sm font-semibold text-neon disabled:opacity-50">✓</button>
                <button type="button" onClick={() => setRenaming(null)} aria-label="Annuler" className="rounded-md px-1.5 py-1 text-sm text-muted hover:text-text">✕</button>
              </form>
            ) : (
              <div className="flex items-baseline gap-2">
                <a href={href} className="flex min-w-0 items-baseline gap-2 font-semibold leading-snug after:absolute after:inset-0 after:content-['']">
                  <span className="line-clamp-2 sm:truncate">{title}</span>
                </a>
                <button type="button" onClick={() => { setRenaming({ id: b.id, name: title }); setMenuFor(null); }} aria-label={`Renommer ${title}`} title="Renommer"
                  className="relative z-10 shrink-0 rounded px-1 text-sm leading-none text-muted hover:bg-surface-2 hover:text-neon">✎</button>
                {isNew && <span className="shrink-0 rounded-full bg-neon/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-neon">Nouveau</span>}
                {b.source?.lichess && <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-px text-[10px] font-semibold text-muted" title={`Connecté à une étude Lichess · à jour ${ago(b.source.syncedAt)}`}>Lichess</span>}
              </div>
            )}
            {sub && <p className="truncate text-xs text-muted" title={movesText(op.trunk)}>{sub}</p>}
            <div className="mt-1.5 flex items-center gap-2 text-xs">
              <span className="h-1 w-20 shrink-0 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Lignes apprises"><span className="block h-full rounded-full bg-win" style={{ width: `${pct}%` }} /></span>
              <span className="tabular text-muted">{learned}/{b.lines.length}</span>
              {pr.due > 0 ? <b className="text-gold">{pr.due} à revoir</b> : learned === b.lines.length && learned > 0 ? <span className="text-win">tout est su ✓</span> : null}
              {(pr.mistakes ?? 0) > 0 && <a href={`/repertoire/cours/base-${b.id}#erreurs`} className="relative z-10 rounded-full bg-danger/15 px-2 py-px font-bold text-danger hover:bg-danger/25" title="Les positions où tu t'es trompé : à revoir">✗ {pr.mistakes} erreur{pr.mistakes! > 1 ? "s" : ""}</a>}
            </div>
          </div>
          <a href={href} className={`relative z-10 shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${pr.due ? "neon-btn" : "border border-neon/50 text-neon hover:bg-neon/10"}`}>{pr.due ? "Réviser" : learned ? "Continuer" : "Commencer"}</a>
          <button type="button" onClick={() => { setMenuFor(menu ? null : b.id); setConfirmDel(null); setConnectFor(null); setRenaming(null); }} aria-expanded={menu} aria-label={`Options de ${title}`} className="relative z-10 shrink-0 rounded-md px-1.5 py-1 text-base leading-none text-muted hover:bg-surface-2 hover:text-text">⋯</button>
        </div>
        {menu && (
          <div className="relative z-10 flex flex-col gap-2.5 border-t border-line px-3 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <a href={`/repertoire/cours/base-${b.id}`} className="font-semibold text-neon hover:underline">Lire les lignes</a>
              <span className="flex items-center gap-1.5">
                <span className="text-muted">Je joue :</span>
                {SIDES.map((c) => <button key={c} type="button" aria-pressed={b.side === c} onClick={() => b.side !== c && setSide(b, c)} className={`rounded-md border px-2 py-0.5 font-semibold ${b.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>les {sideLabel(c)}</button>)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <button type="button" onClick={() => { setRenaming({ id: b.id, name: title }); setMenuFor(null); }} className="text-muted hover:text-text hover:underline">Renommer</button>
              <button type="button" onClick={() => downloadPgn(b)} className="text-muted hover:text-text hover:underline" title="Toutes les variantes et tes annotations, à ouvrir dans ChessBase ou Lichess">Télécharger en PGN (ChessBase)</button>
            </div>
            <ClubShareRow base={b} onChange={(clubs) => void save({ v: 1, bases: bases.map((x) => { if (x.id !== b.id) return x; const { clubs: _c, ...rest } = x; return clubs.length ? { ...rest, clubs } : rest; }) })} />
            {b.fromClub && <p className="text-muted">Fichier du club <a href={`/club/${b.fromClub.slug}`} className="text-neon hover:underline">{b.fromClub.slug}</a>, partagé par {b.fromClub.by} : mets-le à jour depuis la page du club.</p>}
            {b.source?.lichess ? (
              <div className="flex flex-wrap items-center gap-2 text-muted">
                <span>Connecté à <a href={b.source.lichess.startsWith("http") ? b.source.lichess : `https://${b.source.lichess}`} target="_blank" rel="noreferrer" className="text-neon hover:underline">son étude Lichess</a> (à jour {ago(b.source.syncedAt)}) : les changements arrivent tout seuls.</span>
                <button type="button" disabled={syncing === b.id} onClick={() => void syncNow(b)} className="rounded-md border border-line px-2 py-0.5 hover:text-text disabled:opacity-50">{syncing === b.id ? "Mise à jour…" : "Mettre à jour"}</button>
                <button type="button" onClick={() => void save({ v: 1, bases: bases.map((x) => { if (x.id !== b.id) return x; const { source: _s, ...rest } = x; return rest; }) })} className="hover:text-text hover:underline">Déconnecter</button>
              </div>
            ) : connectFor === b.id ? (
              <div className="flex flex-wrap items-center gap-2 text-muted">
                <input value={connectUrl} onChange={(e) => setConnectUrl(e.target.value)} placeholder="lichess.org/study/…" aria-label={`Étude Lichess à connecter à ${title}`} className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs" />
                <button type="button" disabled={syncing === b.id || !connectUrl.trim()} onClick={() => void syncNow({ ...b, source: { lichess: connectUrl.trim(), syncedAt: "" } })} className="rounded-md border border-neon/50 px-2 py-0.5 font-semibold text-neon disabled:opacity-50">{syncing === b.id ? "Connexion…" : "Connecter"}</button>
                <span className="basis-full">Les lignes seront remplacées par celles de l&apos;étude (publique). Ta progression est gardée sur les lignes communes.</span>
              </div>
            ) : (
              <button type="button" onClick={() => { setConnectFor(b.id); setConnectUrl(""); }} className="self-start text-muted hover:text-text hover:underline">Connecter à une étude Lichess</button>
            )}
            <button type="button" onClick={() => (confirmDel === b.id ? void save({ v: 1, bases: bases.filter((x) => x.id !== b.id) }) : setConfirmDel(b.id))} className={`self-start rounded-md border px-2 py-0.5 ${confirmDel === b.id ? "border-danger/60 text-danger" : "border-line text-muted hover:text-danger"}`}>{confirmDel === b.id ? "Confirmer : supprimer ce fichier et sa progression" : "Supprimer ce fichier"}</button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {note && (
        <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm ${note.tone === "err" ? "border-danger/50 bg-danger/10" : note.tone === "ok" ? "border-win/40 bg-win/10" : "border-line bg-surface-2/60 text-muted"}`}>
          <span className="min-w-0 flex-1">{note.tone === "ok" ? "✓ " : ""}{note.text}</span>
          {note.open && <a href={`/repertoire/cours/base-${note.open}#seance`} className="neon-btn rounded-lg px-3 py-1 text-sm font-semibold">S&apos;entraîner maintenant</a>}
          {!busy && <button type="button" onClick={() => setNote(null)} aria-label="Fermer le message" className="text-muted hover:text-text">×</button>}
        </div>
      )}

      {open && (
        <section ref={panel} aria-label="Importer un fichier"
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void onFiles(e.dataTransfer.files); }}
          className={`panel flex flex-col gap-3 p-4 sm:p-5 ${drag ? "border-neon/70 bg-neon/5" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold">Importer un fichier</h3>
              <p className="text-[13px] text-muted">ChessBase (.cbv, ou .cbh avec .cbg), PGN ou étude Lichess. Toutes les variantes sont gardées ; le camp et le nom se trouvent tout seuls, et le fichier se range dans la bonne colonne.</p>
            </div>
            <button type="button" onClick={() => setAdding(false)} aria-label="Fermer" className="rounded-md px-2 text-xl leading-none text-muted hover:text-text">×</button>
          </div>
          <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${drag ? "border-neon text-neon" : "border-line text-muted hover:border-neon/60 hover:text-text"}`}>
            <span className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">{busy ? "Import en cours…" : "Choisir des fichiers"}</span>
            <span className="text-xs">ou dépose-les ici · plusieurs d&apos;un coup</span>
            <input type="file" multiple disabled={busy} accept=".pgn,.cbv,.cbh,.cbg,.cbp,.cbt,text/plain" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} className="sr-only" />
          </label>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void fromLichess(); }}>
            <input value={lichessUrl} onChange={(e) => setLichessUrl(e.target.value)} placeholder="Lien d'une étude Lichess (lichess.org/study/…)" aria-label="Lien d'une étude Lichess"
              className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" />
            <button type="submit" disabled={busy || !lichessUrl.trim()} className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon disabled:opacity-50">Importer l&apos;étude</button>
          </form>
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted">Coller un PGN</summary>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={3} placeholder="Colle le PGN ici" className="mt-2 w-full rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs" aria-label="PGN" />
            <button type="button" disabled={busy || !paste.trim()} onClick={() => void importAll([{ name: "PGN collé", read: async () => paste }])} className="mt-1 rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon disabled:opacity-50">Importer ce PGN</button>
          </details>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {SIDES.map((side) => {
          const mine = bases.filter((b) => b.side === side);
          return (
            <section key={side} aria-label={`Avec les ${sideLabel(side)}`} className="flex min-w-0 flex-col gap-3">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
                <span className={`inline-block size-4 rounded-[4px] border border-line ${side === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} aria-hidden />
                Avec les {sideLabel(side)}
              </h2>
              {top?.(side)}
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Tes fichiers {doc ? `(${mine.length})` : ""}</h3>
                </div>
                {!doc ? <p className="rounded-xl border border-line px-3 py-3 text-sm text-muted">{status ?? "Chargement de tes fichiers…"}</p> : (
                  <ul className="flex flex-col gap-2">
                    {mine.map(row)}
                    <li>
                      <button type="button" onClick={() => setAdding(side)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm text-muted transition hover:border-neon/60 hover:text-neon">
                        <span className="text-lg leading-none">+</span> {mine.length ? "Ajouter un fichier" : `Importer ta prépa ${side === "w" ? "blanche" : "noire"}`} <span className="text-xs">(ChessBase, Lichess, PGN)</span>
                      </button>
                    </li>
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {bases.length > 0 && <p className="text-xs text-muted">Espace utilisé : {Math.max(1, Math.round((JSON.stringify(doc).length / BASES_SPACE) * 100))} % · jusqu&apos;à {BASE_LIMITS.lines} lignes de {BASE_LIMITS.plies} demi-coups par fichier.</p>}
    </div>
  );
}

function ago(iso: string): string {
  const min = Math.round((Date.now() - (Date.parse(iso) || 0)) / 60_000);
  if (min < 2) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} jours`;
}

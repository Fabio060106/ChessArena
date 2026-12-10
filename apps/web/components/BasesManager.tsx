"use client";
import { useEffect, useRef, useState } from "react";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import { baseOpening, guessSide, isGenericName, movesText, parseBasePgn, pgnInfo, sideLabel, BASE_LIMITS } from "../lib/bases";
import { loadOpeningBook, type OpeningBook } from "../lib/openingBook";
import { fetchStudy, saveBases, syncBase, syncStale } from "../lib/lichessSync";
import { putJson } from "../lib/fetchRetry";

/** place disponible pour tous les fichiers d'un joueur (le serveur accepte 4 Mo) */
const BASES_SPACE = 4_100_000;

/**
 * Tes fichiers : ta prépa ChessBase (.cbv, .cbh + .cbg) ou PGN, lue telle quelle. Seuls les coups et les variantes
 * comptent : le site te les fait rejouer, toutes, en répétition espacée.
 */
export function BasesManager({ doc, onChange, progress }: { doc: BasesDoc | null; onChange: (d: BasesDoc) => void; progress: (id: string) => { learned: number; due: number } }) {
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; side: Color; pgn: string }>({ name: "", side: "w", pgn: "" });
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // le livre d'ouvertures sert à reconnaître chaque fichier (« Défense sicilienne : variante Najdorf · 6.Df3 »)
  const [book, setBook] = useState<OpeningBook | null>(null);
  useEffect(() => { void loadOpeningBook().then(setBook); }, []);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  /** le nom à donner à un fichier importé : le sien s'il dit quelque chose, sinon l'ouverture reconnue */
  const nameFor = (raw: string | null | undefined, lines: string[], side: Color) => {
    const nm = (raw ?? "").trim();
    if (nm && !isGenericName(nm)) return nm.slice(0, 60);
    return baseOpening(lines, book, side).label ?? (nm || `Base ${sideLabel(side)}`);
  };
  const save = async (next: BasesDoc) => {
    setBusy(true); setErr(null);
    const r = await putJson("/api/bases", next, () => setErr("Le serveur se réveille, enregistrement en cours (jusqu'à une minute)…"));
    setBusy(false);
    if (!r.ok) { setErr(r.status === 413 ? "Bases trop volumineuses : supprime une base ou importe moins de lignes." : "Enregistrement impossible pour l'instant. Garde ton fichier PGN et réessaie."); return false; }
    onChange(next); return true;
  };
  const create = async () => {
    const { lines, notes, errors, games } = parseBasePgn(form.pgn);
    if (!lines.length) { setErr("Aucune ligne lisible dans ce PGN (position de départ standard requise)."); return; }
    const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: nameFor(form.name, lines.map((l) => l.join(" ")), form.side), side: form.side, lines: lines.map((l) => l.join(" ")), createdAt: new Date().toISOString(), ...(Object.keys(notes).length ? { notes } : {}), ...(linked ? { source: { lichess: linked, syncedAt: new Date().toISOString() } } : {}) };
    if (await save({ v: 1, bases: [...(doc?.bases ?? []), b] })) {
      setForm({ name: "", side: form.side, pgn: "" });
      setErr(`Fichier importé : ${lines.length} ligne${lines.length > 1 ? "s" : ""} tirée${lines.length > 1 ? "s" : ""} de ${games} partie${games > 1 ? "s" : ""}${errors ? ` (${errors} variante${errors > 1 ? "s" : ""} illisible${errors > 1 ? "s" : ""} ignorée${errors > 1 ? "s" : ""})` : ""}.`);
      // on passe directement à l'entraînement : chaque ligne nouvelle se lit une fois, puis se rejoue de mémoire
      window.location.href = `/repertoire/cours/base-${b.id}#seance`;
    }
  };
  // le camp se devine tout seul : l'en-tête Orientation d'une étude Lichess s'il existe, sinon le camp qui a un seul
  // coup prévu là où l'adversaire a toutes les variantes
  const detect = (pgn: string): Color | null => { const info = pgnInfo(pgn); if (info.side) return info.side; const ls = parseBasePgn(pgn).lines; return ls.length > 1 ? guessSide(ls) : null; };
  const loadPgn = (t: string, fallbackName: string, source = "Fichier lu") => {
    const info = pgnInfo(t);
    const r = parseBasePgn(t);
    const side = info.side ?? (r.lines.length > 1 ? guessSide(r.lines) : null);
    setForm((x) => ({ ...x, pgn: t, name: x.name || info.name || fallbackName, side: side ?? x.side }));
    if (!r.lines.length) { setErr(`${source}, mais aucune ligne jouable depuis la position de départ n'y a été trouvée.`); return; }
    setErr(`${source} : ${r.lines.length} ligne${r.lines.length > 1 ? "s" : ""}${r.games > 1 ? ` dans ${r.games} chapitres ou parties` : ""}.${info.fromPosition ? ` ${info.fromPosition} chapitre${info.fromPosition > 1 ? "s partent" : " part"} d'une position particulière et ${info.fromPosition > 1 ? "sont ignorés" : "est ignoré"}.` : ""}${side ? ` Camp détecté : tu joues les ${sideLabel(side)} (change-le si besoin).` : ""} Clique sur « Importer et s'entraîner ».`);
  };
  const [lichessUrl, setLichessUrl] = useState("");
  // le lien de l'étude dont vient le PGN en cours : la base créée restera connectée à cette étude
  const [linked, setLinked] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [connectFor, setConnectFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // les fichiers qui viennent d'être importés sont mis en avant
  const [fresh, setFresh] = useState<string[]>([]);
  const [connectUrl, setConnectUrl] = useState("");
  // les bases connectées se remettent à jour toutes seules quand on ouvre la page (au plus toutes les 30 minutes)
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!doc || autoSynced.current) return;
    autoSynced.current = true;
    void syncStale(doc).then(async (r) => { if (r && (await saveBases(r.doc))) { onChange(r.doc); if (r.summary) setSyncMsg(r.summary); } });
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const syncNow = async (b: UserBase) => {
    if (!doc) return;
    setSyncing(b.id); setSyncMsg(null);
    const r = await syncBase(b);
    setSyncing(null);
    if ("error" in r) { setSyncMsg(r.error); return; }
    const next: BasesDoc = { v: 1, bases: doc.bases.map((x) => (x.id === b.id ? r.base : x)) };
    if (await saveBases(next)) { onChange(next); setSyncMsg(r.added || r.removed ? `${b.name} : ${r.added} ligne${r.added > 1 ? "s" : ""} ajoutée${r.added > 1 ? "s" : ""}, ${r.removed} retirée${r.removed > 1 ? "s" : ""}. Ta progression sur les autres lignes est gardée.` : `${b.name} est déjà à jour.`); }
  };
  const fromLichess = async () => {
    const url = lichessUrl.trim();
    if (!url) return;
    setBusy(true); setErr("Lecture de l'étude Lichess…");
    try {
      const r = await fetchStudy(url);
      if ("error" in r) { setErr(r.error); return; }
      loadPgn(r.pgn, "Étude Lichess", "Étude Lichess lue");
      setLinked(url);
    } catch {
      setErr("Impossible de joindre Lichess. Réessaie, ou télécharge le PGN de l'étude et importe le fichier.");
    } finally {
      setBusy(false);
    }
  };
  /** Import groupé : chaque fichier devient une base, camp détecté pour chacun, un seul enregistrement à la fin. */
  const importMany = async (groups: File[][], readChessbase: typeof import("../lib/chessbase").readChessbase, isChessbaseName: (n: string) => boolean) => {
    if (!doc) return;
    setBusy(true);
    const made: UserBase[] = [];
    const skipped: string[] = [];
    let size = JSON.stringify(doc).length;
    let full = false;
    for (const [n, files] of groups.entries()) {
      const main = files.find((f) => /\.(cbv|cbh|pgn)$/i.test(f.name)) ?? files[0]!;
      const name = main.name.replace(/\.(pgn|cbv|cbh|cbg|cbp|cbt)$/i, "");
      setErr(`Lecture des fichiers… ${n + 1}/${groups.length} : ${name}`);
      try {
        let pgn: string;
        if (files.some((f) => isChessbaseName(f.name))) {
          const data = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
          pgn = readChessbase(data, BASE_LIMITS.lines, BASE_LIMITS.plies).pgn;
        } else pgn = await main.text();
        const info = pgnInfo(pgn);
        const r = parseBasePgn(pgn);
        if (!r.lines.length) { skipped.push(`${name} (aucune ligne lisible)`); continue; }
        const side = info.side ?? guessSide(r.lines);
        const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: nameFor(info.name ?? name, r.lines.map((l) => l.join(" ")), side), side, lines: r.lines.map((l) => l.join(" ")), createdAt: new Date().toISOString(), ...(Object.keys(r.notes).length ? { notes: r.notes } : {}) };
        const add = JSON.stringify(b).length + 1;
        if (full || size + add > BASES_SPACE) { full = true; skipped.push(`${name} (plus de place)`); continue; }
        size += add;
        made.push(b);
      } catch (e) {
        skipped.push(`${name} (${(e as Error).message})`);
      }
    }
    setBusy(false);
    if (!made.length) { setErr(`Aucun fichier importé. ${skipped.join(" · ")}`); return; }
    if (await save({ v: 1, bases: [...doc.bases, ...made] })) {
      setFresh(made.map((b) => b.id)); setAdding(false); setPicked(null);
      setErr(`${made.length} fichier${made.length > 1 ? "s" : ""} importé${made.length > 1 ? "s" : ""} : ${made.map((b) => `${b.name} (${sideLabel(b.side)}, ${b.lines.length} ligne${b.lines.length > 1 ? "s" : ""})`).join(" · ")}.${skipped.length ? ` Pas importé${skipped.length > 1 ? "s" : ""} : ${skipped.join(" · ")}.` : ""} Vérifie le camp de chacun, puis lance « Séance du jour ».`);
    }
  };
  const onFile = async (list: FileList | null) => {
    const all = Array.from(list ?? []);
    if (!all.length) return;
    const baseName = (n: string) => n.replace(/\.(pgn|cbv|cbh|cbg|cbp|cbt)$/i, "");
    const { isChessbaseName, readChessbase } = await import("../lib/chessbase");
    const cb = all.filter((f) => isChessbaseName(f.name));
    setLinked(null);
    // plusieurs fichiers d'un coup : une base par fichier (les .cbh/.cbg/.cbp/.cbt d'une même base vont ensemble)
    const groups = new Map<string, File[]>();
    for (const f of all) {
      const k = /\.(cbh|cbg|cbp|cbt)$/i.test(f.name) ? `cb:${baseName(f.name).toLowerCase()}` : `f:${f.name}`;
      groups.set(k, [...(groups.get(k) ?? []), f]);
    }
    if (groups.size > 1) { await importMany([...groups.values()], readChessbase, isChessbaseName); return; }
    if (!cb.length) {
      const t = await all[0].text();
      loadPgn(t, baseName(all[0].name));
      return;
    }
    setBusy(true); setErr("Lecture du fichier ChessBase…");
    try {
      const files = await Promise.all(cb.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      const r = readChessbase(files, BASE_LIMITS.lines, BASE_LIMITS.plies);
      if (!r.games) { setErr("Aucune partie lisible dans ce fichier ChessBase."); return; }
      const main = cb.find((f) => /\.(cbv|cbh)$/i.test(f.name)) ?? cb[0];
      const side = detect(r.pgn);
      setForm((x) => ({ ...x, pgn: r.pgn, name: x.name || baseName(main.name), side: side ?? x.side }));
      setErr(`Fichier ChessBase lu : ${r.games} partie${r.games > 1 ? "s" : ""}${r.skipped ? ` (${r.skipped} ignorée${r.skipped > 1 ? "s" : ""} : Chess960 ou format non pris en charge)` : ""}.${side ? ` Camp détecté : tu joues les ${sideLabel(side)} (change-le si besoin).` : ""} Clique ensuite sur « Importer et s'entraîner ».`);
    } catch (e) {
      setErr(`${(e as Error).message} Tu peux aussi exporter la base en PGN depuis ChessBase.`);
    } finally {
      setBusy(false);
    }
  };
  if (!doc) return <section className="panel p-3 text-sm text-muted">Chargement de tes fichiers…</section>;
  const showForm = adding || doc.bases.length === 0;
  const setSide = (b: UserBase, side: Color) => void save({ v: 1, bases: doc.bases.map((x) => (x.id === b.id ? { ...x, side } : x)) });
  return (
    <section className="flex flex-col gap-3" aria-label="Tes fichiers">
      {doc.bases.length > 0 && (
        <ul className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {doc.bases.map((b) => {
            const pr = progress(b.id);
            const learned = Math.min(pr.learned, b.lines.length);
            const pct = b.lines.length ? Math.round((learned / b.lines.length) * 100) : 0;
            const href = `/repertoire/cours/base-${b.id}#seance`;
            const op = baseOpening(b.lines, book, b.side);
            const title = isGenericName(b.name) && op.label ? op.label : b.name;
            return (
              <li key={b.id} className={`panel relative flex flex-col gap-2 p-4 transition hover:border-neon/60 ${fresh.includes(b.id) ? "border-neon/70 shadow-[0_0_0_1px_rgba(34,211,238,.35)]" : ""}`}>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span className={`inline-block size-3 rounded-sm border border-line ${b.side === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} aria-hidden />
                  <span>Avec les {sideLabel(b.side)}</span>
                  {b.source?.lichess && <span className="rounded-full bg-surface-2 px-2 py-0.5">Lichess · à jour {ago(b.source.syncedAt)}</span>}
                  {fresh.includes(b.id) && <span className="rounded-full bg-neon/15 px-2 py-0.5 font-semibold text-neon">Nouveau</span>}
                  <button type="button" onClick={() => { setMenuFor(menuFor === b.id ? null : b.id); setConfirmDel(null); setConnectFor(null); }} aria-expanded={menuFor === b.id} aria-label={`Options de ${title}`} className="relative z-10 ml-auto rounded-md px-1.5 text-base leading-none text-muted hover:bg-surface-2 hover:text-text">⋯</button>
                </div>
                {/* toute la carte ouvre la séance : un fichier importé se rejoue à tout moment */}
                <a href={href} className="font-display text-lg font-semibold leading-tight after:absolute after:inset-0 after:content-['']">{title}</a>
                {(op.label && op.label !== title || op.trunk.length > 0) && (
                  <p className="-mt-1 text-xs leading-snug text-muted">
                    {op.label && op.label !== title && <span className="block font-semibold text-gold">{op.label}</span>}
                    {op.trunk.length > 0 && <span className="line-clamp-2" title={movesText(op.trunk)}>{movesText(op.trunk)}</span>}
                  </p>
                )}
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Lignes apprises">
                  <div className="h-full rounded-full bg-win" style={{ width: `${pct}%` }} />
                </div>
                <p className="tabular text-sm text-muted"><b className="text-text">{learned}</b> / {b.lines.length} lignes apprises{pr.due ? <> · <b className="text-gold">{pr.due} à revoir</b></> : learned === b.lines.length ? <> · <span className="text-win">tout est su ✓</span></> : null}</p>
                <div className="relative z-10 mt-auto flex items-center gap-2 pt-1">
                  <a href={href} className="neon-btn rounded-lg px-4 py-1.5 text-sm font-semibold">▶ {learned || pr.due ? "S'entraîner" : "Commencer"}</a>
                  <a href={`/repertoire/cours/base-${b.id}`} className="rounded-lg px-2 py-1.5 text-sm text-neon hover:underline">Lire les lignes</a>
                </div>
                {menuFor === b.id && (
                  <div className="relative z-10 flex flex-col gap-2 border-t border-line pt-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-muted">Je joue :</span>
                      {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={b.side === c} onClick={() => b.side !== c && setSide(b, c)} className={`rounded-lg border px-2 py-1 font-semibold ${b.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>les {sideLabel(c)}</button>)}
                    </div>
                    {renaming?.id === b.id ? (
                      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const nm = renaming.name.trim(); if (nm) void save({ v: 1, bases: doc.bases.map((x) => (x.id === b.id ? { ...x, name: nm.slice(0, 60) } : x)) }).then((ok) => ok && setRenaming(null)); }}>
                        <input autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: b.id, name: e.target.value })} maxLength={60} placeholder="ex. Najdorf 6.Df3" aria-label="Nouveau nom du fichier" className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs" />
                        <button type="submit" disabled={!renaming.name.trim() || busy} className="rounded-lg border border-neon/50 px-2 py-0.5 font-semibold text-neon disabled:opacity-50">Renommer</button>
                        <button type="button" onClick={() => setRenaming(null)} className="text-muted hover:text-text">Annuler</button>
                      </form>
                    ) : (
                      <button type="button" onClick={() => setRenaming({ id: b.id, name: title })} className="self-start text-muted hover:text-text hover:underline">Renommer ce fichier</button>
                    )}
                    {b.source?.lichess ? (
                      <div className="flex flex-wrap items-center gap-2 text-muted">
                        <span>Connecté à <a href={b.source.lichess.startsWith("http") ? b.source.lichess : `https://${b.source.lichess}`} target="_blank" rel="noreferrer" className="text-neon hover:underline">son étude Lichess</a> : les changements arrivent tout seuls.</span>
                        <button type="button" disabled={syncing === b.id} onClick={() => void syncNow(b)} className="rounded-lg border border-line px-2 py-0.5 hover:text-text disabled:opacity-50">{syncing === b.id ? "Mise à jour…" : "Mettre à jour"}</button>
                        <button type="button" onClick={() => void save({ v: 1, bases: doc.bases.map((x) => { if (x.id !== b.id) return x; const { source: _s, ...rest } = x; return rest; }) })} className="hover:text-text hover:underline">Déconnecter</button>
                      </div>
                    ) : connectFor === b.id ? (
                      <div className="flex flex-wrap items-center gap-2 text-muted">
                        <input value={connectUrl} onChange={(e) => setConnectUrl(e.target.value)} placeholder="lichess.org/study/…" aria-label={`Étude Lichess à connecter à ${b.name}`} className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs" />
                        <button type="button" disabled={syncing === b.id || !connectUrl.trim()} onClick={() => void syncNow({ ...b, source: { lichess: connectUrl.trim(), syncedAt: "" } }).then(() => setConnectFor(null))} className="rounded-lg border border-neon/50 px-2 py-0.5 font-semibold text-neon disabled:opacity-50">{syncing === b.id ? "Connexion…" : "Connecter"}</button>
                        <span className="basis-full">Les lignes seront remplacées par celles de l'étude (publique). Ta progression est gardée sur les lignes communes.</span>
                      </div>
                    ) : (
                      <button type="button" onClick={() => { setConnectFor(b.id); setConnectUrl(""); }} className="self-start text-muted hover:text-text hover:underline">Connecter à une étude Lichess</button>
                    )}
                    <button type="button" onClick={() => (confirmDel === b.id ? void save({ v: 1, bases: doc.bases.filter((x) => x.id !== b.id) }) : setConfirmDel(b.id))} className={`self-start rounded-lg border px-2 py-1 ${confirmDel === b.id ? "border-danger/60 text-danger" : "border-line text-muted hover:text-danger"}`}>{confirmDel === b.id ? "Confirmer : supprimer ce fichier et sa progression" : "Supprimer ce fichier"}</button>
                  </div>
                )}
              </li>
            );
          })}
          {!showForm && (
            <li>
              <button type="button" onClick={() => setAdding(true)} className="flex h-full min-h-[140px] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line text-muted transition hover:border-neon/60 hover:text-neon">
                <span className="text-2xl leading-none">+</span>
                <span className="text-sm font-semibold">Ajouter un fichier</span>
                <span className="text-xs">ChessBase, Lichess ou PGN</span>
              </button>
            </li>
          )}
        </ul>
      )}
      {syncMsg && <p role="status" className="text-[13px] text-muted">{syncMsg}</p>}
      {!showForm && err && <p role="status" className="text-[13px]">{err}</p>}
      {showForm && (
        <div className="panel flex flex-col gap-3 p-4" aria-label="Ajouter un fichier">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold">{doc.bases.length ? "Ajouter un fichier" : "Importe ta prépa"}</h3>
              <p className="text-[13px] text-muted">Base ChessBase (.cbv, ou .cbh et .cbg ensemble), étude Lichess ou PGN. Toutes les variantes sont gardées et ton camp est détecté tout seul. Le fichier reste ensuite dans ton compte : tu le rejoues quand tu veux.</p>
            </div>
            {doc.bases.length > 0 && <button type="button" onClick={() => setAdding(false)} aria-label="Fermer" className="rounded-md px-2 text-lg leading-none text-muted hover:text-text">×</button>}
          </div>
          <label className="flex cursor-pointer flex-wrap items-center gap-2 text-xs text-muted">
            <span className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Choisir des fichiers…</span>
            <span>{picked ?? "tu peux en choisir plusieurs d'un coup"}</span>
            <input type="file" multiple accept=".pgn,.cbv,.cbh,.cbg,.cbp,.cbt,text/plain" onChange={(e) => { const fs = Array.from(e.target.files ?? []); setPicked(fs.length ? fs.map((f) => f.name).join(", ") : null); void onFile(e.target.files); }} className="sr-only" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input value={lichessUrl} onChange={(e) => setLichessUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void fromLichess(); }} placeholder="…ou colle le lien d'une étude Lichess (lichess.org/study/…)" aria-label="Lien d'une étude Lichess"
              className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" />
            <button type="button" disabled={busy || !lichessUrl.trim()} onClick={() => void fromLichess()} className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon disabled:opacity-50">Lire l'étude</button>
          </div>
          <details className="text-sm" open={!!form.pgn && !picked && !lichessUrl}>
            <summary className="cursor-pointer text-xs text-muted">…ou colle un PGN</summary>
            <textarea value={form.pgn} onChange={(e) => setForm({ ...form, pgn: e.target.value })} rows={3} placeholder="Colle le PGN ici" className="mt-2 w-full rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs" aria-label="PGN" />
          </details>
          {form.pgn.trim() && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2/60 p-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (ex. Najdorf 6.Df3)" maxLength={60} className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" aria-label="Nom du fichier" />
              <div className="flex gap-1" role="group" aria-label="Je joue">
                {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={form.side === c} onClick={() => setForm({ ...form, side: c })} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${form.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted"}`}>Je joue les {sideLabel(c)}</button>)}
              </div>
              <button type="button" disabled={busy} onClick={() => void create()} className="neon-btn rounded-lg px-4 py-1.5 text-sm font-semibold disabled:opacity-50">Importer et s'entraîner</button>
            </div>
          )}
          {err && <p role="status" className="text-[13px]">{err}</p>}
        </div>
      )}
      {doc.bases.length > 0 && <p className="text-xs text-muted">Espace utilisé : {Math.max(1, Math.round((JSON.stringify(doc).length / BASES_SPACE) * 100))} % · jusqu'à {BASE_LIMITS.lines} lignes de {BASE_LIMITS.plies} demi-coups par fichier.</p>}
    </section>
  );
}

function ago(iso: string): string {
  const min = Math.round((Date.now() - (Date.parse(iso) || 0)) / 60_000);
  if (min < 2) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} jours`;
}

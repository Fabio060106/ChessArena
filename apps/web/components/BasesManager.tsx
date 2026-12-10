"use client";
import { useEffect, useRef, useState } from "react";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import { guessSide, parseBasePgn, pgnInfo, sideLabel, BASE_LIMITS } from "../lib/bases";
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
    const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: form.name.trim() || `Base ${sideLabel(form.side)}`, side: form.side, lines: lines.map((l) => l.join(" ")), createdAt: new Date().toISOString(), ...(Object.keys(notes).length ? { notes } : {}), ...(linked ? { source: { lichess: linked, syncedAt: new Date().toISOString() } } : {}) };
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
        const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: info.name ?? name, side: info.side ?? guessSide(r.lines), lines: r.lines.map((l) => l.join(" ")), createdAt: new Date().toISOString(), ...(Object.keys(r.notes).length ? { notes: r.notes } : {}) };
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
  return (
    <section className="panel flex flex-col gap-3 p-4" aria-label="Tes fichiers">
      {doc.bases.length > 0 && (<>
        <ul className="flex flex-col gap-1">
          {doc.bases.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/60 px-2.5 py-2 text-sm">
              <span className="min-w-0 basis-full font-semibold sm:flex-1 sm:basis-auto">{b.name} <span className="tabular text-xs font-normal text-muted">· {sideLabel(b.side)} · {b.lines.length} lignes · {progress(b.id).learned} apprises{progress(b.id).due ? ` · ${progress(b.id).due} à revoir` : ""}</span></span>
              <a href={`/repertoire/cours/base-${b.id}#seance`} className="neon-btn rounded-lg px-2.5 py-1 text-xs font-semibold">Séance du jour</a>
              <a href={`/repertoire/cours/base-${b.id}`} className="rounded-lg border border-neon/50 px-2.5 py-1 text-xs font-semibold text-neon">Lire</a>
              <button type="button" onClick={() => void save({ v: 1, bases: doc.bases.map((x) => (x.id === b.id ? { ...x, side: x.side === "w" ? "b" : "w" } : x)) })} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-text">Je joue les {sideLabel(b.side === "w" ? "b" : "w")}</button>
              <button type="button" onClick={() => (confirmDel === b.id ? void save({ v: 1, bases: doc.bases.filter((x) => x.id !== b.id) }) : setConfirmDel(b.id))} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-danger">{confirmDel === b.id ? "Confirmer la suppression" : "Supprimer"}</button>
              <span className="flex basis-full flex-wrap items-center gap-2 text-xs text-muted">
                {b.source?.lichess ? (
                  <>
                    <span>Connectée à <a href={b.source.lichess.startsWith("http") ? b.source.lichess : `https://${b.source.lichess}`} target="_blank" rel="noreferrer" className="text-neon hover:underline">son étude Lichess</a> · mise à jour {ago(b.source.syncedAt)} : chaque changement de l'étude arrive ici tout seul.</span>
                    <button type="button" disabled={syncing === b.id} onClick={() => void syncNow(b)} className="rounded-lg border border-line px-2 py-0.5 hover:text-text disabled:opacity-50">{syncing === b.id ? "Mise à jour…" : "Mettre à jour maintenant"}</button>
                    <button type="button" onClick={() => void save({ v: 1, bases: doc.bases.map((x) => { if (x.id !== b.id) return x; const { source: _s, ...rest } = x; return rest; }) })} className="hover:text-text hover:underline">Déconnecter</button>
                  </>
                ) : connectFor === b.id ? (
                  <>
                    <input value={connectUrl} onChange={(e) => setConnectUrl(e.target.value)} placeholder="lichess.org/study/…" aria-label={`Étude Lichess à connecter à ${b.name}`} className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs" />
                    <button type="button" disabled={syncing === b.id || !connectUrl.trim()} onClick={() => void syncNow({ ...b, source: { lichess: connectUrl.trim(), syncedAt: "" } }).then(() => setConnectFor(null))} className="rounded-lg border border-neon/50 px-2 py-0.5 font-semibold text-neon disabled:opacity-50">{syncing === b.id ? "Connexion…" : "Connecter"}</button>
                    <button type="button" onClick={() => setConnectFor(null)} className="hover:text-text">Annuler</button>
                    <span className="basis-full">Les lignes de cette base seront remplacées par celles de l'étude (étude publique). Ta progression est gardée sur les lignes communes.</span>
                  </>
                ) : (
                  <button type="button" onClick={() => { setConnectFor(b.id); setConnectUrl(""); }} className="hover:text-text hover:underline">Connecter à une étude Lichess</button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {syncMsg && <p role="status" className="text-[13px] text-muted">{syncMsg}</p>}
        <p className="text-xs text-muted">Espace utilisé : {Math.max(1, Math.round((JSON.stringify(doc).length / BASES_SPACE) * 100))} % de ton espace de fichiers.</p>
      </>)}
      <p className="text-[13px] text-muted">{doc.bases.length ? "Ajouter un fichier" : "Importe ta prépa telle que tu l'as construite"} : une base ChessBase (.cbv, ou .cbh et .cbg ensemble), une étude Lichess (le lien suffit) ou n'importe quel PGN. Toutes les variantes et sous-variantes sont gardées, et le site te fait rejouer <b>toutes</b> les lignes, pas seulement la principale, en répétition espacée (jusqu'à {BASE_LIMITS.lines} lignes de {BASE_LIMITS.plies} demi-coups). Ton camp est détecté tout seul.</p>
      <div className="flex flex-wrap gap-2">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (ex. Najdorf 6.Df3)" maxLength={60} className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" aria-label="Nom du fichier" />
        <div className="flex gap-1" role="group" aria-label="Je joue">
          {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={form.side === c} onClick={() => setForm({ ...form, side: c })} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${form.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted"}`}>Je joue les {sideLabel(c)}</button>)}
        </div>
      </div>
      <label className="flex cursor-pointer flex-wrap items-center gap-2 text-xs text-muted">
        <span className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon hover:bg-neon/10">Choisir un fichier…</span>
        <span>{picked ?? "ChessBase (.cbv, ou .cbh + .cbg ensemble) ou PGN (Lichess, ChessBase…) : tu peux en choisir plusieurs d'un coup"}</span>
        <input type="file" multiple accept=".pgn,.cbv,.cbh,.cbg,.cbp,.cbt,text/plain" onChange={(e) => { const fs = Array.from(e.target.files ?? []); setPicked(fs.length ? fs.map((f) => f.name).join(", ") : null); void onFile(e.target.files); }} className="sr-only" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input value={lichessUrl} onChange={(e) => setLichessUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void fromLichess(); }} placeholder="…ou colle le lien d'une étude Lichess (lichess.org/study/…)" aria-label="Lien d'une étude Lichess"
          className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" />
        <button type="button" disabled={busy || !lichessUrl.trim()} onClick={() => void fromLichess()} className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon disabled:opacity-50">Lire l'étude</button>
      </div>
      <textarea value={form.pgn} onChange={(e) => setForm({ ...form, pgn: e.target.value })} rows={3} placeholder="…ou colle le PGN ici" className="rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs" aria-label="PGN" />
      <button type="button" disabled={busy || !form.pgn.trim()} onClick={() => void create()} className="neon-btn self-start rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50">Importer et s'entraîner</button>
      {err && <p role="status" className="text-[13px]">{err}</p>}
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

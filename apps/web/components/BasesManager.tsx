"use client";
import { useState } from "react";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import { guessSide, parseBasePgn, pgnInfo, sideLabel, BASE_LIMITS } from "../lib/bases";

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
    const r = await fetch("/api/bases", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: next }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setErr(r?.status === 413 ? "Bases trop volumineuses : supprime une base ou importe moins de lignes." : "Enregistrement impossible pour l'instant. Garde ton fichier PGN et réessaie."); return false; }
    onChange(next); return true;
  };
  const create = async () => {
    const { lines, notes, errors, games } = parseBasePgn(form.pgn);
    if (!lines.length) { setErr("Aucune ligne lisible dans ce PGN (position de départ standard requise)."); return; }
    const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: form.name.trim() || `Base ${sideLabel(form.side)}`, side: form.side, lines: lines.map((l) => l.join(" ")), createdAt: new Date().toISOString(), ...(Object.keys(notes).length ? { notes } : {}) };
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
  const fromLichess = async () => {
    const url = lichessUrl.trim();
    if (!url) return;
    setBusy(true); setErr("Lecture de l'étude Lichess…");
    try {
      const r = await fetch(`/api/lichess-study?url=${encodeURIComponent(url)}`, { cache: "no-store" });
      if (!r.ok) { setErr(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Impossible de lire cette étude."); return; }
      loadPgn(await r.text(), "Étude Lichess", "Étude Lichess lue");
    } catch {
      setErr("Impossible de joindre Lichess. Réessaie, ou télécharge le PGN de l'étude et importe le fichier.");
    } finally {
      setBusy(false);
    }
  };
  const onFile = async (list: FileList | null) => {
    const all = Array.from(list ?? []);
    if (!all.length) return;
    const baseName = (n: string) => n.replace(/\.(pgn|cbv|cbh|cbg|cbp|cbt)$/i, "");
    const { isChessbaseName, readChessbase } = await import("../lib/chessbase");
    const cb = all.filter((f) => isChessbaseName(f.name));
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
      {doc.bases.length > 0 && (
        <ul className="flex flex-col gap-1">
          {doc.bases.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/60 px-2.5 py-2 text-sm">
              <span className="min-w-0 basis-full font-semibold sm:flex-1 sm:basis-auto">{b.name} <span className="tabular text-xs font-normal text-muted">· {sideLabel(b.side)} · {b.lines.length} lignes · {progress(b.id).learned} apprises{progress(b.id).due ? ` · ${progress(b.id).due} à revoir` : ""}</span></span>
              <a href={`/repertoire/cours/base-${b.id}#seance`} className="neon-btn rounded-lg px-2.5 py-1 text-xs font-semibold">Séance du jour</a>
              <a href={`/repertoire/cours/base-${b.id}`} className="rounded-lg border border-neon/50 px-2.5 py-1 text-xs font-semibold text-neon">Lire</a>
              <button type="button" onClick={() => void save({ v: 1, bases: doc.bases.map((x) => (x.id === b.id ? { ...x, side: x.side === "w" ? "b" : "w" } : x)) })} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-text">Je joue les {sideLabel(b.side === "w" ? "b" : "w")}</button>
              <button type="button" onClick={() => (confirmDel === b.id ? void save({ v: 1, bases: doc.bases.filter((x) => x.id !== b.id) }) : setConfirmDel(b.id))} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-danger">{confirmDel === b.id ? "Confirmer la suppression" : "Supprimer"}</button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[13px] text-muted">{doc.bases.length ? "Ajouter un fichier" : "Importe ta prépa telle que tu l'as construite"} : une base ChessBase (.cbv, ou .cbh et .cbg ensemble), une étude Lichess (le lien suffit) ou n'importe quel PGN. Toutes les variantes et sous-variantes sont gardées, et le site te fait rejouer <b>toutes</b> les lignes, pas seulement la principale, en répétition espacée (jusqu'à {BASE_LIMITS.lines} lignes de {BASE_LIMITS.plies} demi-coups). Ton camp est détecté tout seul.</p>
      <div className="flex flex-wrap gap-2">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (ex. Najdorf 6.Df3)" maxLength={60} className="min-w-0 basis-full rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm sm:flex-1 sm:basis-auto" aria-label="Nom du fichier" />
        <div className="flex gap-1" role="group" aria-label="Je joue">
          {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={form.side === c} onClick={() => setForm({ ...form, side: c })} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${form.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted"}`}>Je joue les {sideLabel(c)}</button>)}
        </div>
      </div>
      <label className="flex cursor-pointer flex-wrap items-center gap-2 text-xs text-muted">
        <span className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon hover:bg-neon/10">Choisir un fichier…</span>
        <span>{picked ?? "ChessBase (.cbv, ou .cbh + .cbg ensemble) ou PGN (Lichess, ChessBase…)"}</span>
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

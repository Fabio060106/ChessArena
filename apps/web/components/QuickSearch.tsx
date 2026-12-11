"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ClubsResponse, FriendView, TournamentCard } from "@chessarena/shared";
import { asBases, sideLabel } from "../lib/bases";
import { KIND_LABEL, PAGES, searchItems, type SearchItem } from "../lib/quickSearch";

let cache: SearchItem[] | null = null;

/** Tes fichiers, amis, clubs et les tournois du moment (une fois par page ; sans compte, les pages seules). */
async function loadItems(): Promise<SearchItem[]> {
  if (cache) return cache;
  const get = (u: string) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [b, f, c, t] = await Promise.all([get("/api/bases"), get("/api/friends"), get("/api/clubs"), get("/api/tournaments")]);
  const items: SearchItem[] = [...PAGES];
  for (const x of b ? asBases((b as { data: unknown }).data).bases : []) items.push({ kind: "file", label: x.name, href: `/repertoire/cours/base-${x.id}`, sub: `${sideLabel(x.side)} · ${x.lines.length} ligne${x.lines.length > 1 ? "s" : ""}` });
  for (const x of (f as { friends?: FriendView[] } | null)?.friends ?? []) items.push({ kind: "friend", label: x.userId, href: `/profil/${encodeURIComponent(x.userId)}`, sub: x.liveGameId ? "en partie" : x.online ? "en ligne" : `Blitz ${x.rating}` });
  const clubs = c as ClubsResponse | null;
  const mineSlugs = new Set((clubs?.mine ?? []).map((x) => x.slug));
  for (const x of [...(clubs?.mine ?? []), ...(clubs?.all ?? []).filter((x) => !mineSlugs.has(x.slug))]) items.push({ kind: "club", label: x.name, href: `/club/${x.slug}`, sub: mineSlugs.has(x.slug) ? "ton club" : `${x.memberCount} membre${x.memberCount > 1 ? "s" : ""}` });
  const tr = t as { upcoming?: TournamentCard[]; running?: TournamentCard[] } | null;
  for (const x of [...(tr?.running ?? []), ...(tr?.upcoming ?? [])]) if (x.name) items.push({ kind: "tournament", label: x.name, href: `/tournoi/${x.id}`, sub: tr?.running?.includes(x) ? "en cours" : "à venir" });
  cache = items;
  return items;
}

const ICON: Record<SearchItem["kind"], string> = { page: "↗", file: "📘", friend: "👤", club: "🏛", tournament: "🏆", player: "♟" };
/** pendant un exercice ou une partie en plein écran, pas de recherche par-dessus */
const busy = () => !!document.querySelector('[role="dialog"][aria-label="Entraînement"]');

/** Ouvre la recherche depuis n'importe où (bouton de la barre, menu Plus). */
export const openQuickSearch = () => window.dispatchEvent(new Event("ca:search"));

/** Ctrl+K (⌘K) ou « / » : aller directement à une page, un fichier, un ami, un club, un tournoi, un joueur. */
export function QuickSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<SearchItem[]>(PAGES);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const openRef = useRef(false);
  openRef.current = open;
  useEffect(() => {
    const show = () => { if (busy()) return; setOpen(true); setQ(""); setSel(0); void loadItems().then(setItems); };
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); show(); }
      // lettres tapées juste après l'ouverture, avant que le champ ait le focus : on ne les perd pas
      else if (openRef.current && !typing && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setQ((x) => x + e.key); input.current?.focus(); }
      else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); show(); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("ca:search", show);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("ca:search", show); };
  }, []);
  useLayoutEffect(() => { if (open) input.current?.focus(); }, [open]);
  const results = useMemo(() => searchItems(items, q), [items, q]);
  useEffect(() => setSel(0), [q]);
  if (!open) return null;
  const go = (it: SearchItem | undefined) => { if (it) window.location.href = it.href; };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(results[sel]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  };
  return (
    <div className="fixed inset-0 z-[130]" role="dialog" aria-modal="true" aria-label="Recherche rapide">
      <button type="button" aria-label="Fermer la recherche" className="absolute inset-0 bg-ink/70 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div className="panel absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] mx-auto max-w-xl overflow-hidden shadow-2xl sm:top-[12vh]">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <span aria-hidden className="text-muted">🔍</span>
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Page, fichier, ami, club, tournoi, joueur…"
            aria-label="Rechercher" aria-controls="qs-results" aria-activedescendant={results[sel] ? `qs-${sel}` : undefined} role="combobox" aria-expanded="true" aria-autocomplete="list"
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted" autoComplete="off" spellCheck={false} />
          <button type="button" onClick={() => setOpen(false)} className="rounded-md px-1.5 py-0.5 text-xs text-muted hover:text-text"><kbd className="hidden sm:inline">Échap</kbd><span className="sm:hidden">Fermer</span></button>
        </div>
        <ul id="qs-results" role="listbox" aria-label="Résultats" className="max-h-[60dvh] overflow-y-auto p-1.5">
          {results.map((it, i) => (
            <li key={it.kind + it.href} id={`qs-${i}`} role="option" aria-selected={i === sel}>
              <a href={it.href} onMouseMove={() => setSel(i)} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${i === sel ? "bg-surface-2" : ""}`}>
                <span aria-hidden className="w-5 text-center">{ICON[it.kind]}</span>
                <span className="min-w-0 flex-1"><span className={`block truncate text-sm font-semibold ${i === sel ? "text-neon" : "text-text"}`}>{it.label}</span>{it.sub && <span className="block truncate text-xs text-muted">{it.sub}</span>}</span>
                <span className="shrink-0 text-[11px] text-muted">{KIND_LABEL[it.kind]}</span>
              </a>
            </li>
          ))}
          {!results.length && <li className="px-3 py-6 text-center text-sm text-muted">Rien trouvé pour « {q} ».</li>}
        </ul>
        <p className="hidden border-t border-line px-3 py-1.5 text-[11px] text-muted sm:block"><kbd>↑</kbd> <kbd>↓</kbd> choisir · <kbd>Entrée</kbd> ouvrir · <kbd>/</kbd> ou <kbd>Ctrl K</kbd> pour rouvrir</p>
      </div>
    </div>
  );
}

/** Bouton de la barre (ordinateur), avec le raccourci. */
export function SearchButton() {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);
  return (
    <button type="button" onClick={openQuickSearch} title="Rechercher (Ctrl K ou /)" aria-label="Rechercher"
      className="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-text xl:px-2.5">
      🔍 <kbd className="hidden rounded border border-line px-1 font-mono text-[10px] xl:inline">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

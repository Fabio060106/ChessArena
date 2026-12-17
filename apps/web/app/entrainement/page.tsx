"use client";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { Logo } from "../../components/Logo";
import { StaticBoard } from "../../components/StaticBoard";
import { DemoDrill } from "../../components/DemoDrill";

/** Exemple de position de Tactique (5.Cxf7 ? au lieu du petit roque) : illustration fixe. */
const TACTIC_FEN = "r1b1kbnr/pppp1ppp/8/4N1q1/2BnP3/8/PPPP1PPP/RNBQK2R w KQkq - 2 5";

const STEPS: Array<[string, string, string]> = [
  ["Importe", "tes fichiers ChessBase (.cbv, .cbh), tes études Lichess ou un PGN.", "Chaque ouverture devient un fichier, rangé en Blancs ou en Noirs, avec toutes ses variantes et tes annotations."],
  ["Rejoue", "chaque ligne de mémoire sur un grand échiquier.", "Tu la lis une fois, puis tu joues tes coups ; l'adversaire répond tout seul. Toutes les variantes, pas seulement la principale."],
  ["Reviens", "chaque jour pour ta séance.", "Le site te redemande chaque ligne au bon moment, et d'abord ce que tu as raté la veille, jusqu'à ce que tout soit automatique."],
];

const TOOLS: Array<{ id: string; title: string; text: string; points: string[]; href: string; cta: string }> = [
  { id: "diagnostic", title: "Mon diagnostic : où partent tes points", text: "Stockfish relit tes parties (jouées ici, importées de Lichess ou en PGN) et chiffre ce que te coûte chaque faute : ouverture, tactique par thème, finales par type, finales gagnantes gâchées.", points: ["Ta priorité, calculée sur tes 20 dernières parties", "L'ordonnance : tes propres positions, puis la théorie qui va avec", "La preuve : la même mesure sur tes 20 parties d'avant"], href: "/diagnostic", cta: "Voir mon diagnostic" },
  { id: "repertoire", title: "Répertoire : tes fichiers, sus par cœur", text: "Ce que ChessBase fait mal : te faire réviser toutes les variantes. Ici, chaque ligne de ton fichier devient un exercice, en répétition espacée.", points: ["Fichiers ChessBase, études Lichess (mises à jour toutes seules), PGN", "Lecture automatique, raccourcis clavier, ordinateur à la demande", "Tes erreurs gardées et revues en premier", "Joue de nouveaux coups dans ton fichier, exporte-le en PGN"], href: "/repertoire", cta: "Ouvrir mon répertoire" },
  { id: "seance", title: "La séance du jour, calibrée sur tes erreurs d'hier", text: "Un seul bouton : d'abord ce que tu as raté hier, puis toutes les lignes et positions à revoir aujourd'hui. Tu t'arrêtes quand tu veux, tout est gardé.", points: ["Erreurs de répertoire, lignes de tous tes fichiers, tactique : une seule séance", "Objectif du jour, série de jours d'affilée", "Rappel le soir sur ton téléphone si tu n'as pas encore révisé"], href: "/repertoire/seance", cta: "Lancer ma séance" },
  { id: "tactique", title: "Tactique : uniquement tes parties", text: "Pas d'exercices au hasard : les positions où TU as fauté dans tes parties sur ChessAurum, vérifiées par Stockfish. Trouve le coup que tu n'as pas vu.", points: ["« Corriger mes fautes » juste après chaque partie", "Thèmes (fourchette, clouage, pièce en prise, mat…) et tes points faibles", "La suite se joue pour montrer pourquoi le coup marche"], href: "/tactique", cta: "Ouvrir la Tactique" },
  { id: "finales", title: "Culture des finales : reconnaître sans calculer", text: "Les positions et les règles qu'un joueur fort connaît par cœur, en cartes à collectionner : Lucena, Philidor, le carré, l'opposition, le mauvais fou, la tour enragée…", points: ["Verdict éclair : gagné, nulle ou perdu en 10 secondes", "Le coup clé : l'idée qui fait tout basculer", "Démontre-le contre la défense parfaite des tables de finales"], href: "/finales", cta: "Ouvrir la Culture des finales" },
  { id: "bibliotheque", title: "Ma bibliothèque : tes livres deviennent des exercices", text: "Tu lis ton livre (le Manuel des finales de Dvoretsky, par exemple), tu recopies un diagramme en dix secondes, et la forge en tire les exercices toute seule, vérifiés par les tables de finales.", points: ["Saisie rapide : « Rb8 Td1 b7 », comme sous les diagrammes", "Verdict, coup unique, paire minimale, démontre-le", "Révision espacée, positions essentielles en priorité"], href: "/bibliotheque", cta: "Ouvrir ma bibliothèque" },
  { id: "progres", title: "Mes progrès : ce que tu sais vraiment", text: "Lignes maîtrisées par fichier, ta courbe de progression, ce qui t'attend les 7 prochains jours, tes erreurs les plus fréquentes sur diagramme.", points: ["Test éclair : des positions au hasard de tes fichiers, du premier coup", "Ta régularité jour par jour", "Le fichier le plus fragile, à travailler en priorité"], href: "/repertoire/progres", cta: "Voir mes progrès" },
  { id: "arme", title: "Arme secrète : des répertoires tout faits", text: "Pas encore de fichier ? Deux répertoires complets, analysés et commentés comme par un coach : le système de Londres avec les Blancs, la Sicilienne …e6 et le gambit Benko avec les Noirs.", points: ["Des centaines de variantes, toutes rejouables", "Commentaires de coach, diagrammes et flèches", "Tes parties suivies dans le cours"], href: "/arme-secrete", cta: "Choisir mon arme" },
];

/**
 * Présentation de l'entraînement ChessAurum (page publique) : ce que fait l'outil, un essai sur l'échiquier, et l'accès
 * à chaque outil (ou à l'inscription).
 */
export default function EntrainementPage() {
  const [me, setMe] = useState<string | null | undefined>(undefined);
  useEffect(() => { fetch("/api/session", { cache: "no-store" }).then(async (r) => setMe(r.ok ? ((await r.json()) as { userId: string }).userId : null)).catch(() => setMe(null)); }, []);
  const join = "/?next=%2Frepertoire";
  const go = (href: string) => (me ? href : `/?next=${encodeURIComponent(href)}`);
  return (
    <main className="arena-app pb-20">
      {me ? <PageHeader title="Entraînement" active="/entrainement" /> : (
        <header className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4">
          <a href="/" className="font-display text-lg font-bold tracking-tight"><Logo /></a>
          <span className="ml-auto flex items-center gap-2">
            <a href="/?next=%2Frepertoire" className="whitespace-nowrap rounded-lg px-2 py-1.5 text-sm text-muted hover:text-text sm:px-3">Se connecter</a>
            <a href={join} className="neon-btn whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold"><span className="sm:hidden">S&apos;inscrire</span><span className="hidden sm:inline">Créer un compte</span></a>
          </span>
        </header>
      )}

      <div className="mx-auto flex max-w-[1240px] flex-col gap-14 px-4 pt-6 sm:px-6">
        {/* première vue : la promesse et l'essai sur l'échiquier */}
        <section className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_460px]">
          <div className="flex min-w-0 flex-col gap-5">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-neon">L&apos;entraînement ChessAurum</p>
            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">Ton répertoire,<br />enfin su par cœur.</h1>
            <p className="max-w-[56ch] text-base text-muted">Importe tes fichiers ChessBase ou tes études Lichess : ChessAurum te fait rejouer <b className="text-text">toutes</b> les variantes, pas seulement la principale, chaque jour au bon moment, en commençant par ce que tu as raté la veille. Et la tactique vient de tes propres parties.</p>
            <div className="flex flex-wrap items-center gap-3">
              {me ? <a href="/repertoire/seance" className="neon-btn rounded-xl px-5 py-3 font-semibold">▶ Lancer ma séance du jour</a> : <a href={join} className="neon-btn rounded-xl px-5 py-3 font-semibold">Commencer gratuitement</a>}
              <a href="#outils" className="rounded-xl border border-line px-5 py-3 text-sm font-semibold text-muted hover:border-neon/60 hover:text-text">Voir les outils</a>
            </div>
            <ul className="hidden gap-2 text-sm sm:grid sm:grid-cols-3">
              {[["Toutes les variantes", "de tes fichiers, rejouées de mémoire"], ["Tes erreurs d'abord", "la séance se cale sur la veille"], ["Privé", "tes parties ne sont vues que par toi"]].map(([a, b]) => (
                <li key={a} className="rounded-xl bg-surface-2/60 p-3"><b className="block">{a}</b><span className="text-muted">{b}</span></li>
              ))}
            </ul>
          </div>
          <div className="panel flex min-w-0 flex-col gap-2 p-4">
            <p className="flex items-baseline justify-between gap-2 text-sm"><b>Essaie : une ligne de Najdorf</b><span className="text-xs text-muted">tu as les Blancs</span></p>
            <DemoDrill />
          </div>
        </section>

        {/* comment ça marche */}
        <section aria-label="Comment ça marche" className="grid gap-3 md:grid-cols-3">
          {STEPS.map(([t, s, d], i) => (
            <div key={t} className="panel flex gap-3 p-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-neon/15 font-display font-bold text-neon">{i + 1}</span>
              <span className="min-w-0"><b className="block font-display text-lg">{t}</b><span className="block text-sm">{s}</span><span className="mt-1 block text-sm text-muted">{d}</span></span>
            </div>
          ))}
        </section>

        {/* les outils */}
        <section id="outils" aria-label="Les outils" className="flex flex-col gap-4">
          <h2 className="font-display text-3xl font-bold">Cinq outils, un seul but : que ça tienne en partie.</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {TOOLS.map((t) => (
              <article key={t.id} className={`panel flex min-w-0 flex-col gap-3 p-5 ${t.id === "tactique" ? "lg:row-span-2" : ""}`}>
                <h3 className="font-display text-xl font-semibold">{t.title}</h3>
                <p className="text-sm text-muted">{t.text}</p>
                {t.id === "tactique" && (
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 rounded-xl bg-surface-2/60 p-3" aria-label="Exemple d'exercice">
                    <StaticBoard fen={TACTIC_FEN} orientation="w" arrows={[{ uci: "e5f7", color: "rgba(255,59,92,.9)" }, { uci: "e1g1", color: "rgba(61,220,151,.95)" }]} label="Exemple d'exercice de tactique" />
                    <div className="text-sm">
                      <p className="text-xs text-muted">Exemple · une de tes parties</p>
                      <p className="mt-1">Tu as joué <b className="text-danger">5.Cxf7 ?</b> : tes chances sont passées de 42 % à 11 %.</p>
                      <p className="mt-1">Le bon coup : <b className="text-win">5.O-O</b>, qui protège g2.</p>
                      <p className="mt-2 inline-block rounded bg-surface px-1.5 py-0.5 text-[11px] font-semibold">Défense</p>
                    </div>
                  </div>
                )}
                {t.id === "progres" && (
                  <div className="grid grid-cols-3 gap-2 text-center" aria-label="Exemple de chiffres" title="Exemple">
                    {[["🔥 12", "jours d'affilée", "text-gold"], ["68 %", "sans faute (30 j)", "text-neon"], ["41", "lignes maîtrisées", "text-text"]].map(([v, l, c]) => (
                      <div key={l} className="rounded-xl bg-surface-2/60 p-2"><p className={`font-display text-xl font-bold ${c}`}>{v}</p><p className="text-[11px] text-muted">{l}</p></div>
                    ))}
                    <p className="col-span-3 text-left text-[11px] text-muted">Exemple de tableau de bord</p>
                  </div>
                )}
                <ul className="flex flex-col gap-1.5 text-sm">
                  {t.points.map((p) => <li key={p} className="flex gap-2"><span className="text-neon" aria-hidden>✓</span><span>{p}</span></li>)}
                </ul>
                <a href={go(t.href)} className="mt-auto self-start rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon hover:bg-neon/10">{t.cta} →</a>
              </article>
            ))}
          </div>
        </section>

        {/* questions */}
        <section aria-label="Questions" className="grid gap-3 md:grid-cols-2">
          {[
            ["Faut-il ChessBase ?", "Non. ChessBase, une étude Lichess ou n'importe quel PGN suffisent. Et sans fichier, l'Arme secrète te donne deux répertoires complets."],
            ["Ça marche sur téléphone ?", "Oui : l'entraînement se fait en plein écran, sur un grand échiquier. Ajoute le site à ton écran d'accueil pour recevoir le rappel du soir."],
            ["Mes fichiers sont-ils privés ?", "Oui. Tes fichiers, ta progression et tes parties ne sont visibles que par toi."],
            ["Combien de lignes par jour ?", "Aucune limite : tu fixes ton objectif du jour (5, 10, 20 ou 30 lignes) et tu t'arrêtes quand tu veux, tout est gardé."],
          ].map(([q, a]) => (
            <div key={q} className="panel p-5"><h3 className="font-semibold">{q}</h3><p className="mt-1 text-sm text-muted">{a}</p></div>
          ))}
        </section>

        <section className="panel flex flex-col items-center gap-3 p-8 text-center">
          <h2 className="font-display text-3xl font-bold">Ta prochaine partie commence aujourd&apos;hui.</h2>
          <p className="max-w-[52ch] text-muted">Importe un fichier ou choisis une arme secrète : ta première séance prend cinq minutes.</p>
          {me ? <a href="/repertoire" className="neon-btn rounded-xl px-6 py-3 font-semibold">Ouvrir mon répertoire</a> : <a href={join} className="neon-btn rounded-xl px-6 py-3 font-semibold">Créer mon compte</a>}
        </section>
      </div>
    </main>
  );
}

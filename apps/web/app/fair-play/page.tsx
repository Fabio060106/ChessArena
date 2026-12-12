import { PageHeader } from "../../components/PageHeader";

export const metadata = { title: "Fair-play" };

/**
 * Charte fair-play : ce qui est interdit, ce que le site contrôle, ce qui arrive en cas de triche.
 * Volontairement sans seuils ni détails de détection (ils aideraient les tricheurs à passer dessous).
 */
export default function FairPlay() {
  return (
    <main className="arena-app">
      <PageHeader title="Fair-play" />
      <article className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-12 pt-2 text-sm leading-relaxed">
        <section className="panel relative overflow-hidden border-gold/40 p-5">
          <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-gold/15 blur-2xl" />
          <p className="font-display text-2xl font-bold">🛡️ On joue à la loyale, ou on ne joue pas.</p>
          <p className="mt-2 text-muted">Quand il y a de l'argent en jeu, chaque partie compte. Voici nos règles, ce que nous vérifions, et ce qui arrive à ceux qui trichent.</p>
          <ul className="mt-3 flex flex-col gap-1.5">
            <li>✓ Chaque partie à enjeu est analysée par Stockfish.</li>
            <li>✓ Tes gains sont versés après contrôle de tes parties.</li>
            <li>✓ Si ton adversaire est banni pour triche, ta mise perdue contre lui t'est remboursée.</li>
            <li>✓ Une sanction est toujours décidée par un humain, jamais par une machine seule.</li>
          </ul>
        </section>

        <section className="panel p-5">
          <h2 className="mb-2 font-display text-lg font-semibold">Ce qui est interdit</h2>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li><b>Toute aide pendant une partie</b> : moteur, appli d'analyse, extension de navigateur, base de données, livre, ou une autre personne. L'analyse du site n'est disponible qu'une fois la partie terminée.</li>
            <li><b>Plusieurs comptes</b> : un compte par personne, et personne d'autre ne joue sur ton compte.</li>
            <li><b>Les parties arrangées</b> : nulle convenue d'avance, partie offerte à un ami, entente entre joueurs d'un même tournoi.</li>
            <li><b>Perdre exprès pour baisser son Elo</b> et viser des tournois plus faibles.</li>
          </ul>
        </section>

        <section className="panel p-5">
          <h2 className="mb-2 font-display text-lg font-semibold">Ce que nous vérifions</h2>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li><b>La qualité des coups</b>, comparée à celle de joueurs honnêtes du même niveau, sur plusieurs parties : un humain se trompe, hésite, réfléchit plus longtemps quand la position est difficile.</li>
            <li><b>Le comportement pendant la partie</b> : sorties de l'onglet, rythme de jeu.</li>
            <li><b>Les connexions et appareils partagés</b> entre joueurs d'un même tournoi payant. Nous n'en gardons qu'une empreinte chiffrée, jamais ton adresse IP en clair, et nous l'effaçons après 90 jours.</li>
            <li><b>Les parties expédiées</b> : nulles éclair, abandons dans des positions qui ne sont pas perdues, chutes d'Elo suspectes.</li>
            <li><b>Tes signalements</b> : après une partie, le bouton « Signaler » envoie la partie en revue.</li>
          </ul>
          <p className="mt-2 text-muted">Nous ne publions pas nos seuils : ils aideraient les tricheurs à passer en dessous.</p>
        </section>

        <section className="panel p-5">
          <h2 className="mb-2 font-display text-lg font-semibold">Tes gains</h2>
          <p>Avant chaque retrait, toutes tes parties à enjeu sont analysées. Le plus souvent, cela prend quelques minutes ; au plus 24 heures. Pendant ce temps, ton retrait apparaît « en cours de traitement ». Si un contrôle demande une vérification humaine, le délai peut être plus long : tu peux toujours nous écrire.</p>
        </section>

        <section className="panel p-5">
          <h2 className="mb-2 font-display text-lg font-semibold">En cas de triche</h2>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>Le compte est <b>banni définitivement</b> et ses gains sont confisqués.</li>
            <li>Chaque adversaire qui a perdu de l'argent contre lui depuis sa première partie suspecte est <b>remboursé</b> de sa perte.</li>
            <li>Dans un tournoi, le classement est revu et les gains redistribués.</li>
            <li>La décision est prise par un humain, avec un motif écrit et conservé. Tu peux la contester en écrivant à l'organisateur.</li>
          </ul>
        </section>

        <a href="/conditions" className="text-muted underline-offset-2 hover:underline">Conditions d'utilisation</a>
      </article>
    </main>
  );
}

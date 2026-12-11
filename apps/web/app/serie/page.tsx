import type { Metadata } from "next";
import { Logo } from "../../components/Logo";
import { SITE_NAME, SITE_URL } from "../../lib/site";
import { readStreakCard, streakQuery, streakText } from "../../lib/streakShare";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const q = (sp: Record<string, string | string[] | undefined>) => ({ get: (k: string) => { const v = sp[k]; return typeof v === "string" ? v : null; } });

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const c = readStreakCard(q(await searchParams));
  const img = `${SITE_URL}/api/og/serie?${streakQuery(c)}`;
  const title = c.j >= 2 ? `🔥 ${c.j} jours d'affilée sur ${SITE_NAME}` : `L'entraînement ${SITE_NAME}`;
  return { title, description: streakText(c), openGraph: { title, description: streakText(c), images: [{ url: img, width: 1200, height: 630 }] }, twitter: { card: "summary_large_image", images: [img] } };
}

/** Page d'un partage de série : l'image, et l'invitation à essayer l'entraînement. */
export default async function SeriePage({ searchParams }: Props) {
  const c = readStreakCard(q(await searchParams));
  return (
    <main className="arena-app flex min-h-dvh flex-col items-center gap-6 px-4 py-8">
      <a href="/entrainement" className="font-display text-xl font-bold"><Logo /></a>
      <img src={`/api/og/serie?${streakQuery(c)}`} alt={streakText(c)} width={1200} height={630} className="w-full max-w-3xl rounded-2xl border border-line" />
      <p className="max-w-xl text-center text-lg">{c.u ? <b>{c.u}</b> : "Un joueur"} travaille son répertoire chaque jour sur {SITE_NAME} : ses fichiers ChessBase et Lichess, rejoués de mémoire, et la tactique tirée de ses propres parties.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <a href="/entrainement" className="neon-btn rounded-xl px-5 py-3 font-semibold">Essayer l&apos;entraînement</a>
        <a href="/?next=%2Frepertoire" className="rounded-xl border border-line px-5 py-3 font-semibold text-muted hover:text-text">Créer un compte</a>
      </div>
    </main>
  );
}

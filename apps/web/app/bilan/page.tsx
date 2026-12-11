import type { Metadata } from "next";
import { Logo } from "../../components/Logo";
import { SITE_NAME, SITE_URL } from "../../lib/site";
import { readWeekCard, weekQuery, weekText } from "../../lib/week";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const q = (sp: Record<string, string | string[] | undefined>) => ({ get: (k: string) => { const v = sp[k]; return typeof v === "string" ? v : null; } });

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const c = readWeekCard(q(await searchParams));
  const img = `${SITE_URL}/api/og/semaine?${weekQuery(c)}`;
  const title = `${c.u ?? "Ma"} semaine d'échecs sur ${SITE_NAME}`;
  return { title, description: weekText(c), robots: { index: false }, openGraph: { title, description: weekText(c), images: [{ url: img, width: 1200, height: 630 }] }, twitter: { card: "summary_large_image", images: [img] } };
}

/** Page d'un partage « Ma semaine » : l'image, et l'invitation à essayer le site. */
export default async function BilanPage({ searchParams }: Props) {
  const c = readWeekCard(q(await searchParams));
  return (
    <main className="arena-app flex min-h-dvh flex-col items-center gap-6 px-4 py-8">
      <a href="/" className="font-display text-xl font-bold"><Logo /></a>
      <img src={`/api/og/semaine?${weekQuery(c)}`} alt={weekText(c)} width={1200} height={630} className="w-full max-w-3xl rounded-2xl border border-line" />
      <p className="max-w-xl text-center text-lg">{c.u ? <b>{c.u}</b> : "Un joueur"} joue et s&apos;entraîne sur {SITE_NAME} : parties classées, tournois entre amis et entraînement tiré de ses propres parties.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <a href="/" className="neon-btn rounded-xl px-5 py-3 font-semibold">Créer un compte gratuit</a>
        <a href="/entrainement" className="rounded-xl border border-line px-5 py-3 font-semibold text-muted hover:text-text">Voir l&apos;entraînement</a>
      </div>
    </main>
  );
}

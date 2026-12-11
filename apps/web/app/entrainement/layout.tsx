import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_NAME } from "../../lib/site";

export const metadata: Metadata = {
  title: `L'entraînement ${SITE_NAME} — ton répertoire su par cœur`,
  description: "Importe tes fichiers ChessBase ou tes études Lichess et rejoue toutes les variantes de mémoire, chaque jour au bon moment. Tactique tirée de tes propres parties, progrès suivis.",
};

export default function Layout({ children }: { children: ReactNode }) { return children; }

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_NAME } from "../../lib/site";

export const metadata: Metadata = {
  title: `Progresser avec ${SITE_NAME} — ouvertures, erreurs de partie, livres`,
  description: "Une séance par jour : tes fichiers d'ouvertures rejoués de mémoire, les positions où tu as fauté dans tes parties, et les diagrammes de tes livres transformés en exercices.",
};

export default function Layout({ children }: { children: ReactNode }) { return children; }

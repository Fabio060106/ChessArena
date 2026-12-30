import type { ReactNode } from "react";
import { PremiumGate } from "../../components/PremiumGate";

/** Mes ouvertures : réservé à Premium quand l'organisateur fait payer l'entraînement (sinon ouvert à tous). */
export default function Layout({ children }: { children: ReactNode }) {
  return <PremiumGate title="Mes ouvertures" active="/repertoire">{children}</PremiumGate>;
}

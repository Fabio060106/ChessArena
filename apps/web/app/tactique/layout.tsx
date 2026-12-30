import type { ReactNode } from "react";
import { PremiumGate } from "../../components/PremiumGate";

/** Mes erreurs : réservé à Premium quand l'organisateur fait payer l'entraînement (sinon ouvert à tous). */
export default function Layout({ children }: { children: ReactNode }) {
  return <PremiumGate title="Mes erreurs" active="/tactique">{children}</PremiumGate>;
}

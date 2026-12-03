/** Recharge quotidienne de jetons (bêta) : solde sous 50 jetons → +20, une fois par jour. */
export const DAILY_TOPUP = { belowCents: 5_000, amountCents: 2_000 } as const;

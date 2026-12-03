export const DEFAULTS: {
  pnlCeiling: number;
  balanceCeiling: number;
  tradeCeiling: number;
};

export function classify(
  row: { realized: number; balance: number; buys: number; sells: number },
  limits?: typeof DEFAULTS
): { bot: boolean; reasons: string[] };

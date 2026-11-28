// Finds every rupee amount in an email body (send gate rule 8).
const MONEY_RE = /(?:₹|\brs\.?|\binr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;
export function moneyAmounts(text: string): number[] {
  return [...text.matchAll(MONEY_RE)].map((m) => Number(m[1].replace(/,/g, "")));
}

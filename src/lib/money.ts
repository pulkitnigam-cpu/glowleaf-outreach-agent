// Finds every rupee amount in an email body (send gate rule 8).
const MONEY_RE = /(?:₹|\brs\.?|\binr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;
/**
 * Every number in free text that could be read as a fee, with or without a currency sign:
 * "₹13,000", "13,000", "13000", "13k", "13.5k", "13 thousand", "1.2 lakh". Years (1900–2100) are ignored.
 * Used to stop a manager edit from slipping in a different figure.
 */
export function looseMoney(text: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d+)*)\s*(k|thousand|lakh|lac)?\b/gi;
  for (const m of text.matchAll(re)) {
    const raw = m[1];
    const unit = (m[2] ?? "").toLowerCase();
    const n = unit ? Number(raw.replace(/,/g, "")) : Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    const value = unit === "k" || unit === "thousand" ? n * 1000 : unit === "lakh" || unit === "lac" ? n * 100000 : n;
    if (!unit && !raw.includes(",") && (value < 1000 || (value >= 1900 && value <= 2100))) continue;
    out.push(Math.round(value));
  }
  return out;
}

export function moneyAmounts(text: string): number[] {
  return [...text.matchAll(MONEY_RE)].map((m) => Number(m[1].replace(/,/g, "")));
}

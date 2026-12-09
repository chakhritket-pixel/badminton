/**
 * Money helpers using integer satang (1 THB = 100 satang) to avoid float errors.
 */
export function satangToBaht(satang: number | bigint): number {
  return Number(satang) / 100;
}

export function bahtToSatang(baht: number): number {
  return Math.round(baht * 100);
}

export function formatBaht(satang: number | bigint): string {
  const baht = satangToBaht(satang);
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    minimumFractionDigits: baht % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(baht);
}

/**
 * Compute GP fee using basis points (e.g., 1000 bps = 10.00%).
 */
export function calculateGpSatang(baseSatang: number, gpRateBps: number): number {
  return Math.round((baseSatang * gpRateBps) / 10_000);
}

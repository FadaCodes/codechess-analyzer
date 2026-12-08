export function parseAmount(input: string): number {
  const normalized = input.trim().replace(",", ".");
  const value = Number(normalized);

  if (normalized === "" || !Number.isFinite(value)) {
    throw new RangeError(`Invalid amount: "${input}"`);
  }

  return Math.round(value * 100);
}

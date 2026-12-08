export function parseAmount(input: string): number {
  return Math.round(parseFloat(input.replace(",", ".")) * 100);
}

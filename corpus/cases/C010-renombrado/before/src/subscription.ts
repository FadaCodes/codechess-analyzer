export function isExpired(start: Date, now: Date, days: number) {
  const d = (now.getTime() - start.getTime()) / 86_400_000;
  return d > days;
}

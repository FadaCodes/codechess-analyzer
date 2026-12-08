const MS_PER_DAY = 86_400_000;

export function isExpired(start: Date, now: Date, days: number) {
  const elapsedDays = (now.getTime() - start.getTime()) / MS_PER_DAY;
  return elapsedDays > days;
}

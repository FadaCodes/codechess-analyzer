export function formatPrice(item: any) {
  return `${item.currency} ${(item.amount / 100).toFixed(2)}`;
}

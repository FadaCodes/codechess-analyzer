export interface Money {
  currency: string;
  amount: number; // en centavos
}

export function formatPrice(item: Money) {
  return `${item.currency} ${(item.amount / 100).toFixed(2)}`;
}

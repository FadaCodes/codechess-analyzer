import { saveOrder } from "./order.repository";
import type { Order } from "./order";

export async function syncOrder(order: Order) {
  try {
    await saveOrder(order);
  } catch {
    // ignore
  }
}

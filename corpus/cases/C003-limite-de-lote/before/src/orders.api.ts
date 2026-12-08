import { db } from "./db";

export async function getOrdersByIds(ids: string[]) {
  return db.orders.findMany({ where: { id: { in: ids } } });
}

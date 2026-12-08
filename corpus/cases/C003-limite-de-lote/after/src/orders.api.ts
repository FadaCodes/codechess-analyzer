import { db } from "./db";

const MAX_BATCH_SIZE = 100;

export async function getOrdersByIds(ids: string[]) {
  if (ids.length > MAX_BATCH_SIZE) {
    throw new RangeError(`Batch limit exceeded: max ${MAX_BATCH_SIZE} ids`);
  }

  return db.orders.findMany({ where: { id: { in: ids } } });
}

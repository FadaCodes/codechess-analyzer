import { processPayment } from "./payment.gateway";

export async function handlePayment(orderId: string) {
  await processPayment(orderId);
}

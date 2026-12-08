import { processPayment } from "./payment.gateway";

let processing = false;

export async function handlePayment(orderId: string) {
  if (processing) {
    throw new Error("Already processing");
  }

  processing = true;

  try {
    await processPayment(orderId);
  } finally {
    processing = false;
  }
}

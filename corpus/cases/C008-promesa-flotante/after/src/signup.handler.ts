import { createUser } from "./user.service";
import { sendWelcomeEmail } from "./mailer";

export async function signup(email: string) {
  const user = await createUser(email);
  sendWelcomeEmail(user.email);
  return { id: user.id };
}

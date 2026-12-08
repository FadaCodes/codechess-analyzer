import { createUser } from "./user.service";

export async function signup(email: string) {
  const user = await createUser(email);
  return { id: user.id };
}

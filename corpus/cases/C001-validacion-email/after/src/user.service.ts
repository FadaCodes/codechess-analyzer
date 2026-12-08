import { repository } from "./repository";

export async function createUser(email: string) {
  if (!email?.trim()) {
    throw new Error("Email is required");
  }

  return repository.create({
    email: email.trim()
  });
}

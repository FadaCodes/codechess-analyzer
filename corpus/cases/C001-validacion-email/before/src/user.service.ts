import { repository } from "./repository";

export async function createUser(email: string) {
  return repository.create({ email });
}

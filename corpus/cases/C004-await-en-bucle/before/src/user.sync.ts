import { fetchProfile } from "./profile.client";

export async function syncProfile(id: string) {
  return fetchProfile(id);
}

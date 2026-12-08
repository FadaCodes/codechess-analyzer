import { fetchProfile } from "./profile.client";

export async function syncProfile(id: string) {
  return fetchProfile(id);
}

export async function syncProfiles(ids: string[]) {
  const results = [];
  for (const id of ids) {
    const profile = await fetchProfile(id);
    results.push(profile);
  }
  return results;
}

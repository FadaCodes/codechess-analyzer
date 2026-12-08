import type { GameSpec } from "../git/repo.js";

/** Error de uso de la CLI: se muestra el mensaje, sin traza. */
export class UsageError extends Error {
  override name = "UsageError";
}

/** `--staged`, `<rev>` o `<base>..<head>` → especificación de partida. */
export function parseGameSpec(target: string | undefined, staged: boolean): GameSpec {
  if (staged || target === undefined) return { kind: "staged" };
  const range = /^(.+?)\.{2,3}(.+)$/.exec(target);
  const revs = range ? [range[1]!, range[2]!] : [target];
  // Una revisión que empieza con "-" llegaría a git como opción.
  if (revs.some((r) => r.startsWith("-"))) {
    throw new UsageError(`Objetivo no válido: ${target}. Usa un commit (HEAD) o un rango (main..HEAD).`);
  }
  if (range) return { kind: "range", base: range[1]!, head: range[2]! };
  return { kind: "commit", rev: target };
}

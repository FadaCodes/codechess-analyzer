/**
 * Une git y el mapeo de jugadas: convierte una partida resuelta en
 * movimientos con sus archivos y jugadas candidatas (todavía sin evaluar).
 */
import { readFileAt, type RawGame } from "../git/repo.js";
import { buildPlies, type FileChange, isAnalyzable, type RawPly } from "./build-plies.js";

export interface SkippedFile {
  path: string;
  reason: "not-analyzable" | "binary" | "rename-only" | "excluded";
}

export interface CollectedFile extends FileChange {
  plies: RawPly[];
}

export interface CollectedMove {
  sha: string;
  message: string;
  files: CollectedFile[];
  skipped: SkippedFile[];
}

export function movePlies(move: CollectedMove): RawPly[] {
  return move.files.flatMap((f) => f.plies);
}

export function collectFile(change: FileChange): CollectedFile {
  return { ...change, plies: buildPlies(change) };
}

/** `filter`: rutas a analizar (include/exclude de la configuración). */
export async function collectPlies(game: RawGame, filter?: (path: string) => boolean): Promise<CollectedMove[]> {
  return Promise.all(
    game.moves.map(async (move) => {
      const skipped: SkippedFile[] = [];
      const analyzable = move.files.filter((file) => {
        const path = file.newPath ?? file.oldPath!;
        const reason: SkippedFile["reason"] | null = file.binary
          ? "binary"
          : filter && !filter(path)
            ? "excluded"
            : !isAnalyzable(path)
            ? "not-analyzable"
            : file.hunks.length === 0
              ? "rename-only"
              : null;
        if (reason) skipped.push({ path, reason });
        return reason === null;
      });

      // Las lecturas son independientes: se hacen en paralelo.
      const files = await Promise.all(
        analyzable.map(async (file): Promise<CollectedFile> => {
          const [before, after] = await Promise.all([
            file.oldPath === null ? null : readFileAt(game.root, move.beforeRev, file.oldPath),
            file.newPath === null ? null : readFileAt(game.root, move.afterRev, file.newPath),
          ]);
          return collectFile({ filePath: file.newPath ?? file.oldPath!, status: file.status, before, after, hunks: file.hunks });
        }),
      );

      return { sha: move.sha, message: move.message, files, skipped };
    }),
  );
}

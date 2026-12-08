/**
 * Escritura de los archivos que genera la CLI (reportes, intercambio con el agente).
 *
 * `.codechess/` vive dentro de un repositorio que puede ser ajeno: si alguien versiona
 * `.codechess` (o un archivo dentro) como enlace simbólico, escribir ahí terminaría fuera
 * del repo. Además, lo que se guarda ahí contiene código, así que la carpeta se ignora
 * en git desde que se crea.
 */
import { existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

export const OUTPUT_DIR = ".codechess";

export class OutputError extends Error {
  override name = "OutputError";
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep);
}

/** Lanza OutputError si algún tramo existente entre `base` y `target` es un enlace simbólico. */
function assertNoSymlinks(base: string, target: string): void {
  let current = base;
  for (const part of relative(base, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    if (!existsSync(current) && !isBrokenLink(current)) return;
    if (lstatSync(current).isSymbolicLink()) {
      throw new OutputError(`${current} es un enlace simbólico: por seguridad, CodeChess no escribe a través de él.`);
    }
  }
}

function isBrokenLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Crea `.codechess/.gitignore` si no existe. Un enlace simbólico ahí (aunque esté roto)
 * haría que el archivo se cree fuera del repo: se rechaza. `wx` (O_EXCL) tampoco sigue
 * enlaces, por si aparece uno entre la comprobación y la escritura.
 */
function writeGitignore(ignore: string): void {
  if (isBrokenLink(ignore)) {
    throw new OutputError(`${ignore} es un enlace simbólico: por seguridad, CodeChess no escribe a través de él.`);
  }
  try {
    writeFileSync(ignore, "# Generado por CodeChess: los reportes contienen código del repositorio.\n*\n", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

/**
 * Escribe `content` en `out`. Si el archivo queda dentro de `<root>/.codechess`, comprueba
 * que no haya enlaces simbólicos en el camino y crea `.codechess/.gitignore` (con `*`).
 */
export function writeOutput(root: string, out: string, content: string): void {
  const dir = join(root, OUTPUT_DIR);
  if (isInside(dir, out)) {
    assertNoSymlinks(root, out);
    mkdirSync(dirname(out), { recursive: true });
    writeGitignore(join(dir, ".gitignore"));
  } else {
    mkdirSync(dirname(out), { recursive: true });
  }
  writeFileSync(out, content, { mode: 0o600 });
}

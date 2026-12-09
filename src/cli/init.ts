/**
 * `codechess-analyzer init`: crea `codechess.config.json` en la raíz del repositorio con
 * todas las opciones y sus valores por defecto.
 */
import { existsSync, lstatSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_FILE, defaultConfigFile } from "../config/config.js";
import { PACKAGE_NAME } from "../package-info.js";

export class InitError extends Error {
  override name = "InitError";
}

/**
 * `$schema` del archivo: la copia instalada en el proyecto si existe (funciona sin red),
 * o la de unpkg fijada a esta versión.
 */
export function schemaUrlFor(root: string, version: string): string {
  const local = join(root, "node_modules", ...PACKAGE_NAME.split("/"), "schema", "config.json");
  return existsSync(local)
    ? `./node_modules/${PACKAGE_NAME}/schema/config.json`
    : `https://unpkg.com/${PACKAGE_NAME}@${version}/schema/config.json`;
}

export interface InitResult {
  path: string;
  schemaUrl: string;
  /** true si reemplazó un archivo existente (--force). */
  replaced: boolean;
}

export function writeInitialConfig(root: string, opts: { force: boolean; version: string }): InitResult {
  const path = join(root, CONFIG_FILE);
  let exists = false;
  try {
    const stat = lstatSync(path);
    exists = true;
    // Un enlace simbólico haría escribir fuera del repositorio: no se sigue, ni con --force.
    if (stat.isSymbolicLink()) {
      throw new InitError(`${CONFIG_FILE} es un enlace simbólico: por seguridad, CodeChess no escribe a través de él.`);
    }
  } catch (err) {
    if (err instanceof InitError) throw err;
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (exists && !opts.force) {
    throw new InitError(
      `Ya existe ${CONFIG_FILE} en ${root}. Para reemplazarlo por la configuración por defecto, repite con --force.`,
    );
  }
  const schemaUrl = schemaUrlFor(root, opts.version);
  const content = `${JSON.stringify(defaultConfigFile(schemaUrl), null, 2)}\n`;
  writeFileSync(path, content, { flag: exists ? "w" : "wx" });
  return { path, schemaUrl, replaced: exists };
}

/**
 * Integración con el ESLint del proyecto analizado (LINT-001).
 * Se usa el ESLint que el proyecto tiene instalado y su propia configuración;
 * CodeChess no impone reglas de estilo.
 */
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { LintMessage } from "../rules/types.js";

export interface IntegrationStatus {
  available: boolean;
  detail: string;
}

interface EslintInstance {
  findConfigFile(): Promise<string | undefined>;
  isPathIgnored(path: string): Promise<boolean>;
  lintText(code: string, opts: { filePath: string; warnIgnored: boolean }): Promise<Array<{ messages: LintMessage[] }>>;
}

interface EslintModule {
  loadESLint?: () => Promise<new (opts: { cwd: string }) => EslintInstance>;
  ESLint?: { version?: string };
}

export class EslintRunner {
  private constructor(
    private readonly root: string,
    private readonly eslint: EslintInstance,
  ) {}

  /** Busca ESLint desde la raíz del proyecto. Nunca lanza: informa por qué no está disponible. */
  static async create(root: string): Promise<{ runner: EslintRunner | null; status: IntegrationStatus }> {
    let mod: EslintModule;
    try {
      const entry = createRequire(join(root, "package.json")).resolve("eslint");
      mod = (await import(pathToFileURL(entry).href)) as EslintModule;
    } catch {
      return { runner: null, status: { available: false, detail: "no instalado en el proyecto" } };
    }
    if (typeof mod.loadESLint !== "function") {
      return { runner: null, status: { available: false, detail: "versión no compatible (se requiere ESLint ≥ 9)" } };
    }
    try {
      const ESLint = await mod.loadESLint();
      const eslint = new ESLint({ cwd: root });
      const config = await eslint.findConfigFile();
      // ESLint busca la configuración también en las carpetas superiores: una que esté
      // fuera del repositorio (p. ej. en la carpeta personal) no es la del proyecto.
      const rel = config ? relative(root, config) : "..";
      if (!config || rel.startsWith("..") || isAbsolute(rel)) {
        return { runner: null, status: { available: false, detail: "sin archivo de configuración" } };
      }
      const version = mod.ESLint?.version ?? "?";
      return { runner: new EslintRunner(root, eslint), status: { available: true, detail: `v${version}` } };
    } catch (err) {
      return { runner: null, status: { available: false, detail: `error al iniciar: ${(err as Error).message}` } };
    }
  }

  /** `files`: ruta relativa → contenido. Devuelve los mensajes por archivo. */
  async lint(files: ReadonlyMap<string, string>): Promise<{ messages: Map<string, LintMessage[]>; errors: string[] }> {
    const messages = new Map<string, LintMessage[]>();
    const errors: string[] = [];
    await Promise.all(
      [...files].map(async ([rel, text]) => {
        const filePath = resolve(this.root, rel);
        try {
          if (await this.eslint.isPathIgnored(filePath)) return;
          const results = await this.eslint.lintText(text, { filePath, warnIgnored: false });
          messages.set(
            rel,
            results.flatMap((r) => r.messages),
          );
        } catch (err) {
          errors.push(`ESLint falló en ${rel}: ${(err as Error).message.split("\n")[0]}`);
        }
      }),
    );
    return { messages, errors };
  }
}

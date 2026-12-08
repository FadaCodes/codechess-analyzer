/**
 * Información de tipos para las reglas que la necesitan (ROB-FLOAT-001, TS-DIAG-001).
 *
 * Cada archivo cambiado se asigna al tsconfig que realmente lo incluye: se busca
 * desde su carpeta hacia la raíz y se siguen las `references` de los tsconfig de
 * tipo "solución" (`files: []` + `references`). Los archivos de un mismo proyecto
 * comparten un ts.Program, con su contenido servido desde memoria (la revisión
 * analizada) y el resto del proyecto leído desde disco.
 *
 * Los diagnósticos (TS-DIAG-001) solo se consideran fiables si el archivo pertenece
 * a un tsconfig del proyecto y las dependencias están instaladas (hay node_modules).
 * Sin eso, TypeScript reporta errores del entorno, no del cambio.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import type { FileTypes, TypeInfo } from "../rules/types.js";

const DEFAULT_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  strict: true,
  allowJs: true,
  esModuleInterop: true,
};

/** Opciones forzadas: solo análisis, nunca emisión ni builds incrementales. */
function analysisOptions(options: ts.CompilerOptions): ts.CompilerOptions {
  const { tsBuildInfoFile: _, ...rest } = options;
  return {
    ...rest,
    noEmit: true,
    skipLibCheck: true,
    allowJs: true,
    checkJs: false,
    incremental: false,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
  };
}

interface Project {
  key: string;
  /** Ruta del tsconfig que incluye el archivo; null = opciones por defecto. */
  configPath: string | null;
  options: ts.CompilerOptions;
  dependenciesInstalled: boolean;
  previous?: ts.Program;
}

export interface TypeUsage {
  /** Archivos cuyos diagnósticos son fiables. */
  available: number;
  /** Archivos con tsconfig pero sin dependencias instaladas. */
  noDependencies: number;
  /** Archivos que ningún tsconfig incluye. */
  noConfig: number;
  /** tsconfig usados (relativos a la raíz). */
  projects: Set<string>;
}

const norm = (p: string) => resolve(p).split(sep).join("/");

export class TypeProgramFactory {
  private readonly parsedConfigs = new Map<string, ts.ParsedCommandLine | null>();
  private readonly projects = new Map<string, Project>();
  private readonly owners = new Map<string, Project>();
  readonly usage: TypeUsage = { available: 0, noDependencies: 0, noConfig: 0, projects: new Set() };

  constructor(private readonly root: string) {}

  private parse(configPath: string): ts.ParsedCommandLine | null {
    if (!this.parsedConfigs.has(configPath)) {
      let parsed: ts.ParsedCommandLine | null;
      try {
        parsed =
          ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }) ??
          null;
      } catch {
        parsed = null;
      }
      this.parsedConfigs.set(configPath, parsed);
    }
    return this.parsedConfigs.get(configPath)!;
  }

  /** Busca, siguiendo `references`, el tsconfig cuyo conjunto de archivos incluye `file`. */
  private findOwner(configPath: string, file: string, depth: number): { configPath: string; parsed: ts.ParsedCommandLine } | null {
    const parsed = this.parse(configPath);
    if (!parsed) return null;
    if (parsed.fileNames.some((f) => norm(f) === file)) return { configPath, parsed };
    if (depth >= 3) return null;
    for (const ref of parsed.projectReferences ?? []) {
      const refPath = existsSync(ref.path) && statSync(ref.path).isDirectory() ? join(ref.path, "tsconfig.json") : ref.path;
      if (!existsSync(refPath)) continue;
      const found = this.findOwner(refPath, file, depth + 1);
      if (found) return found;
    }
    return null;
  }

  private dependenciesInstalled(fromDir: string): boolean {
    let dir = fromDir;
    for (;;) {
      if (existsSync(join(dir, "node_modules"))) return true;
      if (resolve(dir) === resolve(this.root)) return false;
      const parent = dirname(dir);
      if (parent === dir || !resolve(parent).startsWith(resolve(this.root))) return false;
      dir = parent;
    }
  }

  private projectFor(rel: string): Project {
    const abs = norm(join(this.root, rel));
    const cached = this.owners.get(abs);
    if (cached) return cached;

    let owner: { configPath: string; parsed: ts.ParsedCommandLine } | null = null;
    let dir = dirname(resolve(this.root, rel));
    for (;;) {
      const candidate = join(dir, "tsconfig.json");
      if (existsSync(candidate)) owner = this.findOwner(candidate, abs, 0);
      if (owner || resolve(dir) === resolve(this.root)) break;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }

    const key = owner?.configPath ?? "<default>";
    let project = this.projects.get(key);
    if (!project) {
      project = owner
        ? {
            key,
            configPath: owner.configPath,
            options: analysisOptions(owner.parsed.options),
            dependenciesInstalled: this.dependenciesInstalled(dirname(owner.configPath)),
          }
        : { key, configPath: null, options: analysisOptions(DEFAULT_OPTIONS), dependenciesInstalled: false };
      this.projects.set(key, project);
    }
    this.owners.set(abs, project);
    return project;
  }

  /** `files`: ruta relativa a `root` → contenido en la revisión analizada. */
  create(files: ReadonlyMap<string, string>): TypeInfo {
    const groups = new Map<Project, Map<string, string>>();
    for (const [rel, text] of files) {
      const p = this.projectFor(rel);
      const g = groups.get(p) ?? new Map<string, string>();
      g.set(rel, text);
      groups.set(p, g);
    }

    const byFile = new Map<string, { program: ts.Program; project: Project }>();
    for (const [project, group] of groups) {
      const program = this.createProgram(project, group);
      for (const rel of group.keys()) byFile.set(rel, { program, project });
    }

    const usage = this.usage;
    const root = this.root;
    const counted = new Set<string>();
    return {
      forFile(rel: string): FileTypes | null {
        const entry = byFile.get(rel);
        if (!entry) return null;
        const sourceFile = entry.program.getSourceFile(resolve(root, rel));
        if (!sourceFile) return null;
        const { project, program } = entry;
        const availability: FileTypes["diagnosticsAvailability"] =
          project.configPath === null ? "no-config" : project.dependenciesInstalled ? "available" : "no-dependencies";
        let diagnostics: readonly ts.Diagnostic[] | undefined;
        return {
          checker: program.getTypeChecker(),
          sourceFile,
          diagnosticsAvailability: availability,
          project: project.configPath === null ? null : relative(root, project.configPath),
          diagnostics() {
            // Se cuenta una vez por archivo, para el estado de la integración.
            if (!counted.has(rel)) {
              counted.add(rel);
              if (availability === "available") usage.available++;
              else if (availability === "no-dependencies") usage.noDependencies++;
              else usage.noConfig++;
              if (project.configPath) usage.projects.add(relative(root, project.configPath));
            }
            if (availability !== "available") return [];
            diagnostics ??= [...program.getSyntacticDiagnostics(sourceFile), ...program.getSemanticDiagnostics(sourceFile)];
            return diagnostics;
          },
        };
      },
    };
  }

  private createProgram(project: Project, files: ReadonlyMap<string, string>): ts.Program {
    const memory = new Map([...files].map(([rel, text]) => [resolve(this.root, rel), text]));
    const host = ts.createCompilerHost(project.options, true);
    const { fileExists, readFile, getSourceFile } = host;
    host.fileExists = (f) => memory.has(resolve(f)) || fileExists.call(host, f);
    host.readFile = (f) => memory.get(resolve(f)) ?? readFile.call(host, f);
    host.getSourceFile = (f, lang, onError, shouldCreate) => {
      const text = memory.get(resolve(f));
      return text !== undefined
        ? ts.createSourceFile(f, text, lang, true)
        : getSourceFile.call(host, f, lang, onError, shouldCreate);
    };
    const program = ts.createProgram({
      rootNames: [...memory.keys()],
      options: project.options,
      host,
      ...(project.previous ? { oldProgram: project.previous } : {}),
    });
    project.previous = program;
    return program;
  }
}

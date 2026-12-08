import type ts from "typescript";
import type { Fix, LineRange, MoveNature, Severity } from "../core/schema.js";
import type { RawPly } from "../plies/build-plies.js";

/** Un archivo parseado en un lado del movimiento (antes o después). */
export interface SourceView {
  text: string;
  lines: string[];
  sf: ts.SourceFile;
}

export interface FileInfo {
  path: string;
  isTest: boolean;
  /** TS o TSX (en JS no hay anotaciones de tipo). */
  isTypeScript: boolean;
}

/** Mensaje de ESLint (subconjunto estable de `Linter.LintMessage`). */
export interface LintMessage {
  ruleId: string | null;
  severity: 1 | 2;
  message: string;
  line: number;
  endLine?: number | undefined;
  fatal?: boolean | undefined;
}

export interface MoveFile {
  info: FileInfo;
  before: SourceView | null;
  after: SourceView | null;
  addedLines: number[];
  /** Mensajes de ESLint del lado "después", si la integración está disponible. */
  lint?: readonly LintMessage[];
}

export interface MoveInfo {
  message: string;
  files: Map<string, MoveFile>;
  /** Reglas activas en este análisis (para evitar duplicar hallazgos de ESLint). */
  activeRuleIds: ReadonlySet<string>;
}

/** Información de tipos de un archivo del lado "después". */
export interface FileTypes {
  checker: ts.TypeChecker;
  /** El SourceFile dentro del programa (sus nodos sirven con `checker`). */
  sourceFile: ts.SourceFile;
  /** tsconfig que incluye el archivo, relativo a la raíz (null = opciones por defecto). */
  project: string | null;
  /**
   * Si los diagnósticos son fiables: el archivo pertenece a un tsconfig del proyecto
   * y las dependencias están instaladas.
   */
  diagnosticsAvailability: "available" | "no-config" | "no-dependencies";
  /** Diagnósticos sintácticos y semánticos (vacío si no son fiables). */
  diagnostics(): readonly ts.Diagnostic[];
}

/** Información de tipos del movimiento (se crea solo si una regla la pide). */
export interface TypeInfo {
  forFile(path: string): FileTypes | null;
}

export interface RuleContext {
  ply: RawPly;
  file: FileInfo;
  /** Lado analizado: "después" normalmente; "antes" para detectar correcciones. */
  side: "before" | "after";
  source: SourceView;
  /** Líneas de la jugada cambiadas en el lado analizado. */
  changedLines: ReadonlySet<number>;
  before: SourceView | null;
  after: SourceView | null;
  move: MoveInfo;
  types(): TypeInfo | null;
}

export interface RuleHit {
  range: LineRange;
  evidence: string;
  explanation: string;
  suggestion?: string;
  /** Sobrescribe la confianza de la regla (p. ej. heurística sin tipos). */
  confidence?: number;
  /** Sobrescribe la severidad (p. ej. error o warning de ESLint). La configuración gana sobre esto. */
  severity?: Severity;
  /** Arreglo automático seguro, si la regla puede proponerlo (ADR-007). */
  fix?: Fix;
}

export interface RuleDefinition {
  id: string;
  kind: "negative" | "positive";
  title: string;
  severity: Severity;
  confidence: number;
  /** Elegible para bloquear en modo `balanced` (ADR-002). */
  blocking: boolean;
  natures?: MoveNature[];
  check(ctx: RuleContext): RuleHit[];
}

/**
 * Qué salida produce `review`: el formato principal y si, además, se guarda el HTML.
 */
export type ReportFormat = "pretty" | "json" | "html";

export interface FormatInput {
  /** --format explícito. */
  format?: ReportFormat;
  /** --open: abrir el HTML en el navegador. */
  open: boolean;
  /** report.format de la configuración. */
  configFormat: ReportFormat;
}

/** `--format` si se da; si no, `--open` implica html; si no, el de la configuración. */
export function resolveFormat(input: FormatInput): ReportFormat {
  return input.format ?? (input.open ? "html" : input.configFormat);
}

export interface AiRunInput {
  /** --ai o CODECHESS_AI=1. */
  ai: boolean;
  dryRun: boolean;
  aiExport: boolean;
  aiImport: boolean;
}

/** ¿Hubo una evaluación real con IA (no una simulación ni una exportación)? */
export function evaluatesWithAi(run: AiRunInput): boolean {
  if (run.dryRun || run.aiExport) return false;
  return run.ai || run.aiImport;
}

/**
 * Con una evaluación real de IA y salida en la terminal, también se guarda el HTML: así
 * no hay que repetir la evaluación (que tarda) para verlo en el navegador. Con json no,
 * porque esa salida es para otras herramientas.
 */
export function writesExtraHtml(format: ReportFormat, run: AiRunInput): boolean {
  return format === "pretty" && evaluatesWithAi(run);
}

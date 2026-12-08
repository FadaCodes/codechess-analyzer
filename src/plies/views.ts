/**
 * Vista "antes → después" de una jugada para el reporte HTML (ADR-007).
 * Alinea la región del símbolo en ambas versiones con un diff de líneas (LCS)
 * y pliega los tramos largos sin cambios.
 */
import type { AnalysisFinding, BestMove, LineRange } from "../core/schema.js";
import type { RawPly } from "./build-plies.js";
import { symbolRanges } from "./build-plies.js";
import type { CollectedFile } from "./collect.js";

export type RowKind = "context" | "removed" | "added" | "gap";

export interface ViewRow {
  kind: RowKind;
  /** Número de línea en el archivo anterior (context/removed). */
  oldNo?: number;
  /** Número de línea en el archivo nuevo (context/added). */
  newNo?: number;
  text: string;
  /** Para filas "gap": cuántas líneas sin cambios se ocultaron. */
  hidden?: number;
}

/**
 * Sugerencia para el cuadro "Sugerido" del reporte: el código jugado (`from`) se
 * reacomoda, como piezas de ajedrez, hasta la jugada sugerida (`to`). ADR-007.
 */
export interface SuggestedView {
  /** "best-move" para la IA; el id del hallazgo para los arreglos de reglas. */
  id: string;
  source: "rule" | "ai";
  description: string;
  /** Código jugado: la región "después" del símbolo. */
  from: string;
  /** Código sugerido. */
  to: string;
  /** Línea del archivo nuevo donde empieza `from` (referencia para el usuario). */
  startLine: number;
}

export interface PlyView {
  plyId: string;
  rows: ViewRow[];
  /** Sugerencias: primero la mejor jugada de la IA (si trae código), luego los arreglos de reglas. */
  suggestions: SuggestedView[];
}

/** Líneas sin cambios que se muestran alrededor de cada cambio. */
export const CONTEXT_LINES = 3;
/** Un tramo sin cambios más largo que esto se pliega. */
export const FOLD_THRESHOLD = 6;
/** Por encima de este tamaño no se hace LCS (O(n·m)). */
const LCS_LIMIT = 400;

function slice(lines: string[], range: LineRange | null): Array<{ no: number; text: string }> {
  if (!range) return [];
  const out: Array<{ no: number; text: string }> = [];
  for (let n = range.startLine; n <= Math.min(range.endLine, lines.length); n++) out.push({ no: n, text: lines[n - 1] ?? "" });
  return out;
}

/** Diff de líneas por subsecuencia común más larga. */
export function diffLines(
  before: Array<{ no: number; text: string }>,
  after: Array<{ no: number; text: string }>,
): ViewRow[] {
  const n = before.length;
  const m = after.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = before[i]!.text === after[j]!.text ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const rows: ViewRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i]!.text === after[j]!.text) {
      rows.push({ kind: "context", oldNo: before[i]!.no, newNo: after[j]!.no, text: after[j]!.text });
      i++;
      j++;
    } else if (j < m && (i === n || dp[i]![j + 1]! >= dp[i + 1]![j]!)) {
      rows.push({ kind: "added", newNo: after[j]!.no, text: after[j]!.text });
      j++;
    } else {
      rows.push({ kind: "removed", oldNo: before[i]!.no, text: before[i]!.text });
      i++;
    }
  }
  return rows;
}

/** Diff sin LCS para regiones enormes: usa las líneas que git marcó como cambiadas. */
function diffByMarks(
  before: Array<{ no: number; text: string }>,
  after: Array<{ no: number; text: string }>,
  removed: ReadonlySet<number>,
  added: ReadonlySet<number>,
): ViewRow[] {
  const rows: ViewRow[] = [];
  for (const b of before) if (removed.has(b.no)) rows.push({ kind: "removed", oldNo: b.no, text: b.text });
  for (const a of after) rows.push(added.has(a.no) ? { kind: "added", newNo: a.no, text: a.text } : { kind: "context", newNo: a.no, text: a.text });
  return rows;
}

/** Pliega los tramos de contexto largos dejando CONTEXT_LINES alrededor de cada cambio. */
export function foldContext(rows: ViewRow[]): ViewRow[] {
  const changed = rows.map((r) => r.kind !== "context");
  if (!changed.some(Boolean)) return rows;
  const keep = rows.map((_, idx) => {
    for (let d = -CONTEXT_LINES; d <= CONTEXT_LINES; d++) if (changed[idx + d]) return true;
    return false;
  });
  const out: ViewRow[] = [];
  let run: ViewRow[] = [];
  const flush = () => {
    if (run.length > FOLD_THRESHOLD) out.push({ kind: "gap", text: "", hidden: run.length });
    else out.push(...run);
    run = [];
  };
  rows.forEach((r, idx) => {
    if (keep[idx]) {
      flush();
      out.push(r);
    } else {
      run.push(r);
    }
  });
  flush();
  return out;
}

/**
 * Aplica las ediciones de un arreglo (por número de línea del archivo nuevo) a las
 * líneas jugadas. `text: null` borra la línea; las ediciones fuera del rango se ignoran.
 */
export function applyFix(lines: ReadonlyArray<{ no: number; text: string }>, fix: NonNullable<AnalysisFinding["fix"]>): string {
  const edits = new Map(fix.edits.map((e) => [e.line, e.text]));
  return lines
    .flatMap((l) => {
      const edit = edits.get(l.no);
      if (edit === undefined) return [l.text];
      return edit === null ? [] : [edit];
    })
    .join("\n");
}

export function buildPlyView(
  file: CollectedFile,
  ply: RawPly,
  findings: readonly AnalysisFinding[] = [],
  bestMove?: BestMove,
): PlyView {
  const beforeLines = file.before?.split("\n") ?? [];
  const afterLines = file.after?.split("\n") ?? [];

  let beforeRange: LineRange | null = null;
  let afterRange: LineRange | null = null;

  if (ply.symbolKind === "file-deleted") {
    beforeRange = { startLine: 1, endLine: beforeLines.length };
  } else if (ply.symbolKind === "hunk") {
    if (ply.addedLines.length > 0) afterRange = ply.range;
    if (ply.removedLines.length > 0) {
      beforeRange = { startLine: Math.min(...ply.removedLines), endLine: Math.max(...ply.removedLines) };
    }
  } else {
    afterRange = file.after === null ? null : (symbolRanges(file.after, file.filePath).get(ply.symbol) ?? null);
    beforeRange = file.before === null ? null : (symbolRanges(file.before, file.filePath).get(ply.symbol) ?? null);
    if (!afterRange && ply.addedLines.length > 0) afterRange = ply.range;
  }

  const before = slice(beforeLines, beforeRange);
  const after = slice(afterLines, afterRange);
  const raw =
    before.length <= LCS_LIMIT && after.length <= LCS_LIMIT
      ? diffLines(before, after)
      : diffByMarks(before, after, new Set(ply.removedLines), new Set(ply.addedLines));
  const rows = foldContext(raw);

  // Las sugerencias parten de lo jugado: sin versión "después" (archivo borrado) no hay.
  const suggestions: SuggestedView[] = [];
  if (after.length > 0) {
    const from = after.map((l) => l.text).join("\n");
    const startLine = after[0]!.no;
    const code = bestMove?.code?.replace(/\s+$/, "");
    if (code) {
      suggestions.push({ id: "best-move", source: "ai", description: bestMove!.description, from, to: code, startLine });
    }
    for (const f of findings) {
      if (!f.fix) continue;
      suggestions.push({ id: f.id, source: "rule", description: f.fix.description, from, to: applyFix(after, f.fix), startLine });
    }
  }

  return { plyId: ply.id, rows, suggestions };
}

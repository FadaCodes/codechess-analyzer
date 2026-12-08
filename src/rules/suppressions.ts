/**
 * Supresión de hallazgos con comentarios (ADR-004 §2). El motivo es obligatorio:
 *
 *   // codechess-ignore-next-line ROB-CATCH-001: el error se registra en el middleware
 *   foo(); // codechess-ignore-line DEBUG-001: salida intencional de la CLI
 *
 * Se pueden listar varias reglas separadas por comas. Una supresión sin motivo
 * no tiene efecto y genera un aviso.
 */
import type ts from "typescript";
import { commentsOf } from "./util.js";

const DIRECTIVE = /codechess-ignore-(next-line|line)\s+([A-Z][A-Z0-9-]*(?:\s*,\s*[A-Z][A-Z0-9-]*)*)\s*(?::\s*(.*?))?\s*(?:\*\/)?$/;

export interface Suppression {
  ruleId: string;
  line: number;
  reason: string;
}

export interface SuppressionIndex {
  /** Motivo de la supresión, si la regla está suprimida en esa línea. */
  reasonFor(ruleId: string, line: number): string | undefined;
  /** Directivas sin motivo (no tienen efecto). */
  problems: string[];
}

export function parseSuppressions(sf: ts.SourceFile, filePath: string): SuppressionIndex {
  const byLine = new Map<number, Map<string, string>>();
  const problems: string[] = [];

  for (const c of commentsOf(sf)) {
    const m = DIRECTIVE.exec(c.text.replace(/^\/[/*]\s*/, ""));
    if (!m) continue;
    const reason = m[3]?.trim() ?? "";
    if (reason === "") {
      problems.push(
        `${filePath}:${c.startLine}: la supresión no tiene motivo y se ignora (formato: codechess-ignore-${m[1]} REGLA: motivo).`,
      );
      continue;
    }
    const line = m[1] === "next-line" ? c.endLine + 1 : c.startLine;
    const rules = byLine.get(line) ?? new Map<string, string>();
    for (const id of m[2]!.split(",")) rules.set(id.trim(), reason);
    byLine.set(line, rules);
  }

  return { reasonFor: (ruleId, line) => byLine.get(line)?.get(ruleId), problems };
}

/**
 * Reglas que integran herramientas del proyecto: TypeScript y ESLint (ADR-003).
 * Solo reportan problemas en las líneas cambiadas.
 */
import ts from "typescript";
import type { Severity } from "../core/schema.js";
import type { RuleDefinition, RuleHit } from "./types.js";
import { lineOf } from "./util.js";

// ---------------------------------------------------------------------------
// TS-DIAG-001
// ---------------------------------------------------------------------------

/**
 * Errores que dependen del entorno (dependencias sin instalar, tipos ausentes)
 * y no de la calidad del cambio: no se reportan.
 */
const ENVIRONMENT_CODES = new Set([
  2307, // Cannot find module
  2792, // Cannot find module (sugerencia de moduleResolution)
  7016, // Could not find a declaration file for module
  2688, // Cannot find type definition file
  2591, // Cannot find name 'require'/'process' (falta @types/node)
  2580, // Cannot find name 'require' (falta @types/node)
]);

export const typescriptDiagnostics: RuleDefinition = {
  id: "TS-DIAG-001",
  kind: "negative",
  title: "Error de compilación de TypeScript",
  severity: "high",
  confidence: 0.95,
  blocking: false,
  check(ctx) {
    if (ctx.side !== "after" || !ctx.file.isTypeScript) return [];
    const file = ctx.types()?.forFile(ctx.file.path);
    if (!file) return [];
    // Sin el tsconfig que incluye el archivo, o sin dependencias instaladas,
    // TypeScript reporta errores del entorno y no del cambio: no se reporta nada.
    const diagnostics = file.diagnostics();
    if (file.diagnosticsAvailability !== "available") return [];
    const sf = file.sourceFile;

    const hits: RuleHit[] = [];
    for (const d of diagnostics) {
      if (d.category !== ts.DiagnosticCategory.Error || d.start === undefined || d.file !== sf) continue;
      if (ENVIRONMENT_CODES.has(d.code)) continue;
      const startLine = lineOf(sf, d.start);
      if (!ctx.changedLines.has(startLine)) continue;
      const endLine = lineOf(sf, d.start + (d.length ?? 0));
      const message = ts.flattenDiagnosticMessageText(d.messageText, "\n");
      hits.push({
        range: { startLine, endLine },
        evidence: `TS${d.code}: ${message.split("\n")[0]}`,
        explanation: "El código añadido no compila con la configuración del proyecto (tsconfig.json).",
        suggestion: message.includes("\n") ? message : "Corregir el error de tipos antes de hacer commit.",
      });
    }
    return hits;
  },
};

// ---------------------------------------------------------------------------
// LINT-001
// ---------------------------------------------------------------------------

/**
 * Reglas de ESLint que cubren lo mismo que una regla propia. Si la propia está
 * activa, el hallazgo de ESLint se omite para no duplicarlo (ADR-003, criterio 3).
 */
export const ESLINT_EQUIVALENTS: Readonly<Record<string, string>> = {
  "no-console": "DEBUG-001",
  "no-debugger": "DEBUG-001",
  "no-empty": "ROB-CATCH-001",
  "no-await-in-loop": "PERF-AWAIT-001",
  "@typescript-eslint/no-explicit-any": "TYPE-ANY-001",
  "@typescript-eslint/ban-ts-comment": "TYPE-ANY-001",
  "@typescript-eslint/no-floating-promises": "ROB-FLOAT-001",
  "vitest/no-focused-tests": "TEST-ONLY-001",
  "jest/no-focused-tests": "TEST-ONLY-001",
  "mocha/no-exclusive-tests": "TEST-ONLY-001",
};

export const eslintMessages: RuleDefinition = {
  id: "LINT-001",
  kind: "negative",
  title: "Problema reportado por ESLint",
  severity: "medium",
  confidence: 0.9,
  blocking: false,
  check(ctx) {
    if (ctx.side !== "after") return [];
    const messages = ctx.move.files.get(ctx.file.path)?.lint;
    if (!messages) return [];

    const hits: RuleHit[] = [];
    for (const m of messages) {
      // Los errores de parseo los cubre TS-DIAG-001; sin ruleId no hay regla que citar.
      if (m.fatal || m.ruleId === null) continue;
      if (!ctx.changedLines.has(m.line)) continue;
      const equivalent = ESLINT_EQUIVALENTS[m.ruleId];
      if (equivalent && ctx.move.activeRuleIds.has(equivalent)) continue;
      const severity: Severity = m.severity === 2 ? "medium" : "low";
      hits.push({
        range: { startLine: m.line, endLine: Math.max(m.line, m.endLine ?? m.line) },
        evidence: `eslint(${m.ruleId}): ${m.message}`,
        explanation: `La configuración de ESLint del proyecto marca esta línea como ${m.severity === 2 ? "error" : "advertencia"}.`,
        severity,
      });
    }
    return hits;
  },
};

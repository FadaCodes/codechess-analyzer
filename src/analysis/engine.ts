/**
 * Motor de reglas: ejecuta el catálogo sobre cada jugada de un movimiento y
 * devuelve hallazgos normalizados (AnalysisFinding).
 */
import type { AnalysisFinding } from "../core/schema.js";
import { isTypeScriptPath, parseSource } from "../plies/build-plies.js";
import type { CollectedMove } from "../plies/collect.js";
import { BUILTIN_RULES, CORR_FIX_RULE_ID } from "../rules/index.js";
import type {
  LintMessage,
  MoveFile,
  MoveInfo,
  RuleContext,
  RuleDefinition,
  RuleHit,
  SourceView,
  TypeInfo,
} from "../rules/types.js";
import { redactSecrets } from "../rules/redact.js";
import { parseSuppressions } from "../rules/suppressions.js";
import { isTestFile } from "../rules/util.js";
import { impactOf } from "./impact.js";
import { TypeProgramFactory } from "./types-program.js";

export interface EngineOptions {
  /** Raíz desde la que se resuelven imports y tsconfig para la información de tipos. */
  root: string;
  rules?: readonly RuleDefinition[];
  /** Fábrica compartida entre movimientos de una partida (reutiliza el programa anterior). */
  typeFactory?: TypeProgramFactory;
  /** Mensajes de ESLint por archivo, si la integración está disponible. */
  lint?: ReadonlyMap<string, readonly LintMessage[]>;
  /** Calcular CORR-FIX-001 (por defecto, sí). */
  corrFix?: boolean;
}

export interface SuppressedFinding {
  ruleId: string;
  filePath: string;
  line: number;
  reason: string;
}

export interface MoveFindings {
  /** Hallazgos por id de jugada. */
  byPly: Map<string, AnalysisFinding[]>;
  /** Hallazgos negativos omitidos por un comentario codechess-ignore. */
  suppressed: SuppressedFinding[];
  /** Avisos para el usuario (p. ej. supresiones sin motivo). */
  warnings: string[];
  /** Errores internos de reglas (no deben detener el análisis). */
  errors: string[];
}

/** Reglas cuyo hallazgo "antes" no cuenta como corrección (tienen su propia regla positiva). */
const NOT_A_FIX = new Set(["TYPE-ANY-001"]);

function view(text: string | null, path: string): SourceView | null {
  if (text === null) return null;
  return { text, lines: text.split("\n"), sf: parseSource(text, path) };
}

function toFinding(
  rule: Pick<RuleDefinition, "id" | "kind" | "severity" | "confidence">,
  hit: RuleHit,
  filePath: string,
  impact: number,
): AnalysisFinding {
  const confidence = hit.confidence ?? rule.confidence;
  return {
    id: `${rule.id}:${filePath}:${hit.range.startLine}`,
    ruleId: rule.id,
    provider: "static",
    kind: rule.kind,
    filePath,
    range: hit.range,
    severity: hit.severity ?? rule.severity,
    confidence,
    impact,
    confirmed: confidence >= 0.9,
    evidence: redactSecrets(hit.evidence).text,
    explanation: hit.explanation,
    ...(hit.suggestion === undefined ? {} : { suggestion: hit.suggestion }),
    ...(hit.fix === undefined ? {} : { fix: hit.fix }),
  };
}

export function runRules(move: CollectedMove, opts: EngineOptions): MoveFindings {
  const rules = opts.rules ?? BUILTIN_RULES;
  const negative = rules.filter((r) => r.kind === "negative");
  const positive = rules.filter((r) => r.kind === "positive");
  const errors: string[] = [];
  const warnings: string[] = [];
  const suppressed: SuppressedFinding[] = [];
  const byPly = new Map<string, AnalysisFinding[]>();

  const files = new Map<string, MoveFile>();
  for (const f of move.files) {
    files.set(f.filePath, {
      info: { path: f.filePath, isTest: isTestFile(f.filePath), isTypeScript: isTypeScriptPath(f.filePath) },
      before: view(f.before, f.filePath),
      after: view(f.after, f.filePath),
      addedLines: f.hunks.flatMap((h) => h.addedLines),
      ...(opts.lint?.has(f.filePath) ? { lint: opts.lint.get(f.filePath)! } : {}),
    });
  }
  const moveInfo: MoveInfo = { message: move.message, files, activeRuleIds: new Set(rules.map((r) => r.id)) };
  const factory = opts.typeFactory ?? new TypeProgramFactory(opts.root);

  let typeInfo: TypeInfo | null | undefined;
  const types = (): TypeInfo | null => {
    if (typeInfo === undefined) {
      const contents = new Map<string, string>();
      for (const f of move.files) if (f.after !== null) contents.set(f.filePath, f.after);
      try {
        typeInfo = factory.create(contents);
      } catch (err) {
        errors.push(`No se pudo crear la información de tipos: ${String(err)}`);
        typeInfo = null;
      }
    }
    return typeInfo;
  };

  const run = (list: readonly RuleDefinition[], ctx: RuleContext): Array<{ rule: RuleDefinition; hit: RuleHit }> =>
    list.flatMap((rule) => {
      try {
        return rule.check(ctx).map((hit) => ({ rule, hit }));
      } catch (err) {
        errors.push(`${rule.id} falló en ${ctx.file.path} (${ctx.ply.symbol}): ${String(err)}`);
        return [];
      }
    });

  for (const f of move.files) {
    const mf = files.get(f.filePath)!;
    const suppressions = mf.after ? parseSuppressions(mf.after.sf, f.filePath) : null;
    if (suppressions) warnings.push(...suppressions.problems);

    for (const ply of f.plies) {
      const findings: AnalysisFinding[] = [];
      const base = { ply, file: mf.info, before: mf.before, after: mf.after, move: moveInfo, types };

      const afterHits =
        mf.after && ply.addedLines.length > 0
          ? run(negative, { ...base, side: "after", source: mf.after, changedLines: new Set(ply.addedLines) })
          : [];
      const positiveHits = mf.after
        ? run(positive, { ...base, side: "after", source: mf.after, changedLines: new Set(ply.addedLines) })
        : [];

      for (const { rule, hit } of [...afterHits, ...positiveHits]) {
        const reason = rule.kind === "negative" ? suppressions?.reasonFor(rule.id, hit.range.startLine) : undefined;
        if (reason !== undefined) {
          suppressed.push({ ruleId: rule.id, filePath: f.filePath, line: hit.range.startLine, reason });
          continue;
        }
        findings.push(toFinding(rule, hit, f.filePath, impactOf(rule.id, f.filePath, ply, mf.after)));
      }

      // CORR-FIX-001: un problema que existía antes en esta jugada ya no aparece.
      if (opts.corrFix !== false && mf.before && ply.removedLines.length > 0) {
        const beforeHits = run(negative, {
          ...base,
          side: "before",
          source: mf.before,
          changedLines: new Set(ply.removedLines),
          types: () => null,
        });
        // Un problema suprimido sigue existiendo: no cuenta como corregido.
        const stillThere = new Set(afterHits.map((h) => h.rule.id));
        const fixed = new Map<string, RuleHit>();
        for (const { rule, hit } of beforeHits) {
          if (!stillThere.has(rule.id) && !NOT_A_FIX.has(rule.id) && !fixed.has(rule.id)) fixed.set(rule.id, hit);
        }
        for (const [ruleId, hit] of fixed) {
          findings.push(
            toFinding(
              { id: CORR_FIX_RULE_ID, kind: "positive", severity: "info", confidence: 0.8 },
              {
                range: ply.range,
                evidence: `Antes (${ruleId}, línea ${hit.range.startLine}): ${hit.evidence}`,
                explanation: `El movimiento elimina un problema que existía en esta jugada: ${hit.explanation}`,
              },
              f.filePath,
              impactOf(undefined, f.filePath, ply, mf.after),
            ),
          );
        }
      }

      byPly.set(ply.id, dedupeIds(findings));
    }
  }
  return { byPly, suppressed, warnings, errors };
}

function dedupeIds(findings: AnalysisFinding[]): AnalysisFinding[] {
  const seen = new Map<string, number>();
  return findings.map((f) => {
    const n = seen.get(f.id) ?? 0;
    seen.set(f.id, n + 1);
    return n === 0 ? f : { ...f, id: `${f.id}#${n + 1}` };
  });
}


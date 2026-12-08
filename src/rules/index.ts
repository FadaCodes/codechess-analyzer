import { eslintMessages, typescriptDiagnostics } from "./integrations.js";
import { guardClause, removesAny, testAccompanies } from "./positive.js";
import { awaitInLoop, debugLeftover, explicitAny, testOnly } from "./quality.js";
import { emptyCatch, floatingPromise } from "./robustness.js";
import { secretHighEntropy, secretKnownFormat } from "./security.js";
import type { RuleDefinition } from "./types.js";

/**
 * Catálogo de reglas del MVP (ADR-003).
 * CORR-FIX-001 no es una regla independiente: la calcula el motor comparando
 * los hallazgos negativos antes y después del movimiento.
 */
export const BUILTIN_RULES: readonly RuleDefinition[] = [
  secretKnownFormat,
  secretHighEntropy,
  typescriptDiagnostics,
  eslintMessages,
  emptyCatch,
  floatingPromise,
  awaitInLoop,
  explicitAny,
  debugLeftover,
  testOnly,
  guardClause,
  testAccompanies,
  removesAny,
];

export const CORR_FIX_RULE_ID = "CORR-FIX-001";

/** Todos los ids válidos en la configuración (incluye CORR-FIX-001). */
export const ALL_RULE_IDS: ReadonlySet<string> = new Set([...BUILTIN_RULES.map((r) => r.id), CORR_FIX_RULE_ID]);

export type { RuleDefinition, RuleContext, RuleHit } from "./types.js";

/**
 * Puerta de calidad sobre el corpus (ADR-005). Sin IA solo se exige lo que
 * las reglas deterministas pueden garantizar.
 */
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { type CaseResult, type CorpusMetrics, evaluateCorpus } from "./corpus.js";

let results: CaseResult[];
let metrics: CorpusMetrics;

beforeAll(async () => {
  ({ results, metrics } = await evaluateCorpus(resolve(import.meta.dirname, "../../corpus/cases")));
}, 60_000);

describe("corpus", () => {
  it("todas las jugadas etiquetadas se encuentran", () => {
    expect(metrics.unmappedPlies).toBe(0);
  });

  it("todas las reglas esperadas se disparan (recall)", () => {
    const missing = results.flatMap((r) => r.plies.flatMap((p) => p.missingRules.map((m) => `${r.id}: ${m}`)));
    expect(missing).toEqual([]);
  });

  it("ninguna regla prohibida se dispara", () => {
    const fired = results.flatMap((r) => r.plies.flatMap((p) => p.forbiddenFired.map((m) => `${r.id}: ${m}`)));
    expect(fired).toEqual([]);
  });

  it("Q6: ningún movimiento negativo se califica como positivo", () => {
    expect(metrics.negativeAsPositive).toBe(0);
  });

  it("toda clasificación queda a ±1 nivel de la etiqueta humana", () => {
    expect(metrics.moveWithinOne.hit).toBe(metrics.moveWithinOne.total);
  });
});

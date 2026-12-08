import { describe, expect, it } from "vitest";
import {
  AnalysisFindingSchema,
  CLASSIFICATION_ORDER,
  type AnalysisFinding,
  gameJsonSchema,
  SEVERITY_WEIGHT,
} from "./schema.js";

const base: AnalysisFinding = {
  id: "f1",
  ruleId: "ROB-CATCH-001",
  provider: "static",
  kind: "negative",
  filePath: "src/a.ts",
  range: { startLine: 3, endLine: 5 },
  severity: "medium",
  confidence: 0.85,
  impact: 0.2,
  confirmed: false,
  evidence: "catch vacío",
  explanation: "El error se pierde.",
};

describe("AnalysisFindingSchema", () => {
  it("acepta un hallazgo estático válido", () => {
    expect(AnalysisFindingSchema.parse(base)).toEqual(base);
  });

  it("rechaza confianza de IA por encima de 0.7", () => {
    const r = AnalysisFindingSchema.safeParse({ ...base, provider: "ai", ruleId: undefined, confidence: 0.9 });
    expect(r.success).toBe(false);
  });

  it("rechaza un hallazgo de IA marcado como confirmado", () => {
    const r = AnalysisFindingSchema.safeParse({
      ...base,
      provider: "ai",
      ruleId: undefined,
      confidence: 0.7,
      confirmed: true,
    });
    expect(r.success).toBe(false);
  });

  it("rechaza confirmado con confianza < 0.9", () => {
    expect(AnalysisFindingSchema.safeParse({ ...base, confirmed: true, confidence: 0.85 }).success).toBe(false);
    expect(AnalysisFindingSchema.safeParse({ ...base, confirmed: true, confidence: 0.95 }).success).toBe(true);
  });

  it("rechaza rangos invertidos", () => {
    const r = AnalysisFindingSchema.safeParse({ ...base, range: { startLine: 5, endLine: 3 } });
    expect(r.success).toBe(false);
  });
});

describe("constantes de evaluación", () => {
  it("los pesos de severidad coinciden con ADR-002", () => {
    expect(SEVERITY_WEIGHT).toEqual({ info: 0, low: 10, medium: 30, high: 60, critical: 100 });
  });

  it("la escala de clasificación va de mejor a peor y excluye unrated", () => {
    expect(CLASSIFICATION_ORDER[0]).toBe("excellent");
    expect(CLASSIFICATION_ORDER.at(-1)).toBe("blunder");
    expect(CLASSIFICATION_ORDER).not.toContain("unrated");
  });
});

describe("gameJsonSchema", () => {
  it("genera un JSON Schema con las propiedades de la partida", () => {
    const schema = gameJsonSchema() as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(["schemaVersion", "moves", "accuracy", "verdict"]),
    );
  });
});

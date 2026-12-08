import { describe, expect, it } from "vitest";
import {
  accuracy,
  classifyMove,
  classifyPly,
  findingLoss,
  natureFromCommit,
  plyNatures,
  verdict,
} from "./evaluate.js";
import type { AnalysisFinding, Move, Ply } from "./schema.js";

function finding(over: Partial<AnalysisFinding> = {}): AnalysisFinding {
  return {
    id: "x",
    ruleId: "R",
    provider: "static",
    kind: "negative",
    filePath: "a.ts",
    range: { startLine: 1, endLine: 1 },
    severity: "medium",
    confidence: 0.85,
    impact: 0.2,
    confirmed: false,
    evidence: "e",
    explanation: "x",
    ...over,
  };
}

describe("findingLoss (ADR-002, tabla de ejemplos)", () => {
  it.each([
    ["high confirmado local", { severity: "high", confidence: 0.95, impact: 0.2 }, 34.2],
    ["medium con credenciales", { severity: "medium", confidence: 0.85, impact: 1 }, 25.5],
    ["medium local", { severity: "medium", confidence: 0.85, impact: 0.2 }, 15.3],
    ["low con impacto máximo", { severity: "low", confidence: 0.95, impact: 1 }, 9.5],
  ] as const)("%s", (_, over, expected) => {
    expect(findingLoss(finding(over))).toBeCloseTo(expected, 1);
  });

  it("los hallazgos positivos no generan pérdida", () => {
    expect(findingLoss(finding({ kind: "positive", severity: "info" }))).toBe(0);
  });
});

describe("classifyPly", () => {
  it("crítico confirmado → blunder", () => {
    const f = finding({ severity: "critical", confidence: 0.95, confirmed: true, impact: 1 });
    expect(classifyPly([f]).classification).toBe("blunder");
  });

  it("crítico NO confirmado nunca es blunder", () => {
    const f = finding({ severity: "critical", confidence: 0.6, confirmed: false, impact: 1 });
    expect(classifyPly([f])).toEqual({ classification: "mistake", loss: 60 });
  });

  it("umbrales de error y dudoso", () => {
    expect(classifyPly([finding({ severity: "high", confidence: 0.95 })]).classification).toBe("mistake");
    expect(classifyPly([finding()]).classification).toBe("dubious");
  });

  it("positivo sin negativos → good; un negativo low lo impide", () => {
    const pos = finding({ kind: "positive", severity: "info" });
    expect(classifyPly([pos]).classification).toBe("good");
    expect(classifyPly([pos, finding({ severity: "low", confidence: 0.95 })]).classification).toBe("neutral");
  });

  it("sin hallazgos → neutral", () => {
    expect(classifyPly([])).toEqual({ classification: "neutral", loss: 0 });
  });
});

describe("naturaleza", () => {
  const registry = new Map([
    ["PROPH-GUARD-001", { blocking: false, natures: ["prophylactic" as const] }],
    ["PROPH-TEST-001", { blocking: false, natures: ["prophylactic" as const] }],
  ]);
  const guard = finding({ ruleId: "PROPH-GUARD-001", kind: "positive", severity: "info" });
  const testRule = finding({ ruleId: "PROPH-TEST-001", kind: "positive", severity: "info" });

  it("lee Conventional Commits", () => {
    expect(natureFromCommit("fix(api)!: algo")).toBe("corrective");
    expect(natureFromCommit("feat: algo")).toBe("feature");
    expect(natureFromCommit("Merge branch x")).toBeUndefined();
  });

  it("una regla positiva tiene prioridad sobre feat", () => {
    expect(plyNatures([guard], registry, { commitMessage: "feat: x", isNewSymbol: false, isTest: false })).toEqual([
      "prophylactic",
      "feature",
    ]);
  });

  it("fix tiene prioridad sobre las reglas positivas", () => {
    expect(plyNatures([testRule], registry, { commitMessage: "fix: x", isNewSymbol: false, isTest: false })).toEqual([
      "corrective",
      "prophylactic",
    ]);
  });

  it("una jugada en un test es profiláctica aunque el commit sea fix", () => {
    expect(plyNatures([], registry, { commitMessage: "fix: x", isNewSymbol: true, isTest: true })[0]).toBe("prophylactic");
  });

  it("sin señales: feature si el símbolo es nuevo, refactoring si no", () => {
    expect(plyNatures([], registry, { commitMessage: "", isNewSymbol: true, isTest: false })).toEqual(["feature"]);
    expect(plyNatures([], registry, { commitMessage: "", isNewSymbol: false, isTest: false })).toEqual(["refactoring"]);
  });
});

describe("movimiento y partida", () => {
  const p = (classification: Ply["classification"], loss = 0) => ({ classification, loss, natures: [] });

  it("el movimiento toma la peor jugada negativa", () => {
    expect(classifyMove([p("good"), p("dubious"), p("mistake")])).toBe("mistake");
  });

  it("sin negativas toma la mejor positiva; sin jugadas, unrated", () => {
    expect(classifyMove([p("neutral"), p("good")])).toBe("good");
    expect(classifyMove([p("neutral")])).toBe("neutral");
    expect(classifyMove([])).toBe("unrated");
  });

  it("precisión = 100 × (1 − Σpérdida / (N × 100))", () => {
    expect(accuracy([p("neutral", 0), p("mistake", 40)])).toBe(80);
    expect(accuracy([])).toBe(100);
  });

  it("solo balanced bloquea, y solo por reglas bloqueables confirmadas", () => {
    const secret = finding({ ruleId: "SEC", severity: "critical", confidence: 0.95, confirmed: true, impact: 1 });
    const move = { plies: [{ classification: "blunder", findings: [secret] }] } as unknown as Move;
    const registry = new Map([["SEC", { blocking: true }]]);
    expect(verdict([move], "balanced", registry)).toBe("block");
    expect(verdict([move], "advisory", registry)).toBe("warn");
    expect(verdict([move], "balanced", new Map([["SEC", { blocking: false }]]))).toBe("warn");
  });
});

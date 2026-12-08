import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { evaluateMove } from "../analysis/analyze.js";
import type { Move } from "../core/schema.js";
import { moveFromDirectories } from "../eval/corpus.js";
import { BUILTIN_RULES } from "./index.js";
import type { LintMessage, RuleDefinition } from "./types.js";

const tmpDirs: string[] = [];
afterAll(() => tmpDirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

interface FileSpec {
  path: string;
  before?: string;
  after?: string;
}

interface AnalyzeExtras {
  rules?: readonly RuleDefinition[];
  lint?: ReadonlyMap<string, readonly LintMessage[]>;
}

/** Escribe before/after en un directorio temporal y evalúa el movimiento con un diff real. */
async function analyze(files: FileSpec[] | FileSpec, message = "", extras: AnalyzeExtras = {}): Promise<Move> {
  const dir = mkdtempSync(join(tmpdir(), "codechess-rule-"));
  tmpDirs.push(dir);
  for (const side of ["before", "after"] as const) mkdirSync(join(dir, side));
  for (const f of Array.isArray(files) ? files : [files]) {
    for (const side of ["before", "after"] as const) {
      const content = f[side];
      if (content === undefined) continue;
      const full = join(dir, side, f.path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
  }
  const move = await moveFromDirectories(dir, "TEST", message);
  const opts = { mode: "advisory" as const, ...(extras.rules ? { rules: extras.rules } : {}) };
  return evaluateMove(move, join(dir, "after"), opts, extras.lint ? { lint: extras.lint } : {}).move;
}

const ruleIds = (move: Move) => move.plies.flatMap((p) => p.findings.map((f) => f.ruleId));
const ply = (move: Move, symbol: string) => move.plies.find((p) => p.symbol === symbol)!;

describe("SEC-SECRET-001", () => {
  it("detecta una clave de AWS y la enmascara en la evidencia", async () => {
    // codechess-ignore-next-line SEC-SECRET-001: clave de ejemplo pública de la documentación de AWS, usada como fixture
    const move = await analyze({ path: "src/s3.ts", after: 'export const key = "AKIAIOSFODNN7EXAMPLE";\n' });
    const f = move.plies[0]!.findings.find((x) => x.ruleId === "SEC-SECRET-001")!;
    expect(f).toMatchObject({ severity: "critical", confirmed: true, impact: 1 });
    // codechess-ignore-next-line SEC-SECRET-001: clave de ejemplo pública de la documentación de AWS, usada como fixture
    expect(f.evidence).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(move.plies[0]!.classification).toBe("blunder");
  });

  it("detecta una clave privada PEM y un token de GitHub", async () => {
    const move = await analyze({
      path: "src/k.ts",
      // codechess-ignore-next-line SEC-SECRET-001: valores ficticios para probar la regla
      after: 'export const pem = "-----BEGIN RSA PRIVATE KEY-----";\nexport const gh = "ghp_' + "a".repeat(36) + '";\n',
    });
    expect(ruleIds(move).filter((r) => r === "SEC-SECRET-001")).toHaveLength(2);
  });

  it("no reporta líneas sin cambios", async () => {
    // codechess-ignore-next-line SEC-SECRET-001: clave de ejemplo pública de la documentación de AWS, usada como fixture
    const before = 'export const key = "AKIAIOSFODNN7EXAMPLE";\nexport const a = 1;\n';
    // codechess-ignore-next-line SEC-SECRET-001: clave de ejemplo pública de la documentación de AWS, usada como fixture
    const after = 'export const key = "AKIAIOSFODNN7EXAMPLE";\nexport const a = 2;\n';
    expect(ruleIds(await analyze({ path: "src/a.ts", before, after }))).not.toContain("SEC-SECRET-001");
  });
});

describe("SEC-SECRET-002", () => {
  it("detecta un valor aleatorio asignado a un nombre de credencial", async () => {
    const move = await analyze({ path: "src/c.ts", after: 'export const config = { apiKey: "9fQ2xLm7Rk1vZp4TbW8s" };\n' });
    expect(ruleIds(move)).toContain("SEC-SECRET-002");
  });

  it("ignora valores de baja entropía o nombres no sensibles", async () => {
    const move = await analyze({
      path: "src/c.ts",
      after: 'export const password = "aaaaaaaaaaaaaaaa";\nexport const title = "9fQ2xLm7Rk1vZp4TbW8s";\n',
    });
    expect(ruleIds(move)).not.toContain("SEC-SECRET-002");
  });
});

describe("ROB-CATCH-001", () => {
  it("detecta catch vacío, catch que solo imprime y .catch(() => {})", async () => {
    const after = [
      "export async function a() {",
      "  try { await x(); } catch {}",
      "  try { await y(); } catch (e) { console.error(e); }",
      "  z().catch(() => {});",
      "}",
      "",
    ].join("\n");
    expect(ruleIds(await analyze({ path: "src/a.ts", after })).filter((r) => r === "ROB-CATCH-001")).toHaveLength(3);
  });

  it("no reporta un catch que relanza", async () => {
    const after = "export function a() {\n  try { x(); } catch (e) {\n    log(e);\n    throw e;\n  }\n}\n";
    expect(ruleIds(await analyze({ path: "src/a.ts", after }))).not.toContain("ROB-CATCH-001");
  });
});

describe("ROB-FLOAT-001", () => {
  it("usa los tipos cuando están disponibles (método de un objeto)", async () => {
    const after = [
      "const mailer = { send: async (to: string) => {} };",
      "export async function signup(email: string) {",
      "  mailer.send(email);",
      "}",
      "",
    ].join("\n");
    const f = (await analyze({ path: "src/s.ts", after })).plies
      .flatMap((p) => p.findings)
      .find((x) => x.ruleId === "ROB-FLOAT-001");
    expect(f?.confidence).toBe(0.85);
    expect(f?.evidence).toContain("El tipo de retorno es una promesa");
  });

  it("no reporta llamadas síncronas tipadas", async () => {
    const after = "function sendSync(): void {}\nexport async function f() {\n  sendSync();\n}\n";
    expect(ruleIds(await analyze({ path: "src/s.ts", after }))).not.toContain("ROB-FLOAT-001");
  });

  it("cae a la heurística con confianza 0.6 cuando el import no se resuelve", async () => {
    const after = 'import { sendEmail } from "./no-existe";\nexport async function f() {\n  sendEmail("a");\n}\n';
    const f = (await analyze({ path: "src/s.ts", after })).plies
      .flatMap((p) => p.findings)
      .find((x) => x.ruleId === "ROB-FLOAT-001");
    expect(f?.confidence).toBe(0.6);
  });

  it("acepta await, void, return y .catch", async () => {
    const after = [
      "async function work() {}",
      "export async function f() {",
      "  await work();",
      "  void work();",
      "  work().catch(() => undefined);",
      "  return work();",
      "}",
      "",
    ].join("\n");
    expect(ruleIds(await analyze({ path: "src/s.ts", after }))).not.toContain("ROB-FLOAT-001");
  });
});

describe("PERF-AWAIT-001", () => {
  it("detecta await en un bucle pero no en for await", async () => {
    const after = [
      "export async function f(ids: string[], stream: AsyncIterable<string>) {",
      "  for (const id of ids) {",
      "    await get(id);",
      "  }",
      "  for await (const chunk of stream) {",
      "    await save(chunk);",
      "  }",
      "  ids.forEach(async (id) => { await get(id); });",
      "}",
      "declare function get(id: string): Promise<void>;",
      "declare function save(c: string): Promise<void>;",
      "",
    ].join("\n");
    expect(ruleIds(await analyze({ path: "src/f.ts", after })).filter((r) => r === "PERF-AWAIT-001")).toHaveLength(1);
  });
});

describe("TYPE-ANY-001", () => {
  it("detecta any, as any y @ts-ignore, pero no en archivos JS", async () => {
    const ts = "export function f(x: any) {\n  // @ts-ignore\n  return (x as any).y;\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after: ts })).filter((r) => r === "TYPE-ANY-001")).toHaveLength(3);
    expect(ruleIds(await analyze({ path: "src/f.js", after: "export function f(x) { return x; }\n" }))).not.toContain(
      "TYPE-ANY-001",
    );
  });

  it("acepta @ts-expect-error con descripción", async () => {
    const ts = "export function f(x: number) {\n  // @ts-expect-error la librería tipa mal el retorno\n  return g(x);\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after: ts }))).not.toContain("TYPE-ANY-001");
  });
});

describe("DEBUG-001", () => {
  it("detecta console.log y debugger en código de producción", async () => {
    const after = "export function f() {\n  console.log('x');\n  debugger;\n  console.error('ok');\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after })).filter((r) => r === "DEBUG-001")).toHaveLength(2);
  });

  it("no aplica a tests ni scripts", async () => {
    const after = "console.log('x');\n";
    expect(ruleIds(await analyze({ path: "scripts/run.ts", after }))).not.toContain("DEBUG-001");
    expect(ruleIds(await analyze({ path: "src/f.test.ts", after }))).not.toContain("DEBUG-001");
  });
});

describe("TEST-ONLY-001", () => {
  it("detecta it.only y describe.only en tests", async () => {
    const after = 'describe.only("a", () => {\n  it.only("b", () => {});\n});\n';
    expect(ruleIds(await analyze({ path: "test/a.test.ts", after })).filter((r) => r === "TEST-ONLY-001")).toHaveLength(2);
  });
});

describe("PROPH-GUARD-001", () => {
  it("reconoce una guarda que valida un parámetro en una función exportada", async () => {
    const before = "export function f(n: number) {\n  return 10 / n;\n}\n";
    const after = "export function f(n: number) {\n  if (n === 0) {\n    throw new RangeError('n');\n  }\n  return 10 / n;\n}\n";
    const move = await analyze({ path: "src/f.ts", before, after }, "feat: dividir");
    expect(ply(move, "f")).toMatchObject({ classification: "good", natures: ["prophylactic", "feature"] });
  });

  it("no confunde un retorno de valor por defecto con una guarda", async () => {
    const after = "export function f(x?: string) {\n  if (x === undefined) return { kind: 'default' };\n  return { kind: x };\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after }))).not.toContain("PROPH-GUARD-001");
  });

  it("acepta una guarda que retorna sin valor", async () => {
    const after = "export function f(x?: string) {\n  if (!x) return;\n  use(x);\n}\ndeclare function use(x: string): void;\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after }))).toContain("PROPH-GUARD-001");
  });

  it("no reconoce condiciones sobre estado global ni funciones privadas", async () => {
    const after = [
      "let busy = false;",
      "export function a(x: number) {",
      "  if (busy) throw new Error();",
      "  return x;",
      "}",
      "function b(x: number) {",
      "  if (!x) throw new Error();",
      "  return x;",
      "}",
      "",
    ].join("\n");
    expect(ruleIds(await analyze({ path: "src/f.ts", after }))).not.toContain("PROPH-GUARD-001");
  });
});

describe("PROPH-TEST-001", () => {
  it("reconoce que el movimiento trae un test que importa el archivo cambiado", async () => {
    const move = await analyze([
      { path: "src/sum.ts", after: "export function sum(a: number, b: number) {\n  return a + b;\n}\n" },
      { path: "test/sum.test.ts", after: 'import { sum } from "../src/sum.js";\nit("suma", () => sum(1, 2));\n' },
    ]);
    expect(ply(move, "sum").findings.map((f) => f.ruleId)).toContain("PROPH-TEST-001");
  });

  it("solo acredita los símbolos que el test usa", async () => {
    const move = await analyze([
      { path: "src/math.ts", after: "export const a = 1;\nexport const b = 2;\n" },
      { path: "test/math.test.ts", after: 'import * as m from "../src/math";\nit("a", () => m.a);\n' },
    ]);
    expect(ply(move, "a").findings.map((f) => f.ruleId)).toContain("PROPH-TEST-001");
    expect(ply(move, "b").findings).toEqual([]);
  });
});

describe("REF-TYPES-001 y CORR-FIX-001", () => {
  it("reconoce que se eliminó un any", async () => {
    const before = "export function f(x: any) {\n  return x.y;\n}\n";
    const after = "export function f(x: { y: number }) {\n  return x.y;\n}\n";
    const move = await analyze({ path: "src/f.ts", before, after }, "refactor: tipar f");
    expect(ply(move, "f")).toMatchObject({ classification: "good", natures: ["refactoring"] });
    expect(ruleIds(move)).not.toContain("CORR-FIX-001");
  });

  it("reconoce que se corrigió un catch vacío", async () => {
    const before = "export async function f() {\n  try { await g(); } catch {}\n}\n";
    const after = "export async function f() {\n  try { await g(); } catch (e) { throw new Error('g', { cause: e }); }\n}\n";
    const move = await analyze({ path: "src/f.ts", before, after }, "fix: no ocultar errores de g");
    expect(ply(move, "f").findings.map((f) => f.ruleId)).toEqual(["CORR-FIX-001"]);
    expect(ply(move, "f")).toMatchObject({ classification: "good", natures: ["corrective"] });
  });
});

describe("TS-DIAG-001", () => {
  const tsconfigOnly = { path: "tsconfig.json", after: JSON.stringify({ compilerOptions: { strict: true, types: [] } }) };
  // Un node_modules (aunque esté vacío) indica que las dependencias están instaladas.
  const installed = { path: "node_modules/.keep", after: "" };
  const tsconfig = [tsconfigOnly, installed];

  it("reporta errores de tipos en líneas añadidas si el proyecto tiene tsconfig", async () => {
    const move = await analyze([...tsconfig, { path: "src/a.ts", after: 'export const n: number = "x";\n' }]);
    const f = move.plies.flatMap((p) => p.findings).find((x) => x.ruleId === "TS-DIAG-001");
    expect(f?.evidence).toMatch(/^TS2322:/);
    expect(move.plies[0]!.classification).toBe("mistake");
  });

  it("no reporta errores que ya existían en líneas sin cambios", async () => {
    const before = 'export const n: number = "x";\n';
    const after = 'export const n: number = "x";\nexport const m = 1;\n';
    const move = await analyze([...tsconfig, { path: "src/a.ts", before, after }]);
    expect(ruleIds(move)).not.toContain("TS-DIAG-001");
  });

  it("ignora errores del entorno (módulos sin instalar)", async () => {
    const after = 'import { x } from "paquete-inexistente";\nexport const y = x;\n';
    expect(ruleIds(await analyze([...tsconfig, { path: "src/a.ts", after }]))).not.toContain("TS-DIAG-001");
  });

  it("sin dependencias instaladas (sin node_modules) no reporta nada", async () => {
    const move = await analyze([tsconfigOnly, { path: "src/a.ts", after: 'export const n: number = "x";\n' }]);
    expect(ruleIds(move)).not.toContain("TS-DIAG-001");
  });

  it("con un tsconfig de tipo solución usa las opciones del proyecto referenciado", async () => {
    const solution = { path: "tsconfig.json", after: JSON.stringify({ files: [], references: [{ path: "./tsconfig.app.json" }] }) };
    const app = {
      path: "tsconfig.app.json",
      after: JSON.stringify({ compilerOptions: { strict: true, noImplicitAny: false, types: [] }, include: ["src"] }),
    };
    const after = 'export function f(x) {\n  return x;\n}\nexport const n: number = "x";\n';
    const findings = (await analyze([solution, app, installed, { path: "src/a.ts", after }])).plies.flatMap((p) => p.findings);
    const codes = findings.filter((f) => f.ruleId === "TS-DIAG-001").map((f) => f.evidence.split(":")[0]);
    // noImplicitAny: false viene de tsconfig.app.json: sin seguir la referencia, x daría TS7006.
    expect(codes).toEqual(["TS2322"]);
  });

  it("sin tsconfig.json no reporta nada", async () => {
    expect(ruleIds(await analyze({ path: "src/a.ts", after: 'export const n: number = "x";\n' }))).not.toContain(
      "TS-DIAG-001",
    );
  });
});

describe("LINT-001", () => {
  const after = "export function f(a: number) {\n  if (a == 1) console.log(a);\n  return a;\n}\n";
  const lint = new Map<string, LintMessage[]>([
    [
      "src/f.ts",
      [
        { ruleId: "eqeqeq", severity: 2, message: "Expected '===' and instead saw '=='.", line: 2 },
        { ruleId: "no-console", severity: 1, message: "Unexpected console statement.", line: 2 },
        { ruleId: "prefer-const", severity: 1, message: "Use const.", line: 3 },
        { ruleId: null, severity: 2, message: "Parsing error", line: 1, fatal: true },
      ],
    ],
  ]);

  it("convierte mensajes de ESLint en hallazgos, con severidad según error o warning", async () => {
    const findings = (await analyze({ path: "src/f.ts", after }, "", { lint })).plies.flatMap((p) => p.findings);
    const lintFindings = findings.filter((f) => f.ruleId === "LINT-001");
    expect(lintFindings.map((f) => [f.evidence.split(":")[0], f.severity])).toEqual([
      ["eslint(eqeqeq)", "medium"],
      ["eslint(prefer-const)", "low"],
    ]);
  });

  it("omite lo que ya cubre una regla propia activa (no-console → DEBUG-001)", async () => {
    const findings = (await analyze({ path: "src/f.ts", after }, "", { lint })).plies.flatMap((p) => p.findings);
    expect(findings.filter((f) => f.ruleId === "DEBUG-001")).toHaveLength(1);
    expect(findings.some((f) => f.evidence.startsWith("eslint(no-console)"))).toBe(false);
  });

  it("si la regla propia está desactivada, se usa el hallazgo de ESLint", async () => {
    const rules = BUILTIN_RULES.filter((r) => r.id !== "DEBUG-001");
    const findings = (await analyze({ path: "src/f.ts", after }, "", { lint, rules })).plies.flatMap((p) => p.findings);
    expect(findings.some((f) => f.evidence.startsWith("eslint(no-console)"))).toBe(true);
  });

  it("ignora mensajes en líneas sin cambios", async () => {
    const before = after;
    const changed = after.replace("return a;", "return a + 1;");
    const findings = (await analyze({ path: "src/f.ts", before, after: changed }, "", { lint })).plies.flatMap(
      (p) => p.findings,
    );
    expect(findings.filter((f) => f.ruleId === "LINT-001").map((f) => f.range.startLine)).toEqual([3]);
  });
});

describe("comentarios reales vs. texto", () => {
  it("TYPE-ANY-001 no confunde un @ts-ignore dentro de un string con un comentario", async () => {
    const after = 'export const docs = "usa // @ts-ignore con cuidado";\n';
    expect(ruleIds(await analyze({ path: "src/d.ts", after }))).not.toContain("TYPE-ANY-001");
  });
});

describe("supresiones codechess-ignore", () => {
  it("next-line y line suprimen el hallazgo y conservan el motivo", async () => {
    const after = [
      "export function f() {",
      "  // codechess-ignore-next-line DEBUG-001: salida pedida por el usuario",
      "  console.log('a');",
      "  console.log('b'); // codechess-ignore-line DEBUG-001: idem",
      "  console.log('c');",
      "}",
      "",
    ].join("\n");
    const move = await analyze({ path: "src/f.ts", after });
    expect(move.plies.flatMap((p) => p.findings).map((f) => f.range.startLine)).toEqual([5]);
    expect(move.suppressions).toEqual([
      { ruleId: "DEBUG-001", filePath: "src/f.ts", line: 3, reason: "salida pedida por el usuario" },
      { ruleId: "DEBUG-001", filePath: "src/f.ts", line: 4, reason: "idem" },
    ]);
  });

  it("acepta varias reglas separadas por coma y solo suprime esas", async () => {
    const after = [
      "export async function f(xs: string[]) {",
      "  for (const x of xs) {",
      "    // codechess-ignore-next-line PERF-AWAIT-001, DEBUG-001: secuencial a propósito",
      "    await g(x); console.log(x); debugger;",
      "  }",
      "}",
      "declare function g(x: string): Promise<void>;",
      "",
    ].join("\n");
    const move = await analyze({ path: "src/f.ts", after });
    expect(ruleIds(move)).toEqual([]);
    expect(move.suppressions.map((s) => s.ruleId).sort()).toEqual(["DEBUG-001", "DEBUG-001", "PERF-AWAIT-001"]);
  });

  it("sin motivo no suprime nada", async () => {
    const after = "export function f() {\n  // codechess-ignore-next-line DEBUG-001\n  console.log('a');\n}\n";
    const move = await analyze({ path: "src/f.ts", after });
    expect(ruleIds(move)).toContain("DEBUG-001");
    expect(move.suppressions).toEqual([]);
  });

  it("un problema suprimido no cuenta como corregido", async () => {
    const before = "export function f() {\n  console.log('a');\n}\n";
    const after = "export function f() {\n  // codechess-ignore-next-line DEBUG-001: log temporal\n  console.log('b');\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", before, after }))).not.toContain("CORR-FIX-001");
  });
});

describe("arreglos automáticos (jugada sugerida)", () => {
  const fixOf = (move: Move, ruleId: string) =>
    move.plies.flatMap((p) => p.findings).find((f) => f.ruleId === ruleId)?.fix;

  it("TEST-ONLY-001 propone quitar .only", async () => {
    const move = await analyze({ path: "test/a.test.ts", after: 'it.only("b", () => {});\n' });
    expect(fixOf(move, "TEST-ONLY-001")?.edits).toEqual([{ line: 1, text: 'it("b", () => {});' }]);
  });

  it("DEBUG-001 propone borrar la línea solo si la sentencia la ocupa completa", async () => {
    const after = "export function f(x: number) {\n  console.log(x);\n  return g(console.log(x));\n}\ndeclare function g(x: unknown): number;\n";
    const findings = (await analyze({ path: "src/f.ts", after })).plies.flatMap((p) => p.findings);
    const debug = findings.filter((f) => f.ruleId === "DEBUG-001");
    expect(debug.map((f) => f.fix?.edits)).toEqual([[{ line: 2, text: null }], undefined]);
  });

  it("ROB-FLOAT-001 propone await solo dentro de funciones async", async () => {
    const after = [
      "async function work() {}",
      "export async function a() {",
      "  work();",
      "}",
      "export function b() {",
      "  work();",
      "}",
      "",
    ].join("\n");
    const findings = (await analyze({ path: "src/f.ts", after })).plies.flatMap((p) => p.findings);
    const floats = findings.filter((f) => f.ruleId === "ROB-FLOAT-001");
    expect(floats.map((f) => f.fix?.edits)).toEqual([[{ line: 3, text: "  await work();" }], undefined]);
  });

  it("las reglas sin arreglo seguro no proponen uno", async () => {
    const after = "export function f() {\n  try { g(); } catch {}\n}\ndeclare function g(): void;\n";
    expect(fixOf(await analyze({ path: "src/f.ts", after }), "ROB-CATCH-001")).toBeUndefined();
  });
});

describe("precisión en código real (casos encontrados en Hono)", () => {
  it("ROB-CATCH-001 no reporta .catch(() => {}) cuyo resultado se asigna o se devuelve", async () => {
    const after = [
      "export function enqueue(run: () => Promise<void>, state: { queue: Promise<void> }) {",
      "  const result = run();",
      "  state.queue = result.catch(() => {});",
      "  return result;",
      "}",
      "export async function fireAndForget(p: Promise<void>) {",
      "  p.catch(() => {});",
      "  await p.catch(() => {});",
      "}",
      "",
    ].join("\n");
    const lines = (await analyze({ path: "src/q.ts", after })).plies
      .flatMap((p) => p.findings)
      .filter((f) => f.ruleId === "ROB-CATCH-001")
      .map((f) => f.range.startLine);
    expect(lines).toEqual([7, 8]);
  });

  it("ROB-FLOAT-001 sin tipos solo sospecha de funciones importadas", async () => {
    const after = [
      'import { sendEmail } from "./no-existe";',
      "let dispatch: any;",
      "let sendLocal: any;",
      "export async function f() {",
      "  sendEmail('a');",
      "  sendLocal('b');",
      "  dispatch();",
      "}",
      "",
    ].join("\n");
    const lines = (await analyze({ path: "src/s.ts", after })).plies
      .flatMap((p) => p.findings)
      .filter((f) => f.ruleId === "ROB-FLOAT-001")
      .map((f) => f.range.startLine);
    expect(lines).toEqual([5]);
  });

  it("PERF-AWAIT-001 no aplica a tests y reporta una vez por línea", async () => {
    const loop = "export async function f(xs: Array<Promise<{ g(): Promise<void> }>>) {\n  for (const x of xs) {\n    await (await x).g();\n  }\n}\n";
    expect(ruleIds(await analyze({ path: "src/f.ts", after: loop })).filter((r) => r === "PERF-AWAIT-001")).toHaveLength(1);
    expect(ruleIds(await analyze({ path: "src/f.test.ts", after: loop }))).not.toContain("PERF-AWAIT-001");
  });
});

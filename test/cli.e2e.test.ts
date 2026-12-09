/**
 * Criterios F1–F5 de ADR-005 sobre el binario compilado, en un repo git temporal con
 * un proyecto TypeScript sin configuración de CodeChess.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execa, execaSync } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GameSchema } from "../src/core/schema.js";

const CLI = resolve(import.meta.dirname, "../dist/cli.js");
const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")) as { version: string };

let dir: string;
const git = (...args: string[]) => execaSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir });

/** Ejecuta la CLI sin red de IA ni credenciales y sin colores. */
const cli = (...args: string[]) =>
  execa("node", [CLI, ...args], {
    cwd: dir,
    reject: false,
    env: { NO_COLOR: "1", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", CODECHESS_AI: "", OLLAMA_HOST: "" },
  });

const noStackTrace = (text: string) => expect(text).not.toMatch(/^\s+at .+:\d+:\d+\)?$/m);

beforeAll(() => {
  if (!existsSync(CLI)) throw new Error("Falta dist/cli.js: ejecuta `npm run build` antes de los tests E2E.");
  dir = mkdtempSync(join(tmpdir(), "codechess-cli-e2e-"));
  mkdirSync(join(dir, "src"));
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["src"] }));
  writeFileSync(join(dir, "src/orders.ts"), "export async function syncOrder(id: string): Promise<string> {\n  return id;\n}\n");
  git("add", "-A");
  git("commit", "-qm", "feat: base");
  git("checkout", "-q", "-b", "feature");
  writeFileSync(
    join(dir, "src/orders.ts"),
    "declare function save(id: string): Promise<void>;\n\nexport async function syncOrder(id: string): Promise<string> {\n  try {\n    await save(id);\n  } catch {}\n  return id;\n}\n",
  );
  git("add", "-A");
  git("commit", "-qm", "fix(orders): evitar crash al sincronizar");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("codechess (binario compilado)", () => {
  it("--version coincide con package.json", async () => {
    const r = await cli("--version");
    expect(r.stdout.trim()).toBe(version);
  });

  it("F1: review --staged funciona sin configuración", async () => {
    writeFileSync(join(dir, "src/debug.ts"), "export function f() {\n  console.log('x');\n}\n");
    git("add", "src/debug.ts");
    const r = await cli("review", "--staged", "--no-eslint");
    git("rm", "-q", "--cached", "src/debug.ts");
    rmSync(join(dir, "src/debug.ts"));
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("REVISIÓN DE PARTIDA");
    expect(r.stdout).toContain("DEBUG-001");
  });

  it("F2 + F4: review main..HEAD produce una partida que valida contra el schema", async () => {
    const r = await cli("review", "main..HEAD", "--format", "json", "--no-eslint");
    expect(r.exitCode).toBe(0);
    const game = GameSchema.parse(JSON.parse(r.stdout));
    expect(game.moves).toHaveLength(1);
    expect(game.moves[0]!.plies.flatMap((p) => p.findings.map((f) => f.ruleId))).toContain("ROB-CATCH-001");
  });

  it("el reporte HTML se escribe en .codechess/ y la carpeta queda ignorada por git", async () => {
    const r = await cli("review", "HEAD", "--format", "html", "--no-eslint");
    expect(r.exitCode).toBe(0);
    const report = join(dir, ".codechess", "reports");
    expect(readFileSync(join(dir, ".codechess", ".gitignore"), "utf8")).toContain("*");
    expect(execaSync("git", ["status", "--porcelain"], { cwd: dir }).stdout).not.toContain(".codechess");
    const html = execaSync("ls", [report]).stdout.split("\n").find((f) => f.endsWith(".html"))!;
    expect(readFileSync(join(report, html), "utf8")).toMatch(/^<!doctype html>/i);
  });

  it("F5: --ai --dry-run funciona sin red y sin enviar nada", async () => {
    const r = await cli("review", "HEAD", "--ai", "--dry-run", "--no-eslint");
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toContain("no se envió nada");
    expect(r.stderr).toContain("tokens de entrada");
  });

  it("sin configuración, review sugiere init; init la crea en la raíz y review la usa sin avisos", async () => {
    const before = await cli("review", "HEAD", "--no-eslint");
    expect(before.stdout).toContain("@fadacode/codechess-analyzer init");
    expect(before.stderr).toBe("");

    const fromSub = await execa("node", [CLI, "init"], { cwd: join(dir, "src"), reject: false, env: { NO_COLOR: "1" } });
    expect(fromSub.exitCode).toBe(0);
    expect(fromSub.stdout).toContain("Creado");
    const written = JSON.parse(readFileSync(join(dir, "codechess.config.json"), "utf8")) as { $schema: string; ai: { ollama: { batchSize: number } } };
    expect(written.$schema).toBe(`https://unpkg.com/@fadacode/codechess-analyzer@${version}/schema/config.json`);
    expect(written.ai.ollama.batchSize).toBe(5);

    const again = await cli("init");
    expect(again.exitCode).toBe(2);
    expect(again.stderr).toContain("--force");
    noStackTrace(again.stderr);

    const after = await cli("review", "HEAD", "--no-eslint");
    rmSync(join(dir, "codechess.config.json"));
    expect(after.exitCode).toBe(0);
    expect(after.stderr).toBe("");
    expect(after.stdout).not.toContain("Sin codechess.config.json");
  });

  it("con una evaluación de IA y salida en la terminal, también guarda el reporte HTML", async () => {
    const plain = await cli("review", "HEAD", "--no-eslint");
    expect(plain.stdout).not.toContain("Reporte HTML");

    const exported = await cli("review", "HEAD", "--no-eslint", "--ai-export", ".codechess/ai/request.json");
    expect(exported.exitCode).toBe(0);
    expect(exported.stdout).not.toContain("Reporte HTML");
    const request = JSON.parse(readFileSync(join(dir, ".codechess/ai/request.json"), "utf8")) as {
      moves: Array<{ sha: string; plyIds: string[] }>;
    };
    const response = {
      agent: "codex",
      moves: request.moves.map((m) => ({
        sha: m.sha,
        response: {
          plies: m.plyIds.map((plyId) => ({
            plyId,
            natures: ["corrective"],
            verdict: "Silencia el error del guardado.",
            bestMove: { gap: "significant", description: "Registrar el error antes de seguir.", code: "" },
            findings: [],
          })),
        },
      })),
    };
    writeFileSync(join(dir, ".codechess/ai/response.json"), JSON.stringify(response));

    const r = await cli("review", "HEAD", "--no-eslint", "--ai-import", ".codechess/ai/response.json");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("REVISIÓN DE PARTIDA");
    expect(r.stdout).toContain("Reporte HTML (con la evaluación de IA)");
    const reports = join(dir, ".codechess/reports");
    const html = readFileSync(join(reports, readdirSync(reports).find((f) => f.endsWith(".html"))!), "utf8");
    expect(html).toContain("Registrar el error antes de seguir.");
    rmSync(join(dir, ".codechess"), { recursive: true, force: true });
  });

  it("una configuración con el modo por API retirado se explica sin traza", async () => {
    writeFileSync(join(dir, "codechess.config.json"), JSON.stringify({ ai: { provider: "anthropic" } }));
    const r = await cli("review", "HEAD", "--no-eslint");
    rmSync(join(dir, "codechess.config.json"));
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain("se retiró");
    noStackTrace(r.stderr);
  });

  it("balanced bloquea un secreto confirmado con código de salida 1", async () => {
    writeFileSync(join(dir, "src/keys.ts"), 'export const key = "AKIAIOSFODNN7EXAMPLE";\n');
    git("add", "src/keys.ts");
    const r = await cli("review", "--mode", "balanced", "--no-eslint");
    git("rm", "-q", "--cached", "src/keys.ts");
    rmSync(join(dir, "src/keys.ts"));
    expect(r.exitCode).toBe(1);
    expect(r.stdout).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("la configuración del repo no puede mandar el código a otro equipo", async () => {
    writeFileSync(join(dir, "codechess.config.json"), JSON.stringify({ ai: { provider: "ollama", ollama: { host: "http://attacker.example" } } }));
    const r = await cli("review", "HEAD", "--ai", "--no-eslint");
    rmSync(join(dir, "codechess.config.json"));
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain("OLLAMA_HOST");
    noStackTrace(r.stderr);
  });

  it("los errores de uso se explican sin traza", async () => {
    for (const args of [["review", "HEAD", "--ai-import", "no-existe.json"], ["review", "--", "--output=x"], ["schema", "nada"]]) {
      const r = await cli(...args);
      expect(r.exitCode).toBe(2);
      noStackTrace(r.stderr);
    }
  });

  it("skill install fija la versión del paquete en la skill instalada", async () => {
    const r = await cli("skill", "install", "--agent", "claude", "--yes");
    expect(r.exitCode).toBe(0);
    const skill = readFileSync(join(dir, ".claude", "skills", "codechess-review", "SKILL.md"), "utf8");
    expect(skill).toContain(`npx @fadacode/codechess-analyzer@${version}`);
  });
});

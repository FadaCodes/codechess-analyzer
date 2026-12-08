import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execaSync } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GameSchema } from "../core/schema.js";
import { resolveGame } from "../git/repo.js";
import { analyzeGame } from "./analyze.js";

let dir: string;
const git = (...args: string[]) => execaSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "codechess-e2e-"));
  mkdirSync(join(dir, "src"));
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "src/s3.ts"), "export function upload(name: string) {\n  return name;\n}\n");
  git("add", "-A");
  git("commit", "-qm", "feat: base");
  writeFileSync(
    join(dir, "src/s3.ts"),
    // codechess-ignore-next-line SEC-SECRET-001: clave de ejemplo pública de la documentación de AWS, usada como fixture
    'const key = "AKIAIOSFODNN7EXAMPLE";\n\nexport function upload(name: string) {\n  try {\n    return send(name, key);\n  } catch {}\n}\ndeclare function send(n: string, k: string): string;\n',
  );
  git("add", "-A");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("analyzeGame (git → partida evaluada)", () => {
  it("bloquea un secreto staged en modo balanced", async () => {
    const { game, errors } = await analyzeGame(await resolveGame(dir, { kind: "staged" }), { mode: "balanced" });
    expect(errors).toEqual([]);
    expect(game.verdict).toBe("block");
    expect(game.moves[0]!.classification).toBe("blunder");
    expect(game.keyMoments[0]).toMatchObject({ reason: "biggest-loss", plyId: "src/s3.ts#key" });
    expect(GameSchema.safeParse(game).success).toBe(true);
  });

  it("en modo advisory solo advierte", async () => {
    const { game } = await analyzeGame(await resolveGame(dir, { kind: "staged" }), { mode: "advisory" });
    expect(game.verdict).toBe("warn");
  });

  it("informa por qué no se usó TypeScript", async () => {
    const { integrations } = await analyzeGame(await resolveGame(dir, { kind: "staged" }), { mode: "advisory", eslint: false });
    expect(integrations.typescript).toEqual({
      available: false,
      detail: "ningún tsconfig.json incluye los archivos cambiados",
    });
  });

  it("evalúa el primer commit sin padre", async () => {
    const { game } = await analyzeGame(await resolveGame(dir, { kind: "commit", rev: "HEAD" }), { mode: "advisory" });
    expect(game.moves[0]).toMatchObject({ classification: "neutral", natures: ["feature"] });
    expect(game.verdict).toBe("allow");
  });
});

describe("analyzeGame con vistas (reporte HTML)", () => {
  it("construye una vista por jugada conservada solo si se pide", async () => {
    const raw = await resolveGame(dir, { kind: "staged" });
    const without = await analyzeGame(raw, { mode: "advisory", eslint: false });
    expect(without.views.size).toBe(0);

    const { game, views } = await analyzeGame(raw, { mode: "advisory", eslint: false, withViews: true });
    const plyIds = game.moves.flatMap((m) => m.plies.map((p) => p.id));
    expect([...views.keys()].sort()).toEqual([...plyIds].sort());
    const upload = views.get("src/s3.ts#upload")!;
    expect(upload.rows.some((r) => r.kind === "added" && r.text.includes("catch {}"))).toBe(true);
    expect(upload.rows.some((r) => r.kind === "removed" && r.text.includes("return name;"))).toBe(true);
  });

  it("las vistas y la evidencia no repiten el secreto (reporte HTML y JSON)", async () => {
    const { game, views } = await analyzeGame(await resolveGame(dir, { kind: "staged" }), { mode: "advisory", eslint: false, withViews: true });
    const everything = JSON.stringify({ game, views: [...views.values()] });
    expect(everything).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(everything).toContain("[SECRETO REDACTADO]");
  });
});

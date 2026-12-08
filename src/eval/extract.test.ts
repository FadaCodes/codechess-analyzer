import { describe, expect, it } from "vitest";
import type { Move } from "../core/schema.js";
import { pickCandidates, redactPrivateKeys, scoreMove, stripEmails } from "./extract.js";

const BODY = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7";

describe("redactPrivateKeys", () => {
  it("reemplaza el cuerpo y conserva cabecera, pie, líneas y columnas", () => {
    // codechess-ignore-next-line SEC-SECRET-001: clave ficticia para probar la redacción
    const pem = `const k = \`-----BEGIN PRIVATE KEY-----\n${BODY}\n-----END PRIVATE KEY-----\`;\n`;
    const { text, redacted } = redactPrivateKeys(pem);
    expect(redacted).toBe(1);
    expect(text).not.toContain(BODY);
    expect(text.split("\n").map((l) => l.length)).toEqual(pem.split("\n").map((l) => l.length));
    expect(text).toContain("-----BEGIN PRIVATE KEY-----");
    expect(text).toContain("-----END PRIVATE KEY-----");
  });

  it("también redacta claves en una sola línea con \\n escapados", () => {
    // codechess-ignore-next-line SEC-SECRET-001: clave ficticia para probar la redacción
    const single = `"-----BEGIN RSA PRIVATE KEY-----\\n${BODY}\\n-----END RSA PRIVATE KEY-----"`;
    expect(redactPrivateKeys(single).text).not.toContain(BODY);
  });

  it("no toca texto sin claves", () => {
    expect(redactPrivateKeys("const a = 'MIIEvQIBADANBgkqhkiG9w0';")).toEqual({
      text: "const a = 'MIIEvQIBADANBgkqhkiG9w0';",
      redacted: 0,
    });
  });
});

function move(sha: string, classification: Move["classification"], plies: number, message = "feat: x"): Move {
  return {
    sha,
    message,
    classification,
    natures: [],
    partial: false,
    suppressions: [],
    plies: Array.from({ length: plies }, (_, i) => ({
      id: `${sha}#${i}`,
      filePath: `src/${sha}.ts`,
      symbol: `s${i}`,
      symbolKind: "function" as const,
      range: { startLine: 1, endLine: 1 },
      addedLines: [1],
      removedLines: [],
      classification,
      natures: [],
      loss: 0,
      findings: [],
    })),
  };
}

describe("selección de candidatos", () => {
  it("prioriza los commits fix: y reparte el cupo entre clasificaciones", () => {
    const moves = [
      move("a", "good", 1),
      move("b", "good", 1, "fix: algo"),
      move("c", "neutral", 1),
      move("d", "dubious", 1),
      move("e", "neutral", 9), // demasiadas jugadas para etiquetar
    ];
    expect(scoreMove(moves[1]!).score).toBeGreaterThan(scoreMove(moves[0]!).score);
    const picked = pickCandidates(moves, 3, { maxPlies: 6, maxFiles: 4 }).map((c) => c.move.sha);
    expect(picked).toHaveLength(3);
    expect(picked).toContain("b");
    expect(picked).toContain("c");
    expect(picked).toContain("d");
    expect(picked).not.toContain("e");
  });
});

describe("stripEmails", () => {
  it("quita los correos de los trailers y conserva los nombres", () => {
    const msg = "fix: algo (#1)\n\nCo-authored-by: Ana Pérez <ana@example.com>\nCo-authored-by: bot[bot] <1+bot[bot]@users.noreply.github.com>";
    expect(stripEmails(msg)).toBe("fix: algo (#1)\n\nCo-authored-by: Ana Pérez\nCo-authored-by: bot[bot]");
  });

  it("no toca texto sin correos", () => {
    expect(stripEmails("feat: <Componente> nuevo")).toBe("feat: <Componente> nuevo");
  });
});

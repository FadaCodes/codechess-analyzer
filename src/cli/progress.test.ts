import { describe, expect, it } from "vitest";
import type { AnalysisProgress } from "../analysis/analyze.js";
import { createProgress, formatDuration, isInteractiveStream } from "./progress.js";

function fakeStream(isTTY: boolean) {
  const writes: string[] = [];
  return { stream: { isTTY, columns: 100, write: (t: string) => writes.push(t) }, writes };
}

function fakeTimers() {
  let fn: (() => void) | null = null;
  let cleared = false;
  return {
    setInterval: (f: () => void) => {
      fn = f;
      return 1;
    },
    clearInterval: () => {
      cleared = true;
    },
    tick: () => fn?.(),
    get cleared() {
      return cleared;
    },
  };
}

const aiRun = (failed = 0, retries = 0): AnalysisProgress[] => [
  { type: "prepare" },
  { type: "move-start", index: 1, total: 2, sha: "a" },
  { type: "ai-start", index: 1, total: 2, sha: "a", plies: 6, batches: 2, model: "qwen2.5-coder:7b" },
  { type: "ai-batch", index: 1, total: 2, batch: 1, batches: 2, plies: 5 },
  { type: "ai-call", index: 1, total: 2, event: { type: "waiting" } },
  { type: "ai-call", index: 1, total: 2, event: { type: "generating", outputTokens: 42 } },
  { type: "ai-call", index: 1, total: 2, event: { type: "validating" } },
  { type: "ai-done", index: 1, total: 2, sha: "a", plies: 6, failed, retries, ms: 17_400 },
];

describe("progreso en la terminal", () => {
  it("sin terminal interactiva solo deja una línea por movimiento evaluado con IA", () => {
    const { stream, writes } = fakeStream(false);
    const p = createProgress({ stream, env: {}, handleSignals: false });
    for (const e of aiRun()) p.handle(e);
    p.stop();
    expect(p.interactive).toBe(false);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatch(/✓ IA · movimiento 1\/2 · 6 jugada\(s\) evaluada\(s\) en 17 s\n$/);
  });

  it("sin IA y sin terminal no escribe nada (los scripts no cambian)", () => {
    const { stream, writes } = fakeStream(false);
    const p = createProgress({ stream, env: {}, handleSignals: false });
    p.handle({ type: "prepare" });
    p.handle({ type: "move-start", index: 1, total: 1, sha: "a" });
    p.stop();
    expect(writes).toEqual([]);
  });

  it("informa reintentos y jugadas sin evaluar", () => {
    const { stream, writes } = fakeStream(false);
    const p = createProgress({ stream, env: {}, handleSignals: false });
    for (const e of aiRun(1, 2)) p.handle(e);
    expect(writes[0]).toMatch(/! IA · movimiento 1\/2 · 5 jugada\(s\) evaluada\(s\) en 17 s · 2 petición\(es\) de reintento · 1 jugada\(s\) sin evaluación de IA/);
  });

  it("en una terminal muestra cada fase con spinner y tiempo, y limpia la línea al terminar", () => {
    const { stream, writes } = fakeStream(true);
    const timers = fakeTimers();
    let now = 1_000;
    const p = createProgress({ stream, env: {}, now: () => now, ...timers, handleSignals: false });
    const shown: string[] = [];
    for (const e of aiRun().slice(0, -1)) {
      p.handle(e);
      now += 3_000;
      timers.tick();
      shown.push(writes.at(-1)!);
    }
    expect(shown.join("\n")).toMatch(/Preparando el análisis/);
    expect(shown.join("\n")).toMatch(/Analizando movimiento 1\/2/);
    expect(shown.join("\n")).toMatch(/IA · movimiento 1\/2 · lote 1\/2 · enviando 5 jugada\(s\) a qwen2.5-coder:7b/);
    expect(shown.join("\n")).toMatch(/el modelo carga y lee el código/);
    expect(shown.join("\n")).toMatch(/generando la evaluación · 42 tokens/);
    expect(shown.join("\n")).toMatch(/validando la respuesta/);
    expect(shown.every((w) => w.startsWith("\r\x1b[2K"))).toBe(true);
    expect(writes.some((w) => /· \d+ s/.test(w))).toBe(true);
    p.handle(aiRun().at(-1)!);
    expect(writes.at(-1)).toMatch(/✓ IA · movimiento 1\/2 .*\n$/);
    timers.tick(); // tras la línea final no se vuelve a dibujar la fase anterior
    expect(writes.at(-1)).toMatch(/✓ IA · movimiento 1\/2 .*\n$/);
    p.stop();
    expect(timers.cleared).toBe(true);
    // No quedaba spinner dibujado: la línea final sigue siendo lo último en la terminal.
    expect(writes.at(-1)).toMatch(/✓ IA · movimiento 1\/2 .*\n$/);
    p.stop(); // idempotente
  });

  it("stop borra el spinner si quedó dibujado", () => {
    const { stream, writes } = fakeStream(true);
    const timers = fakeTimers();
    const p = createProgress({ stream, env: {}, ...timers, handleSignals: false });
    p.handle({ type: "prepare" });
    p.stop();
    expect(writes.at(-1)).toBe("\r\x1b[2K");
  });

  it("CI o TERM=dumb no usan spinner aunque haya TTY", () => {
    expect(isInteractiveStream({ isTTY: true, write: () => true }, { CI: "true" })).toBe(false);
    expect(isInteractiveStream({ isTTY: true, write: () => true }, { TERM: "dumb" })).toBe(false);
    expect(isInteractiveStream({ isTTY: true, write: () => true }, {})).toBe(true);
  });

  it("formatea la duración", () => {
    expect(formatDuration(400)).toBe("0 s");
    expect(formatDuration(17_400)).toBe("17 s");
    expect(formatDuration(65_000)).toBe("1 min 05 s");
  });
});

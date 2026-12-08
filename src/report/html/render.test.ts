/**
 * El reporte se ejecuta en un DOM real (jsdom) para verificar que la página
 * funciona y que el código analizado no puede inyectar HTML ni scripts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { JSDOM } from "jsdom";
import { afterAll, describe, expect, it } from "vitest";
import { buildGame, evaluateMove, moveViews } from "../../analysis/analyze.js";
import { moveFromDirectories } from "../../eval/corpus.js";
import type { BestMove } from "../../core/schema.js";
import { renderHtml, safeJson } from "./render.js";

/** AudioContext mínimo: registra cuántas fuentes de sonido se programan. */
class FakeAudioContext {
  static started = 0;
  state = "running";
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  private node() {
    const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return {
      type: "",
      buffer: null,
      frequency: { ...param },
      Q: { ...param },
      gain: { ...param },
      connect() {},
      start() {
        FakeAudioContext.started++;
      },
      stop() {},
    };
  }
  createBuffer(_c: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createBufferSource() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createGain() { return this.node(); }
  createOscillator() { return this.node(); }
  resume() {}
}

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

async function report(
  files: Array<{ path: string; before?: string; after?: string }>,
  message = "feat: x",
  bestMoves: Record<string, BestMove> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "codechess-html-"));
  dirs.push(dir);
  for (const side of ["before", "after"] as const) {
    mkdirSync(join(dir, side));
    for (const f of files) {
      const content = f[side];
      if (content === undefined) continue;
      mkdirSync(dirname(join(dir, side, f.path)), { recursive: true });
      writeFileSync(join(dir, side, f.path), content);
    }
  }
  const collected = await moveFromDirectories(dir, "abc1234def", message);
  const opts = { mode: "advisory" as const };
  const { move } = evaluateMove(collected, join(dir, "after"), opts);
  // Simula una evaluación con IA ya fusionada (mejor jugada por símbolo).
  for (const ply of move.plies) {
    const bm = bestMoves[ply.symbol];
    if (bm) ply.bestMove = bm;
  }
  const game = buildGame("0000000", "abc1234def", [move], opts);
  return renderHtml({
    game,
    views: moveViews(collected, move),
    mode: "advisory",
    version: "0.0.0-test",
    generatedAt: new Date("2026-11-18T12:00:00Z"),
    ruleTitles: new Map([["ROB-FLOAT-001", "Promesa sin await ni manejo de error"]]),
  });
}

interface LoadOptions {
  /** Simula Web Audio y registra las notas programadas. */
  audio?: boolean;
  /** Simula element.animate (jsdom no lo implementa). */
  animate?: boolean;
}

async function load(html: string, opts: LoadOptions = {}) {
  const errors: string[] = [];
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "http://localhost/",
    beforeParse(window) {
      const w = window as unknown as Record<string, unknown>;
      if (opts.audio) w.AudioContext = FakeAudioContext;
      if (opts.animate) {
        (window.HTMLElement.prototype as unknown as Record<string, unknown>).animate = function () {
          return { onfinish: null, cancel() {} };
        };
      }
    },
  });
  dom.window.addEventListener("error", (e) => errors.push(e.message));
  await new Promise((r) => setTimeout(r, 20));
  const press = (key: string) => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key }));
  return { dom, doc: dom.window.document, errors, press };
}

const sample = [
  {
    path: "src/app.ts",
    before: "export async function signup(email: string) {\n  return email;\n}\n",
    after: [
      "async function sendWelcome(e: string) {}",
      "export async function signup(email: string) {",
      "  sendWelcome(email);",
      "  return email;",
      "}",
      "export function total(xs: any[]) {",
      "  try { return xs.length; } catch {}",
      "}",
      "",
    ].join("\n"),
  },
];

describe("renderHtml", () => {
  it("genera una página autocontenida, sin recursos externos y con CSP", async () => {
    const html = await report(sample);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/\s(src|href)=["']?https?:/i);
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
  });

  it("embebe las fuentes de la guía de diseño y la CSP solo las admite como data:", async () => {
    const html = await report(sample);
    expect(html).toContain("font-src data:");
    for (const family of ["CC Inter", "CC JetBrains Mono", "CC Playfair Display"]) {
      expect(html).toContain(`font-family: "${family}"`);
    }
    expect(html).toMatch(/url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}\)/);
  });

  it("usa el tema oscuro por defecto y el botón alterna con el claro", async () => {
    const { doc } = await load(await report(sample));
    const root = doc.documentElement;
    expect(root.hasAttribute("data-theme")).toBe(false);
    const toggle = doc.querySelector<HTMLButtonElement>(".theme-toggle")!;
    toggle.click();
    expect(root.getAttribute("data-theme")).toBe("light");
    toggle.click();
    expect(root.hasAttribute("data-theme")).toBe(false);
  });

  it("la página se ejecuta sin errores y muestra la revisión", async () => {
    const { doc, errors } = await load(await report(sample));
    expect(errors).toEqual([]);
    expect(doc.querySelector(".brand")?.textContent).toContain("Revisión de partida");
    const plies = [...doc.querySelectorAll(".ply-btn")].map((b) => b.textContent);
    expect(plies.some((t) => t?.includes("signup"))).toBe(true);
    expect(plies.some((t) => t?.includes("total"))).toBe(true);
    expect(doc.querySelectorAll(".code .row").length).toBeGreaterThan(0);
  });

  it("navega con el teclado y anima hacia el cuadro 'jugado'", async () => {
    const { dom, doc, press } = await load(await report(sample));
    const first = doc.querySelector(".board-head .symbol")?.textContent;
    press("ArrowRight");
    const second = doc.querySelector(".board-head .symbol")?.textContent;
    expect(second).not.toBe(first);
    expect(doc.querySelector(".code")?.getAttribute("data-frame")).toBe("before");
    await new Promise((r) => dom.window.setTimeout(r, 500));
    expect(doc.querySelector(".code")?.getAttribute("data-frame")).toBe("played");
    press("1");
    expect(doc.querySelector(".code")?.getAttribute("data-frame")).toBe("before");
  });

  it("muestra la jugada sugerida cuando la regla tiene arreglo", async () => {
    const { doc } = await load(await report(sample));
    const signupBtn = [...doc.querySelectorAll<HTMLButtonElement>(".ply-btn")].find((b) => b.textContent?.includes("signup"))!;
    signupBtn.click();
    const fixBtn = doc.querySelector<HTMLButtonElement>(".fix-btn");
    expect(fixBtn).not.toBeNull();
    fixBtn!.click();
    const code = doc.querySelector(".code")!;
    expect(code.className).toContain("morph");
    // Sin animación (jsdom), el tablero muestra directamente la posición final.
    expect(doc.querySelector(".morph-board")?.textContent).toContain("  await sendWelcome(email);");
    expect([...doc.querySelectorAll(".morph-board .tok-new")].map((t) => t.textContent)).toEqual(["await"]);
    expect(doc.querySelector(".frame-label")?.textContent).toContain("Arreglo automático (regla)");
  });

  it("indica que la jugada con código llegará con la IA cuando no hay arreglo", async () => {
    const { doc } = await load(await report(sample));
    const totalBtn = [...doc.querySelectorAll<HTMLButtonElement>(".ply-btn")].find((b) => b.textContent?.includes("total"))!;
    totalBtn.click();
    expect(doc.querySelector(".note")?.textContent).toContain("IA");
  });

  it("el código analizado no puede inyectar HTML ni scripts", async () => {
    const evil = [
      "export const a = '</script><script>window.__pwned = 1</script>';",
      'export const b = "<img src=x onerror=\\"window.__pwned2 = 1\\">";',
      "",
    ].join("\n");
    const html = await report([{ path: "src/evil.ts", after: evil }]);
    expect(html).not.toContain("</script><script>window.__pwned");
    const { dom, doc, errors } = await load(html);
    expect(errors).toEqual([]);
    const w = dom.window as unknown as Record<string, unknown>;
    expect(w.__pwned).toBeUndefined();
    expect(w.__pwned2).toBeUndefined();
    expect(doc.querySelector(".code img")).toBeNull();
    const texts = [...doc.querySelectorAll(".code .txt")].map((t) => t.textContent).join("\n");
    expect(texts).toContain("</script><script>window.__pwned = 1</script>");
  });

  it("una partida sin jugadas muestra un estado vacío", async () => {
    const html = await report([{ path: "README.md", after: "# hola\n" }]);
    const { doc, errors } = await load(html);
    expect(errors).toEqual([]);
    expect(doc.querySelector(".empty-state")?.textContent).toContain("no tiene jugadas");
  });
});

describe("cuadro Sugerido: reacomodo de piezas y sonido", () => {
  const totalCode = "export function total(xs: readonly unknown[]) {\n  try { return xs.length; } catch (error) { throw error; }\n}";
  const withAi = () =>
    report(sample, "feat: x", {
      total: { gap: "significant", description: "Tipar y no ocultar el error.", code: totalCode },
      signup: { gap: "none", description: "Correcto." },
    });

  const plyButton = (doc: Document, name: string) =>
    [...doc.querySelectorAll<HTMLButtonElement>(".ply-btn")].find((b) => b.textContent?.includes(name))!;

  it("la mejor jugada de la IA habilita Sugerido y su botón abre el reacomodo", async () => {
    const { doc, errors } = await load(await withAi());
    plyButton(doc, "total").click();
    const tab = [...doc.querySelectorAll<HTMLButtonElement>(".tabs button")].find((b) => b.textContent === "Sugerido")!;
    expect(tab.disabled).toBe(false);
    const card = doc.querySelector(".finding.best-move")!;
    card.querySelector<HTMLButtonElement>(".fix-btn")!.click();
    expect(doc.querySelector(".frame-label")?.textContent).toContain("Jugada sugerida (IA)");
    expect(doc.querySelector(".morph-board")?.textContent).toBe(totalCode);
    const added = [...doc.querySelectorAll(".morph-board .tok-new")].map((t) => t.textContent);
    expect(added).toEqual(expect.arrayContaining(["readonly", "unknown", "error", "throw"]));
    expect(added).not.toContain("total");
    expect(errors).toEqual([]);
  });

  it("explica por qué Sugerido está deshabilitado", async () => {
    const noAi = await load(await report(sample));
    plyButton(noAi.doc, "total").click();
    const tab = [...noAi.doc.querySelectorAll<HTMLButtonElement>(".tabs button")].find((b) => b.textContent === "Sugerido")!;
    expect(tab.disabled).toBe(true);
    expect(tab.title).toContain("no hay evaluación con IA");

    const ai = await load(await withAi());
    plyButton(ai.doc, "signup").click();
    const fixBtn = ai.doc.querySelector<HTMLButtonElement>(".tabs button:nth-child(3)")!;
    // signup tiene el arreglo automático de ROB-FLOAT-001: Sugerido sigue habilitado por la regla.
    expect(fixBtn.disabled).toBe(false);
  });

  it("tokeniza sin perder texto y empareja las palabras que cambian de lugar", async () => {
    const { dom } = await load(await report(sample));
    const api = (dom.window as unknown as { __codechess: { tokenize: (t: string) => Array<{ text: string; space: boolean }>; matchTokens: (a: unknown[], b: unknown[]) => { aToB: number[]; bToA: number[] } } }).__codechess;
    const text = "const a = `x\ny`; // fin\nf(a, b)";
    expect(api.tokenize(text).map((t) => t.text).join("")).toBe(text);

    const from = api.tokenize("a b c");
    const to = api.tokenize("c a b d");
    const m = api.matchTokens(from, to);
    const word = (tokens: Array<{ text: string }>, i: number) => tokens[i]!.text;
    // "c" cambió de lugar: viaja (emparejada), no desaparece; "d" es nueva.
    const cFrom = from.findIndex((t) => t.text === "c");
    expect(word(to, m.aToB[cFrom]!)).toBe("c");
    expect(m.bToA[to.findIndex((t) => t.text === "d")]).toBe(-1);
  });

  it("con animación: capturas en la capa, sonidos con tope y tono final; con 🔇 no suena", async () => {
    FakeAudioContext.started = 0;
    const html = await report(sample, "feat: x", {
      total: {
        gap: "significant",
        description: "Reescritura.",
        code: Array.from({ length: 20 }, (_, i) => `const v${i} = ${i};`).join("\n"),
      },
    });
    const { dom, doc } = await load(html, { audio: true, animate: true });
    plyButton(doc, "total").click();
    doc.querySelector<HTMLButtonElement>(".finding.best-move .fix-btn")!.click();
    await new Promise((r) => dom.window.setTimeout(r, 450));
    const log = (dom.window as unknown as { __codechess: { soundLog: Array<{ type: string }> } }).__codechess.soundLog;
    const count = (type: string) => log.filter((l) => l.type === type).length;
    expect(count("move")).toBe(8); // tope de 8 "clacs" aunque haya muchas piezas nuevas
    expect(count("capture")).toBe(3); // tope de 3 capturas
    expect(count("best")).toBe(1);
    expect(doc.querySelectorAll(".morph-layer .captured").length).toBeGreaterThan(3);
    expect(FakeAudioContext.started).toBeGreaterThan(0);

    // Silenciar: se recuerda y deja de sonar.
    doc.querySelector<HTMLButtonElement>(".sound-toggle")!.click();
    expect(dom.window.localStorage.getItem("codechess-sound")).toBe("off");
    const before = log.length;
    doc.querySelector<HTMLButtonElement>(".frames .replay")!.click();
    await new Promise((r) => dom.window.setTimeout(r, 450));
    expect(log.length).toBe(before);
  });

  it("el código sugerido no puede inyectar HTML", async () => {
    const evil = 'export function total() {\n  return "</script><img src=x onerror=window.__pwned=1>";\n}';
    const { dom, doc } = await load(await report(sample, "feat: x", { total: { gap: "minor", description: "d", code: evil } }));
    plyButton(doc, "total").click();
    doc.querySelector<HTMLButtonElement>(".finding.best-move .fix-btn")!.click();
    expect(doc.querySelector(".morph-board img")).toBeNull();
    expect((dom.window as unknown as Record<string, unknown>).__pwned).toBeUndefined();
    expect(doc.querySelector(".morph-board")?.textContent).toBe(evil);
  });
});

describe("safeJson", () => {
  it("escapa los caracteres que podrían cerrar el <script>", () => {
    const out = safeJson({ s: "</script>&\u2028" });
    expect(out).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(out)).toEqual({ s: "</script>&\u2028" });
  });
});

/**
 * Vías de IA sin costo (ADR-009, ADR-010): intercambio con el agente de código, Ollama local y
 * recomendación según el equipo. Sin red: `fetch` se simula.
 */
import { describe, expect, it } from "vitest";
import type { AiMoveReport } from "../analysis/analyze.js";
import { ConfigError, parseConfig } from "../config/config.js";
import type { AiMoveInput } from "./context.js";
import { checkOllama, diagnose, LOCAL_MODEL_TIERS, recommendLocalModel } from "./doctor.js";
import { buildRequestFile, ExchangeError, ImportedProvider, parseResponseFile, UNKNOWN_AGENT } from "./exchange.js";
import { FALLBACK_LOCAL_MODEL, isLoopbackHost, makeAiOptions, makeProvider, resolveModel, resolveOllamaHost } from "./factory.js";
import { MAX_RESPONSE_BYTES, normalizeOllamaHost, OllamaProvider } from "./ollama.js";
import { FATAL_AI_ERRORS } from "./provider.js";
import { SYSTEM_PROMPT } from "./prompt.js";

const input: AiMoveInput = {
  sha: "abc1234",
  message: "fix: x",
  imports: [],
  plies: [{ plyId: "src/a.ts#f", filePath: "src/a.ts", symbol: "f", symbolKind: "function", diff: "+      2 |   x();", staticFindings: [] }],
  omitted: [],
  redactions: 0,
};

const validResponse = {
  plies: [
    {
      plyId: "src/a.ts#f",
      natures: ["corrective"],
      verdict: "Bien",
      bestMove: { gap: "none", description: "Correcto.", code: "" },
      findings: [],
    },
  ],
};

// ---------------------------------------------------------------------------

describe("intercambio con el agente de código", () => {
  const report: AiMoveReport = { sha: "abc1234", input, estimate: { inputTokens: 1 } };
  const empty: AiMoveReport = { ...report, sha: "def5678", input: { ...input, sha: "def5678", plies: [] } };

  it("la solicitud trae instrucciones, prompt, schema y solo los movimientos con jugadas", () => {
    const req = buildRequestFile("base", "head", [report, empty]);
    expect(req).toMatchObject({ format: "codechess-ai-request", version: 1, base: "base", head: "head", systemPrompt: SYSTEM_PROMPT });
    expect(req.moves).toHaveLength(1);
    expect(req.moves[0]).toMatchObject({ sha: "abc1234", plyIds: ["src/a.ts#f"] });
    expect(req.moves[0]!.prompt).toContain('<ply id="src/a.ts#f"');
    expect((req.responseSchema as { properties: Record<string, unknown> }).properties).toHaveProperty("plies");
  });

  it("valida la respuesta e indica qué corregir", () => {
    const parsed = parseResponseFile({ format: "codechess-ai-response", version: 1, moves: [{ sha: "abc1234", response: validResponse }] });
    expect(parsed.responses.get("abc1234")?.plies[0]?.plyId).toBe("src/a.ts#f");
    expect(parsed.agent).toBeNull();

    const broken = { moves: [{ sha: "abc1234", response: { plies: [{ ...validResponse.plies[0], bestMove: { gap: "enorme" } }] } }] };
    expect(() => parseResponseFile(broken)).toThrow(ExchangeError);
    expect(() => parseResponseFile(broken)).toThrow(/gap/);
  });

  it("ImportedProvider devuelve la respuesta guardada, sin costo, y avisa si falta un movimiento", async () => {
    const p = new ImportedProvider(parseResponseFile({ moves: [{ sha: "abc1234", response: validResponse }] }));
    expect(p.billing).toBe("agent");
    expect(p.name).toBe(UNKNOWN_AGENT);
    await expect(p.evaluateMove(input)).resolves.toMatchObject({ usage: { input: 0, output: 0 } });
    await expect(p.evaluateMove({ ...input, sha: "zzz9999" })).rejects.toMatchObject({ kind: "invalid-output" });
  });

  it("la respuesta indica qué agente evaluó y CodeChess lo muestra como proveedor, sin costo", async () => {
    const p = new ImportedProvider(parseResponseFile({ agent: "codex", moves: [{ sha: "abc1234", response: validResponse }] }));
    expect(p.name).toBe("codex");
    expect(p.model).toBe("codex");
    expect(() => parseResponseFile({ agent: "", moves: [] })).toThrow(ExchangeError);
  });
});

// ---------------------------------------------------------------------------

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return handler(String(url), init);
  }) as typeof fetch;
  return { impl, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("OllamaProvider", () => {
  it("envía el schema en format, num_ctx explícito y stream: true; lee el uso de tokens", async () => {
    const { impl, calls } = fakeFetch(() =>
      json(200, { message: { content: JSON.stringify(validResponse) }, done: true, done_reason: "stop", prompt_eval_count: 900, eval_count: 120 }),
    );
    const p = new OllamaProvider({ model: "qwen2.5-coder:7b", numCtx: 16_384, host: "127.0.0.1:11434", fetchImpl: impl });
    const r = await p.evaluateMove(input);

    expect(calls[0]!.url).toBe("http://127.0.0.1:11434/api/chat");
    const body = calls[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ model: "qwen2.5-coder:7b", stream: true, options: { num_ctx: 16_384, temperature: 0 } });
    expect((body.options as Record<string, unknown>).seed).toBeUndefined();
    expect(body.format).toMatchObject({ type: "object", properties: { plies: expect.any(Object) } });
    expect((body.messages as Array<{ content: string }>)[0]!.content).toContain("JSON Schema");
    expect(r.usage).toEqual({ input: 900, output: 120 });
    expect(p.billing).toBe("local");
  });

  it("lee la respuesta en streaming (NDJSON en pedazos) y avisa de cada fase", async () => {
    const text = JSON.stringify(validResponse);
    const pieces = [text.slice(0, 10), text.slice(10, 25), text.slice(25)];
    const lines = [
      ...pieces.map((c) => JSON.stringify({ message: { content: c }, done: false })),
      JSON.stringify({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 50, eval_count: 3 }),
    ].join("\n");
    // Los bytes llegan cortados en lugares arbitrarios, incluso a mitad de una línea.
    const bytes = new TextEncoder().encode(`${lines}\n`);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    });
    const { impl } = fakeFetch(() => new Response(stream, { status: 200, headers: { "content-type": "application/x-ndjson" } }));
    const events: string[] = [];
    const p = new OllamaProvider({ model: "m", numCtx: 16_384, fetchImpl: impl });
    const r = await p.evaluateMove(input, { onProgress: (e) => events.push(e.type === "generating" ? `generating:${e.outputTokens}` : e.type) });
    expect(r.response).toEqual(validResponse);
    expect(r.usage).toEqual({ input: 50, output: 3 });
    expect(events).toEqual(["waiting", "generating:1", "generating:2", "generating:3", "validating"]);
  });

  it("en un reintento varía la generación (temperature y seed)", async () => {
    const { impl, calls } = fakeFetch(() => json(200, { message: { content: JSON.stringify(validResponse) }, done: true }));
    const p = new OllamaProvider({ model: "m", numCtx: 16_384, fetchImpl: impl, batchSize: 3 });
    await p.evaluateMove(input, { attempt: 1 });
    expect((calls[0]!.body as { options: Record<string, unknown> }).options).toMatchObject({ temperature: 0.3, seed: 1 });
    expect(p.maxPliesPerRequest).toBe(3);
  });

  it("un error a mitad del stream es un error de Ollama", async () => {
    const body = `${JSON.stringify({ message: { content: "{" }, done: false })}\n${JSON.stringify({ error: "model runner has unexpectedly stopped" })}\n`;
    const { impl } = fakeFetch(() => new Response(body, { status: 200 }));
    const p = new OllamaProvider({ model: "m", numCtx: 16_384, fetchImpl: impl });
    await expect(p.evaluateMove(input)).rejects.toMatchObject({ kind: "api", message: expect.stringMatching(/unexpectedly stopped/) });
  });

  const withCause = (code: string) => () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code } }));

  it.each([
    ["ECONNREFUSED", "network", /no está corriendo/],
    ["ENOTFOUND", "network", /No se encontró el host/],
    ["EAI_AGAIN", "network", /No se encontró el host/],
    ["UND_ERR_CONNECT_TIMEOUT", "network", /no respondió a la conexión/],
    ["EHOSTUNREACH", "network", /no respondió a la conexión/],
    ["UND_ERR_HEADERS_TIMEOUT", "timeout", /empezar a responder/],
    ["UND_ERR_BODY_TIMEOUT", "timeout", /dejó de enviar datos/],
    ["ECONNRESET", "network", /cerró la conexión/],
    ["UND_ERR_SOCKET", "network", /cerró la conexión/],
    ["EPROTO", "network", /\(EPROTO\)/],
  ] as const)("fetch falla con %s → AiError(%s) con la causa real", async (code, kind, message) => {
    const { impl } = fakeFetch(withCause(code));
    const p = new OllamaProvider({ model: "m", numCtx: 16_384, host: "127.0.0.1:11434", fetchImpl: impl });
    await expect(p.evaluateMove(input)).rejects.toMatchObject({ kind, message: expect.stringMatching(message) });
  });

  it("nuestro límite de tiempo y un corte del stream también se explican", async () => {
    const slow = fakeFetch(() => Promise.reject(Object.assign(new Error("timeout"), { name: "TimeoutError" })));
    const p1 = new OllamaProvider({ model: "m", numCtx: 16_384, fetchImpl: slow.impl, timeoutMs: 120_000 });
    await expect(p1.evaluateMove(input)).rejects.toMatchObject({
      kind: "timeout",
      message: expect.stringMatching(/más de 2 minutos.*ai\.ollama\.timeoutMinutes/),
    });

    const broken = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(`${JSON.stringify({ message: { content: "{" } })}\n`));
        c.error(Object.assign(new TypeError("terminated"), { cause: { code: "UND_ERR_BODY_TIMEOUT" } }));
      },
    });
    const cut = fakeFetch(() => new Response(broken, { status: 200 }));
    const p2 = new OllamaProvider({ model: "m", numCtx: 16_384, fetchImpl: cut.impl });
    await expect(p2.evaluateMove(input)).rejects.toMatchObject({ kind: "timeout" });
  });

  it.each([
    ["sin conexión", () => Promise.reject(new TypeError("fetch failed")), "network", /ollama serve/],
    ["modelo sin descargar", () => json(404, { error: 'model "qwen2.5-coder:7b" not found, try pulling it first' }), "not-found", /ollama pull qwen2.5-coder:7b/],
    ["respuesta cortada", () => json(200, { message: { content: "{" }, done_reason: "length" }), "truncated", /numCtx/],
    ["JSON inválido", () => json(200, { message: { content: "no es json" }, done_reason: "stop" }), "invalid-output", /JSON/],
    ["formato incorrecto", () => json(200, { message: { content: '{"plies":[{"plyId":1}]}' }, done_reason: "stop" }), "invalid-output", /formato/],
    ["respuesta enorme", () => new Response("x".repeat(MAX_RESPONSE_BYTES + 1), { status: 200 }), "invalid-output", /MB/],
  ] as const)("%s → AiError(%s)", async (_, handler, kind, message) => {
    const { impl } = fakeFetch(handler as () => Response);
    const p = new OllamaProvider({ model: "qwen2.5-coder:7b", numCtx: 16_384, fetchImpl: impl });
    await expect(p.evaluateMove(input)).rejects.toMatchObject({ kind, message: expect.stringMatching(message) });
  });

  it("normaliza el host", () => {
    expect(normalizeOllamaHost(undefined)).toBe("http://127.0.0.1:11434");
    expect(normalizeOllamaHost("pc-gpu:11434/")).toBe("http://pc-gpu:11434");
    expect(normalizeOllamaHost("https://ollama.local")).toBe("https://ollama.local");
  });
});

// ---------------------------------------------------------------------------

describe("recomendación según el equipo", () => {
  it.each([
    [8, null],
    [16, "qwen2.5-coder:7b"],
    [24, "qwen2.5-coder:14b"],
    [32, "qwen2.5-coder:32b"],
    [128, "qwen2.5-coder:32b"],
  ] as const)("%d GB → %s", (gb, model) => {
    expect(recommendLocalModel(gb)?.model ?? null).toBe(model);
  });

  it("la tabla está ordenada de mayor a menor memoria", () => {
    const mins = LOCAL_MODEL_TIERS.map((t) => t.minGb);
    expect(mins).toEqual([...mins].sort((a, b) => b - a));
  });

  it("doctor detecta Ollama, sus modelos y las credenciales", async () => {
    const { impl } = fakeFetch((url) =>
      url.endsWith("/api/tags") ? json(200, { models: [{ name: "qwen2.5-coder:7b" }] }) : json(200, { version: "0.9.0" }),
    );
    const d = await diagnose({ memoryGb: 16, env: { ANTHROPIC_API_KEY: "x" }, fetchImpl: impl });
    expect(d).toMatchObject({
      memoryGb: 16,
      recommendation: { model: "qwen2.5-coder:7b" },
      ollama: { reachable: true, version: "0.9.0", models: ["qwen2.5-coder:7b"] },
      anthropicCredentials: true,
    });
    const down = await checkOllama(undefined, (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch);
    expect(down).toMatchObject({ reachable: false, models: [] });
  });
});

describe("fábrica de proveedores", () => {
  const config = (ai: Record<string, unknown>) => parseConfig({ ai }, new Set()).config;

  it("elige el modelo local según la memoria, salvo que la configuración fije uno", () => {
    expect(resolveModel(config({}), 16)).toBe("qwen2.5-coder:7b");
    expect(resolveModel(config({}), 8)).toBe(FALLBACK_LOCAL_MODEL);
    expect(resolveModel(config({ provider: "ollama" }), 16)).toBe("qwen2.5-coder:7b");
    expect(resolveModel(config({ provider: "ollama" }), 32)).toBe("qwen2.5-coder:32b");
    expect(resolveModel(config({ provider: "ollama", model: "llama3.1:8b" }), 32)).toBe("llama3.1:8b");
  });

  it("con Ollama, el presupuesto de entrada entra en la ventana de contexto", () => {
    const opts = makeAiOptions(config({ provider: "ollama", maxInputTokens: 30_000, ollama: { numCtx: 8192 } }), { dryRun: true, memoryGb: 16 });
    expect(opts.provider).toBeInstanceOf(OllamaProvider);
    expect(opts.maxInputTokens).toBe(8192 - 4000);
    expect(makeProvider(config({}), 16)).toBeInstanceOf(OllamaProvider);
  });

  it("pasa a Ollama el tamaño de lote y el límite de tiempo de la configuración", () => {
    const p = makeProvider(config({ ollama: { batchSize: 3, timeoutMinutes: 25 } }), 16);
    expect(p.maxPliesPerRequest).toBe(3);
    expect((p as unknown as { timeoutMs: number }).timeoutMs).toBe(25 * 60_000);
  });

  it("reconoce los hosts locales", () => {
    for (const h of ["127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434", "http://127.1.2.3"]) {
      expect(isLoopbackHost(h)).toBe(true);
    }
    for (const h of ["http://10.0.0.5:11434", "https://ollama.example.com", "http://127.0.0.1.evil.com"]) {
      expect(isLoopbackHost(h)).toBe(false);
    }
  });

  it("la configuración del repo no puede mandar el código a un Ollama remoto; OLLAMA_HOST sí", () => {
    const remote = config({ provider: "ollama", ollama: { host: "http://attacker.example:80" } });
    expect(() => resolveOllamaHost(remote, {})).toThrow(ConfigError);
    expect(resolveOllamaHost(remote, { OLLAMA_HOST: "http://gpu.lan:11434" })).toBe("http://gpu.lan:11434");
    expect(resolveOllamaHost(config({ provider: "ollama", ollama: { host: "127.0.0.1:11500" } }), {})).toBe("http://127.0.0.1:11500");
    expect(resolveOllamaHost(config({ provider: "ollama" }), {})).toBe("http://127.0.0.1:11434");
  });

  it.each(["http://127.0.0.1:8080/x?", "http://localhost:11434/api", "http://user:pw@127.0.0.1:11434", "ftp://127.0.0.1:11434"])(
    "desde la configuración no acepta rutas, credenciales ni otros protocolos: %s",
    (host) => {
      expect(() => resolveOllamaHost(config({ provider: "ollama", ollama: { host } }), {})).toThrow(ConfigError);
    },
  );

  it("OLLAMA_HOST (de quien ejecuta) sigue aceptando cualquier servidor", () => {
    expect(resolveOllamaHost(config({ provider: "ollama" }), { OLLAMA_HOST: "https://gpu.lan/ollama" })).toBe("https://gpu.lan/ollama");
  });
});

describe("errores fatales", () => {
  it("sin conexión, sin respuesta a tiempo o sin el modelo se deja de intentar con el resto de los movimientos", () => {
    expect([...FATAL_AI_ERRORS].sort()).toEqual(["network", "not-found", "timeout"]);
  });
});

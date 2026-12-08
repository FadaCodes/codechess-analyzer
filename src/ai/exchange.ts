/**
 * Intercambio con el agente de código del usuario (Claude Code, Codex, Kiro, Copilot…).
 *
 * CodeChess nunca llama al agente ni toca sus credenciales (ADR-009, ADR-010): exporta
 * la solicitud a un archivo, el agente la evalúa por su cuenta y escribe la respuesta,
 * y CodeChess la importa con `ImportedProvider`, que reutiliza la fusión de siempre.
 */
import { z } from "zod";
import type { AiMoveReport } from "../analysis/analyze.js";
import { renderUserPrompt } from "./context.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import { AiError, type AiMoveResult, type AiProvider } from "./provider.js";
import type { AiMoveInput } from "./context.js";
import { type AiResponse, AiResponseSchema } from "./schema.js";

export const EXCHANGE_VERSION = 1;

export interface AiRequestFile {
  format: "codechess-ai-request";
  version: typeof EXCHANGE_VERSION;
  base: string;
  head: string;
  /** Instrucciones para quien responde (el agente). */
  instructions: string;
  systemPrompt: string;
  /** JSON Schema que debe cumplir cada `response`. */
  responseSchema: unknown;
  moves: Array<{
    sha: string;
    message: string;
    /** Ids de las jugadas que hay que evaluar (una entrada por cada una en la respuesta). */
    plyIds: string[];
    /** Datos del movimiento: diff numerado, imports, hallazgos de las reglas. */
    prompt: string;
  }>;
}

export const RESPONSE_INSTRUCTIONS = [
  "Evalúa cada movimiento de `moves` siguiendo `systemPrompt`.",
  "Escribe un archivo JSON con la forma { \"format\": \"codechess-ai-response\", \"version\": 1, \"agent\": <tu nombre corto, p. ej. claude-code, codex, kiro>, \"moves\": [ { \"sha\": <sha del movimiento>, \"response\": <objeto que cumple responseSchema> } ] }.",
  "En cada `response`, incluye una entrada en `plies` por cada id de `plyIds`, usando exactamente ese id.",
  "Escribe los textos en español. No agregues campos que no estén en el schema.",
].join("\n");

export function buildRequestFile(base: string, head: string, moves: readonly AiMoveReport[]): AiRequestFile {
  return {
    format: "codechess-ai-request",
    version: EXCHANGE_VERSION,
    base,
    head,
    instructions: RESPONSE_INSTRUCTIONS,
    systemPrompt: SYSTEM_PROMPT,
    responseSchema: z.toJSONSchema(AiResponseSchema),
    moves: moves
      .filter((m) => m.input.plies.length > 0)
      .map((m) => ({
        sha: m.sha,
        message: m.input.message,
        plyIds: m.input.plies.map((p) => p.plyId),
        prompt: renderUserPrompt(m.input),
      })),
  };
}

export const AiResponseFileSchema = z.object({
  format: z.literal("codechess-ai-response").optional(),
  version: z.literal(EXCHANGE_VERSION).optional(),
  /** Quién evaluó (p. ej. "codex"). Opcional: las respuestas anteriores no lo traen. */
  agent: z.string().trim().min(1).max(40).optional(),
  moves: z.array(z.object({ sha: z.string().min(1), response: AiResponseSchema })),
});

export class ExchangeError extends Error {
  override name = "ExchangeError";
}

/** Nombre que se muestra cuando la respuesta no dice qué agente la escribió. */
export const UNKNOWN_AGENT = "tu agente";

export interface ImportedResponses {
  /** Agente que evaluó, si la respuesta lo indica. */
  agent: string | null;
  responses: Map<string, AiResponse>;
}

/** Valida el archivo de respuesta; los errores indican exactamente qué corregir. */
export function parseResponseFile(raw: unknown): ImportedResponses {
  const parsed = AiResponseFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ExchangeError(`La respuesta de IA no tiene el formato esperado:\n${z.prettifyError(parsed.error)}`);
  }
  return {
    agent: parsed.data.agent ?? null,
    responses: new Map(parsed.data.moves.map((m) => [m.sha, m.response])),
  };
}

/**
 * Proveedor que devuelve respuestas ya calculadas por el agente del usuario.
 * El costo es 0 para CodeChess: el uso corre por cuenta del agente.
 */
export class ImportedProvider implements AiProvider {
  readonly name: string;
  readonly model: string;
  readonly billing = "agent" as const;
  private readonly responses: ReadonlyMap<string, AiResponse>;

  constructor(imported: ImportedResponses) {
    this.responses = imported.responses;
    this.name = imported.agent ?? UNKNOWN_AGENT;
    this.model = this.name;
  }

  async evaluateMove(input: AiMoveInput): Promise<AiMoveResult> {
    const response = this.responses.get(input.sha);
    if (!response) {
      throw new AiError("invalid-output", `La respuesta importada no incluye el movimiento ${input.sha.slice(0, 7)}.`);
    }
    return { response, usage: { input: 0, output: 0 } };
  }
}

/** Proveedor de marcador para exportar: nunca se le pide evaluar (se usa en modo simulación). */
export class ExportOnlyProvider implements AiProvider {
  readonly name = UNKNOWN_AGENT;
  readonly model = UNKNOWN_AGENT;
  readonly billing = "agent" as const;

  async evaluateMove(): Promise<AiMoveResult> {
    throw new AiError("api", "ExportOnlyProvider no evalúa: solo se usa con --ai-export.");
  }
}

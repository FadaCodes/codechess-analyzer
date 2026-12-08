# ADR-010 — La skill sirve a cualquier agente de código

- **Estado:** Aceptada
- **Fecha:** 2026-12-02
- **Amplía:** [ADR-009](ADR-009-ia-sin-costo.md)

## Contexto

ADR-009 permitió que la evaluación con IA la hiciera Claude Code: CodeChess exporta
la solicitud (`--ai-export`), el agente la evalúa y escribe la respuesta, y
CodeChess la importa (`--ai-import`). El protocolo nunca dependió de Claude: son dos
archivos JSON. Lo que sí estaba atado a Claude Code era lo de alrededor:

- la skill se instalaba solo en `.claude/skills/`;
- el `SKILL.md` usaba `$ARGUMENTS` y `argument-hint`, propios de Claude Code;
- los mensajes decían "Claude Code" y hablaban de su suscripción;
- `ImportedProvider` se llamaba `claude-code` de forma fija.

Muchas personas usan otro agente: Codex, Kiro, GitHub Copilot, Cursor, Gemini CLI…
Desde diciembre de 2025 el formato de skills (una carpeta con `SKILL.md`) es un
estándar abierto, Agent Skills, que varios agentes leen de forma nativa
(investigación del 2-dic-2026):

| Agente | Carpeta de proyecto | Carpeta personal |
|---|---|---|
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Codex (y la carpeta neutra del estándar) | `.agents/skills/` | `~/.agents/skills/` |
| Kiro | `.kiro/skills/` | `~/.kiro/skills/` |
| GitHub Copilot | `.github/skills/` | — |

Otros agentes (Cursor, Gemini CLI, Windsurf) tienen formatos propios o un soporte
no confirmado.

## Decisión

1. **Una sola skill genérica.**
   - `skills/codechess-review/SKILL.md` usa solo los campos del estándar (`name`,
     `description`) y una redacción neutra ("tú, el agente").
   - El objetivo se toma de lo que pidió el usuario, no de `$ARGUMENTS`. Claude Code
     anexa los argumentos igual.
   - Su **sección 0** le dice a un agente que no la reconoce que cree el equivalente
     en su formato nativo (skill, comando, regla, steering), sin cambiar los pasos,
     y que la regenere si CodeChess la actualiza.

2. **Instalación mixta.**
   - Si el agente lee `SKILL.md` de forma nativa (tabla `AGENTS` en
     `src/skill/agents.ts`), CodeChess copia el archivo en su carpeta. Es
     determinista y no gasta tokens.
   - Si el agente se reconoce pero usa otro formato (`ADAPT_AGENTS`), o la persona
     elige "Otro", la skill queda en la carpeta neutra `.agents/skills/`. CodeChess
     imprime una frase para pegar en el agente: «Lee … y créala como skill o comando
     nativo tuyo, siguiendo su sección 0».

3. **Preguntar siempre, nunca decidir.** `npx @fadacode/codechess-analyzer skill install`:
   - detecta los agentes por sus carpetas o archivos (`.claude/`, `.agents/`,
     `AGENTS.md`, `.kiro/`, `.github/copilot-instructions.md`, `.cursor/`…);
   - muestra el plan: qué carpeta se crea, cuál ya está al día y cuál tiene una
     versión distinta;
   - pide confirmación antes de escribir;
   - si no detecta nada, lo dice, explica que el siguiente paso es elegir el agente
     y pregunta cuál se usa;
   - sin una terminal interactiva (CI, o cuando lo ejecuta un agente), no decide:
     sale con código 1 y pide `--agent` y/o `--yes`.
   - `skill uninstall` sigue la misma regla.

4. **El autor de la respuesta se registra.**
   - El archivo de respuesta acepta un campo opcional, `"agent": "codex"`.
     `ImportedProvider` lo usa como nombre ("respuesta importada de codex").
   - Las respuestas sin `agent` siguen siendo válidas y se muestran como "tu
     agente".
   - El modo de cobro `subscription` pasa a llamarse `agent`. Los mensajes dicen
     "Costo de API para CodeChess: ninguno", sin suponer qué plan tiene la persona.

## Consecuencias

- Cualquier agente que lea archivos, ejecute comandos y escriba JSON puede hacer la
  evaluación. Los que no tienen formato de skill compatible se adaptan solos.
- Sumar un agente nativo es agregar una fila a `AGENTS`, con su test.
- `ai doctor` muestra los agentes detectados y el estado de la skill en cada uno.
  El aviso sobre `ANTHROPIC_API_KEY` aparece solo si se detecta Claude Code.
- **Pendiente:** probar de punta a punta con Codex, Kiro y Copilot reales. Las
  carpetas siguen su documentación pública del 2-dic-2026. Con Claude Code el flujo
  ya se probó (ADR-009).

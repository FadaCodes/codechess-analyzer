# ADR-011 — Se retira el modo por API de pago

- **Estado:** Aceptada
- **Fecha:** 2026-12-08
- **Modifica:** [ADR-008](ADR-008-evaluacion-con-ia.md), [ADR-009](ADR-009-ia-sin-costo.md)

## Contexto

ADR-008 implementó la evaluación con IA llamando a la API de Anthropic con una API
key del usuario y pago por uso. ADR-009 y ADR-010 agregaron dos vías sin costo: el
agente de código del usuario (por intercambio de archivos) y un modelo local con
Ollama. El modo por API quedó como opción "experimental, para CI":

- nunca se validó contra la API real;
- obligaba a mantener una dependencia opcional (`@anthropic-ai/sdk`), una tabla de
  precios que cambia y una estimación de costo en USD;
- era la única vía que podía generar gastos al usuario, y la que más explicaciones
  necesitaba (dónde guardar la key, por qué no ponerla en el shell).

## Decisión

Para la primera versión pública, CodeChess no llama a APIs de pago:

1. Se elimina el proveedor de Anthropic, el SDK opcional, la tabla de precios y todo
   cálculo de costo. `--dry-run` informa tokens estimados, no dinero.
2. `ai.provider` admite solo `ollama`, que pasa a ser el valor por defecto de `--ai`.
   `ai.effort` desaparece (solo lo usaba la API).
3. Una configuración con `"provider": "anthropic"` o `ai.effort` falla con un mensaje
   que explica el cambio y las alternativas, no con un error de validación genérico.
4. Se conserva el aviso de `ai doctor` sobre `ANTHROPIC_API_KEY` en el entorno: no es
   para CodeChess, sino para que Claude Code no cobre la skill por API.
5. Se conserva la regla `SEC-SECRET-001` para claves `sk-ant-…`: es detección de
   secretos, no integración.

## Consecuencias

- La IA tiene dos modos y ambos son gratuitos para CodeChess: el agente de código
  (`codechess skill install`) y Ollama (`--ai`).
- La interfaz `AiProvider` se mantiene: si en el futuro se suma un proveedor remoto,
  se hará con un ADR nuevo y validado de punta a punta antes de publicarlo.
- 0.1.0 no se había publicado, así que no hay usuarios que migrar; aun así el mensaje
  de error cubre configuraciones copiadas de la documentación anterior.

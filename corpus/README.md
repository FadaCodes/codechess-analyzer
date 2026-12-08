# Corpus de evaluación de CodeChess

El corpus es el **conjunto de verdad** contra el que se mide CodeChess. Sin él no se
pueden calibrar umbrales ni verificar los criterios Q1–Q6 de
[ADR-005](../docs/fase-0/ADR-005-criterios-de-aceptacion-mvp.md).

## Objetivo de la fase 0

| Meta | Estado |
|---|---|
| 11 casos semilla sintéticos (cubren cada regla y cada clasificación del MVP) | Hecho, **pendiente de revisión humana** |
| 30–50 casos **reales** extraídos de repositorios | 35 candidatos de Hono en [`candidates/`](candidates/README.md), **pendientes de etiquetar** |
| División 70 % calibración / 30 % prueba | Se asigna al etiquetar |

## Estructura de un caso

```
cases/C001-validacion-email/
├── case.json          # metadatos y etiquetas esperadas (ver schema/case.schema.json)
├── before/            # archivos tal como estaban antes del movimiento
│   └── src/user.service.ts
└── after/             # archivos después del movimiento (mismas rutas relativas)
    └── src/user.service.ts
```

- Un archivo nuevo existe solo en `after/`; uno borrado, solo en `before/`.
- El diff se genera con `git diff --no-index before after`; no se guarda a mano.

## Cómo conseguir casos reales

1. **Repos propios**: buscar en tu historial commits representativos
   (`git log --oneline`), y copiar los archivos con
   `git show <sha>^:ruta > before/ruta` y `git show <sha>:ruta > after/ruta`.
2. **Repos open source** con licencia permisiva (MIT, Apache-2.0, BSD). Registrar
   `repo`, `commit` y `license` en `source`. Buscar commits `fix:` con PR enlazado:
   la discusión del PR ayuda a etiquetar.
3. Buscar **variedad**: unos 40 % positivos (good/excellent), 30 % neutros y 30 %
   negativos, al menos 2 casos por regla y algunos ambiguos a propósito.
4. No incluir código propietario ni secretos reales. Los secretos de prueba usan
   claves de ejemplo públicas (p. ej. `AKIAIOSFODNN7EXAMPLE`).

## Guía de etiquetado

Etiqueta **cada jugada** (símbolo modificado, ver
[ADR-001](../docs/fase-0/ADR-001-modelo-de-movimiento.md)) y luego el movimiento
completo.

### Clasificación: preguntas en orden

1. ¿Introduce un riesgo crítico confirmable (secreto, pérdida de datos, agujero de
   seguridad evidente)? → `blunder`
2. ¿Introduce un bug probable o una regresión en el flujo normal? → `mistake`
3. ¿Introduce un riesgo en casos límite o una decisión discutible que merece
   revisión? → `dubious`
4. ¿Es lo que haría un revisor experto, resuelve un problema real con evidencia y
   no deja nada importante sin cubrir? → `excellent`
5. ¿Es una mejora correcta, aunque haya una alternativa algo mejor? → `good`
6. Si no hay nada notable en ningún sentido → `neutral`

Si dudas entre dos niveles, elige el más conservador y explica la duda en
`rationale`. Si el veredicto depende de información que no está en el caso, añade
esa información en `context` o marca `ambiguous: true`.

### Naturaleza

Una o más de `feature`, `corrective`, `refactoring`, `prophylactic`. La
**primera** del arreglo es la principal (es la que mide Q5).

### Mejor jugada

Describe en una o dos frases qué habría hecho un revisor experto. Si lo jugado ya
es la mejor jugada, escribe `"= jugada realizada"`.

### Reglas esperadas

- `expectedRules`: reglas que **deben** dispararse en esa jugada (miden recall).
- `forbiddenRules`: reglas que **no** deben dispararse (miden falsos positivos).
  `"*negative"` significa "ninguna regla negativa".

### Consistencia

- Re-etiqueta a ciegas el 20 % de los casos una semana después. Si coincides en
  menos del 80 %, la guía no es clara: ajústala antes de seguir.
- `reviewed: true` solo cuando una persona confirmó la etiqueta.

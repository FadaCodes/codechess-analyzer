# Candidatos para el corpus (sin etiquetar)

Casos reales extraídos automáticamente de la historia de repositorios open source
con licencia permisiva. **No entran en la evaluación** hasta que una persona los
etiqueta y los mueve a `../cases/`.

Los 35 casos actuales (C012–C046) vienen de [Hono](https://github.com/honojs/hono)
(licencia MIT, aviso en [`../licenses/hono-MIT.txt`](../licenses/hono-MIT.txt)).

## Cómo etiquetar un candidato

1. Abre `case.json` y mira el diff:

   ```bash
   git diff --no-index C012-*/before C012-*/after
   ```

2. Reemplaza cada `PENDIENTE` siguiendo la [guía de etiquetado](../README.md#guía-de-etiquetado):
   - `classification` y `natures` del movimiento y de cada jugada;
   - `bestMove` y `rationale` de cada jugada;
   - `expectedRules` / `forbiddenRules`, si corresponde;
   - `context`, si el veredicto depende de algo que no está en el diff;
   - `ambiguous: true`, si no hay forma de decidir.
3. Puedes borrar las jugadas poco interesantes (imports, constantes), pero deja al
   menos una.
4. Marca `"reviewed": true`.
5. **Recién entonces** abre `prediction.json` para ver qué opinaba CodeChess.
   Mirarlo antes sesga la etiqueta. Si no coincide, **no cambies tu etiqueta para
   que coincida**: esa diferencia es justamente lo que el corpus debe medir.
6. Mueve la carpeta a `../cases/` y comprueba que valida:

   ```bash
   node dist/cli.js eval-corpus
   ```

   Si quedó algún `PENDIENTE`, la evaluación falla e indica el caso.

## Generar más candidatos

Desde la raíz de cualquier repositorio con licencia permisiva:

```bash
node /ruta/a/codechess/dist/cli.js corpus-extract <base>..<head> \
  --repo-url https://github.com/org/repo --license MIT \
  --out /ruta/a/codechess/corpus/candidates --max 30
```

La herramienta:
- elige commits variados de hasta 6 jugadas y 4 archivos;
- prioriza los `fix:`, los que corrigen problemas y los que tienen hallazgos;
- redacta las claves privadas de prueba.

Agrega el aviso de licencia del repositorio en `../licenses/`.

**Falta variedad negativa.** En un proyecto maduro como Hono casi no hay cambios
malos que lleguen a `main`. Para tener casos de `mistake`/`blunder` reales conviene
buscar commits que luego fueron revertidos (`revert:`) o corregidos (`fix:` que
cita un commit anterior), y su commit original.

# Cómo contribuir

¡Gracias por tu interés en CodeChess! Toda ayuda suma: reportes de errores, casos
para el corpus, documentación y código.

## Antes de empezar

- **Errores e ideas:** abre un issue con la plantilla correspondiente.
- **Vulnerabilidades:** no abras un issue; sigue [SECURITY.md](SECURITY.md).
- **Cambios grandes** (una regla nueva, cambios en la evaluación o en el formato de
  salida): abre primero un issue para acordar el enfoque. Las decisiones de diseño
  están en [`docs/fase-0/`](docs/fase-0/README.md) y [`docs/decisiones/`](docs/decisiones/).

## Entorno

Requisitos: Node ≥ 22.18 (para compilar) y git. Los detalles están en
[docs/DESARROLLO.md](docs/DESARROLLO.md).

```bash
npm install
npm run build        # compila a dist/ y genera schema/*.json
npm run typecheck
npm run lint
npm test             # tests unitarios
npm run test:e2e     # pruebas del binario compilado (requiere build)
npm run eval -- --strict   # evaluación contra el corpus
```

Todo eso debe pasar antes de abrir un PR; CI ejecuta lo mismo en Node 22 y 24.

## Convenciones

- Código, mensajes de la CLI y documentación en **español**.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/)
  (`feat:`, `fix:`, `docs:`, `chore:`…), en español.
- Los mensajes para el usuario sugieren comandos como `npx @fadacode/codechess-analyzer …`, nunca
  comandos de desarrollo (hay un test que lo comprueba).
- Una regla nueva necesita tests y, al menos, dos casos en el corpus que la
  ejerciten: uno donde debe dispararse y otro donde no.
- Si cambias el formato de `--format json` o de la configuración, regenera los
  schemas con `npm run build` y anótalo en el [CHANGELOG](CHANGELOG.md).

## Licencia

Al contribuir aceptas que tu aporte se publique bajo la licencia
[Apache-2.0](LICENSE) del proyecto.

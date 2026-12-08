# Seguridad

CodeChess lee el código de tu repositorio, ejecuta git y el ESLint de tu proyecto y,
si lo pides, envía fragmentos a un modelo de IA. Tomamos en serio cualquier problema
que pueda exponer código o credenciales.

## Versiones con soporte

Mientras CodeChess esté en `0.x`, solo la última versión publicada recibe arreglos de
seguridad.

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa el reporte privado de GitHub:
[Security → Report a vulnerability](https://github.com/FadaCodes/codechess-analyzer/security/advisories/new).

Incluye, si puedes:
- versión de CodeChess (`npx @fadacode/codechess-analyzer --version`), Node y sistema operativo;
- pasos para reproducirlo (idealmente, un repositorio mínimo);
- qué impacto tiene (por ejemplo: un secreto que se envía a la IA sin redactar, o
  una escritura fuera del repositorio).

Respondemos en un plazo de 7 días y te mantenemos al tanto hasta publicar el arreglo.
Si quieres, te damos crédito en el aviso.

## Qué está dentro del alcance

- Secretos que llegan a la IA, a los reportes o a la terminal sin redactar.
- Ejecución de comandos o escritura de archivos fuera de lo documentado.
- Un repositorio malicioso (su contenido, su `codechess.config.json` o sus mensajes
  de commit) que logre que CodeChess o el agente que usa la skill hagan algo que el
  usuario no pidió.
- Inyección de HTML o scripts en el reporte HTML.

## Qué hace CodeChess por diseño

- Ejecuta el ESLint del proyecto con su configuración, igual que `npm run lint`. En
  un repositorio en el que no confías, usa `--no-eslint`.
- No envía nada a una IA salvo que quien lo ejecuta lo pida (`--ai`, la skill o
  `CODECHESS_AI=1`). La configuración del repositorio no puede activarlo ni elegir
  un servidor remoto.
- La redacción de secretos es una defensa adicional, no una garantía: no subas
  credenciales al repositorio.

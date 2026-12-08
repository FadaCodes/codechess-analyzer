# Cómo publicar CodeChess

Pasos para publicar una versión de `codechess` en npm. Ninguno se ejecuta solo: cada
uno es una decisión de quien mantiene el proyecto.

## Configuración, una sola vez

### Repositorio en GitHub

- [ ] Settings → General: descripción, sitio (`https://www.npmjs.com/package/codechess`)
  y topics (`code-review`, `git`, `typescript`, `static-analysis`, `cli`, `chess`).
- [ ] Issues → Labels: existen `error` y `propuesta` (las usan las plantillas de
  `.github/ISSUE_TEMPLATE/`).
- [ ] Settings → Code security: activa **Private vulnerability reporting** (lo usa
  [SECURITY.md](SECURITY.md)), **Dependabot alerts** y **Secret scanning**.
- [ ] Settings → Branches: protege `main` (PR obligatorio y la CI en verde).
- [ ] Settings → Environments: crea `npm-release` con **Required reviewers**.

### Primera versión en npm (manual)

Trusted publishing solo se configura en un paquete que ya existe, así que la primera
versión se publica a mano:

```bash
npm ci
npm publish --dry-run     # revisa la lista: dist/, schema/, skills/, LICENSE, README.md
npm login                 # con 2FA activado
npm view codechess        # debe dar 404 si el nombre sigue libre
npm publish               # prepublishOnly corre todas las verificaciones antes
```

Luego crea el tag y el release en GitHub (ver «Versiones siguientes», pasos 3 y 6).
El workflow de release ve que la versión ya está publicada y no hace nada.

### Trusted publishing

En npmjs.com → `codechess` → Settings → **Trusted publishing** → GitHub Actions:
- organización: `FadaCodes`;
- repositorio: `codechess-analyzer`;
- workflow: `release.yml`;
- entorno: `npm-release`.

Después, en **Publishing access**, elige *Require two-factor authentication and
disallow tokens*. Así solo la CI (con aprobación) o quien mantiene, con 2FA, pueden
publicar.

## Versiones siguientes

1. Actualiza `version` en `package.json` y agrega la sección en `CHANGELOG.md`, con
   la fecha.
2. Commit, PR y merge con la CI en verde.
3. Desde `main` actualizado:
   `git tag -a vX.Y.Z -m "CodeChess X.Y.Z" && git push origin vX.Y.Z`.
   El workflow rechaza un tag cuyo commit no esté en `main`.
4. Aprueba el despliegue en GitHub → Actions → Release (entorno `npm-release`).
5. Las versiones `X.Y.Z-beta.N` se publican con el tag `next`; las estables, con
   `latest`.
6. Crea el release en GitHub con la sección del CHANGELOG.

## Comprobar

```bash
cd "$(mktemp -d)" && git init -q
npx codechess@latest --version
```

- [ ] La página de npm muestra el README y sus links funcionan.
- [ ] `https://unpkg.com/codechess@X.Y.Z/schema/config.json` responde.
- [ ] `npx codechess skill install` instala una skill con `npx codechess@X.Y.Z`.

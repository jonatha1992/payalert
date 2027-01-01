# PayAlert

Gestión de flujo de caja para negocios: cobros de Mercado Pago y Ualá, sucursales, empleados, gastos y reportes. Web (Next.js, instalable como PWA) y app Android (Expo).

## Stack

- Next.js 16, React 19, TypeScript y Tailwind CSS 4 (`frontend/`).
- PostgreSQL 17 propio con Drizzle (`frontend/db/schema.ts`, migraciones en `frontend/db/migrations`).
- Ingreso único con el SSO de Control Apps: cookie en la web y token Bearer en la app móvil.
- Docker Compose en servidor propio (`deploy/`).

PayAlert no tiene registro, contraseñas ni recuperación propios: las cuentas se administran en Control Apps y cada una se vincula a un usuario de PayAlert en `web_sso_identities`.

## Roles

- `admin`: administración de negocios, usuarios, apps vinculadas y cobros.
- `owner`: su negocio (sucursales, empleados, integraciones, reportes).
- `employee`: movimientos y cobros de su sucursal.

El servidor valida sesión, rol y negocio en cada ruta.

## Estructura

```
frontend/   Aplicación web y API (app/, lib/, db/, tests/)
mobile/     App Android (Expo)
deploy/     Compose de producción, preview local y cron
scripts/    Tareas de mantenimiento
docs/       Documentación
```

## Probar en local

Preview completo con PostgreSQL temporal, datos de prueba y SSO simulado:

```bash
docker compose -p payalert-test -f deploy/docker-compose.test.yml up -d --build
# http://127.0.0.1:13935
docker compose -p payalert-test -f deploy/docker-compose.test.yml down -v
```

## Comandos

```bash
cd frontend
npm install
npm run dev          # desarrollo
npm run db:migrate   # aplica migraciones (requiere DATABASE_URL)
npm run verify       # lint, typecheck, código sin uso (Knip) y tests
npm run build
```

Las variables están en [.env.example](.env.example).

## Documentación

- [Estado del proyecto](BLUEPRINT.md)
- [Arquitectura](docs/Arquitectura.md)
- [Guía de desarrollo](docs/Guia_de_Desarrollo.md)
- [Guía de despliegue](docs/Guia_de_Despliegue.md)
- [Manual de usuario](docs/Manual_de_Usuario.md)
- [Hub API](docs/HUB_API.md)

## Licencia

MIT. Ver [LICENSE](LICENSE).

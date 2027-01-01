# Guía de desarrollo

## Requisitos

- Node.js 22.
- Docker (PostgreSQL y preview).

## Preview completo

Es la forma más corta de probar con sesión iniciada: PostgreSQL 17 temporal con `deploy/preview/seed.sql` y un SSO simulado. Las credenciales de prueba están en `deploy/preview/fixtures.mjs`.

```bash
docker compose -p payalert-test -f deploy/docker-compose.test.yml up -d --build
# http://127.0.0.1:13935
node --test deploy/preview/gateway.test.mjs
docker compose -p payalert-test -f deploy/docker-compose.test.yml down -v
```

El preview no simula Mercado Pago, webhooks, correo ni operaciones de cobro.

## Desarrollo con recarga

1. Levantar un PostgreSQL 17 local y vacío.
2. Crear `frontend/.env.local` a partir de [.env.example](../.env.example), con `DATABASE_URL` apuntando a esa base.
3. Migrar e iniciar:

```bash
cd frontend
npm install
node --env-file=.env.local db/migrate.mjs
npm run dev
```

Para iniciar sesión se necesitan las variables `PAYALERT_WEB_SSO_*` de un cliente registrado en Control Apps y un usuario vinculado (ver [alta de accesos](Manual_de_Instalacion_Backend.md#3-alta-de-accesos)).

## Cambios de esquema

1. Editar `frontend/db/schema.ts`.
2. Agregar la migración en `frontend/db/migrations` y su entrada en `meta/_journal.json`. No modificar migraciones ya aplicadas.
3. Agregar el archivo nuevo a los volúmenes de `deploy/docker-compose.test.yml`.

Las funciones SQL y los triggers viven solo en las migraciones, no en `schema.ts`.

## Validación

```bash
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
```

## Git

Ramas `dev`, `test` y `main`, con commits convencionales.

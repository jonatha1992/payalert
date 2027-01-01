# Arquitectura de PayAlert

## Componentes

```
Navegador / PWA ──cookie──┐
App Android ──Bearer──────┤
                          ▼
              Next.js (páginas y API) ──► PostgreSQL 17
                │            ▲
                │            ├── Webhooks: Mercado Pago, Ualá
                │            ├── Cron: worker de webhooks
                │            └── Apps cliente: Hub API
                ▼
   Control Apps (SSO), Mercado Pago, Ualá, Web Push, Expo Push, correo-central
```

- **Web y API** (`frontend/`): Next.js 16 App Router. El navegador nunca accede a la base.
- **Datos**: PostgreSQL 17 propio, Drizzle (`frontend/db/schema.ts`), migraciones versionadas en `frontend/db/migrations`.
- **Móvil** (`mobile/`): app Expo para Android que consume la API.
- **Despliegue**: Docker Compose; ver [Guía de despliegue](Guia_de_Despliegue.md).

## Autenticación

El único ingreso es el SSO de Control Apps.

- Web: sesión en cookie `HttpOnly`, `SameSite=Lax`, de hasta 8 horas.
- Móvil: `POST /api/mobile/session` entrega un token propio que viaja como `Authorization: Bearer`; `DELETE` lo revoca. Solo se acepta en las rutas listadas en `frontend/lib/server/session.ts`.
- La base guarda el hash del token. La sesión remota se revalida con Control Apps en cada acceso.
- Una cuenta de Control Apps entra solo si está vinculada en `web_sso_identities`. El vínculo es por ID, nunca por correo.

## Autorización y multi-negocio

La aislación entre negocios la aplica el servidor: `requireRole` y `resolveScope` (`lib/server/scope.ts`) y `requirePermission` (`lib/server/rbac.ts`). El empleado queda limitado a su sucursal asignada.

## Pagos

1. `/api/webhooks/{mercadopago,uala}` verifica el evento, lo encola en `webhook_events` y responde.
2. El procesamiento se agenda en segundo plano; el cron reintenta lo pendiente cada minuto.
3. Se normaliza el movimiento, se concilia con cobros esperados y se envían avisos.

Ver [cola de webhooks](WEBHOOKS_QUEUE.md), [Hub API](HUB_API.md), [Mercado Pago](providers/mercadopago.md) y [Ualá](providers/uala.md).

La web actualiza los datos por consulta periódica a la API; no hay canal en tiempo real.

## Seguridad

- Credenciales de proveedores cifradas con AES-256-GCM (`PAYMENTS_ENCRYPTION_KEY`).
- Rate limit en PostgreSQL con respaldo en memoria.
- Cabeceras de seguridad en `frontend/lib/securityHeaders.ts`.
- El service worker no guarda en caché login, paneles ni API.

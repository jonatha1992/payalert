# PayAlert - Instrucciones para Copilot

## Arquitectura

SaaS multi-negocio de flujo de caja con cobros de Mercado Pago y Ualá.

- `frontend/`: Next.js 16 (App Router), panel web y rutas API.
- `mobile/`: app Android con Expo.
- PostgreSQL 17 propio con Drizzle: esquema en `frontend/db/schema.ts`, migraciones en `frontend/db/migrations`.
- Ingreso único por SSO de Control Apps: cookie en la web; en el móvil, `POST|DELETE /api/mobile/session` y token Bearer. No hay registro ni contraseñas propias.
- Despliegue con Docker Compose (`deploy/`).

## Comandos

```bash
cd frontend
npm run dev
npm run db:migrate   # requiere DATABASE_URL
npm run lint
npm run typecheck
npm test
npm run build
```

## Patrones

- El navegador no accede a la base: las páginas consultan las rutas API.
- En el servidor usar `getSessionProfile` (`lib/server/session.ts`), `requireRole` y `resolveScope` (`lib/server/scope.ts`) y `requirePermission` (`lib/server/rbac.ts`).
- Acceso a datos con `getServiceClient()` (`lib/server/db.ts`). Toda consulta se limita al negocio de la sesión.
- El negocio y la sucursal salen del perfil del servidor, nunca del cuerpo de la solicitud.
- `frontend/proxy.ts` protege `/dashboard` y `/admin`.
- Los cambios de esquema van en una migración nueva.

## Interfaz

- Textos visibles en español.
- Tailwind CSS 4 con modo oscuro; iconos de `lucide-react`; avisos con Sonner.

## Roles

`admin`, `owner` y `employee` (solo su sucursal asignada).

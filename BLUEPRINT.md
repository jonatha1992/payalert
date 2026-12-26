# BLUEPRINT: PayAlert

## Estado actual
- Next.js 16 (`frontend/`). Hosting migrado de Vercel al server casero (Docker Desktop + Traefik `edge`), dominio `payalert.tecnofusion.dev` (DNS/Cloudflare aparte).
- Despliegue: el deployer de home-server (`deployer/apps.json`, app `payalert`) detecta commits nuevos en `main` -> `docker compose -p payalert --env-file deploy/.env.prod -f deploy/docker-compose.yml up -d --build` en `D:/Repositorio/payalert-deploy` -> health `http://127.0.0.1:3935/` -> rollback si falla.
- Contenedores: `payalert-app` (Traefik router `payalert`, Host `payalert.tecnofusion.dev`, puerto 3000, loopback 127.0.0.1:3935) y `payalert-cron` (alpine, cada minuto `* * * * *` llama `/api/internal/webhook-worker` con `CRON_SECRET` como respaldo de reintentos; reemplaza el cron de `vercel.json`).
- Webhooks fast-ACK + drenaje inmediato: `handleProviderWebhook` encola en `WebhookQueue` y responde 200 sin bloquear; cuando `enqueue` devuelve `'enqueued'`, agenda `processBatch(..., 5)` en segundo plano con `after` (`next/server`) para procesar pagos al instante.
- Env de prod: `D:/Repositorio/home-server/deployer/envs/.env.payalert` en el server (gitignored; el deployer lo copia a `deploy/.env.prod`). No versionar.
- `NEXT_PUBLIC_*` entran como build args; `output: standalone` solo con `DOCKER_BUILD=1` (Dockerfile) para no afectar Vercel.
- Correos transaccionales: cliente `frontend/lib/server/correoCentral.ts` contra `correo-central` (`CORREO_CENTRAL_URL`, `CORREO_CENTRAL_KEY`), cableado en `processWebhook` (`emailNotifications.ts`) para usuarios con `email_enabled=true` sin bloquear el ACK de webhooks.
- Aviso de versión nueva (Control Apps #40407): `frontend/app/version.json/route.ts` (`force-dynamic`, `Cache-Control: no-store`) devuelve `{version, sha, buildTime}` del build; `AppVersion` muestra `vX · sha` (semver de `package.json` + sha), consulta `/version.json` al montar y en focus/visibilitychange con throttle de 60 s (sin polling), y ofrece "Hay una versión nueva · Actualizar" (`location.reload()`) si cambia el sha. `/version.json` queda público en `proxy.ts` y `NetworkOnly` en el service worker (`next.config.ts`).

- `POST /api/v1/charges` acepta `maxInstallments` opcional (1..24) -> `payment_methods.installments` en la preferencia MP; sin el campo el payload no cambia.
- Por cobro admite `title` (trim, 1..120, sin controles Unicode), `description` (string hasta 255, sin modificar) y `excludeCash` booleano. El título prevalece sobre `app.item_title`/`Seña`; `excludeCash: true` excluye `ticket` y `atm`, combinado con cuotas. Devuelve errores 400 específicos antes de efectos externos. Omitir campos mantiene Huellitas sin cambios; no requiere migraciones ni cambios de datos. Reutilizar booking/importe conserva la preferencia existente, incluidas sus opciones.
- Control Apps verificado: `payalert` tiene `test.deploy=false`, sin configuración de preview; `main.deploy=true`. Promover a `test` no publica una vista previa con la configuración actual. Producción queda pendiente de aprobación explícita y promoción `test -> main`.

- Las páginas consultan datos por API de sesión. Sucursales, empleados, gastos y configuración usan el negocio del perfil servidor; el empleado solo puede consultar el nombre de su sucursal asignada. La administración de negocios y usuarios sigue siendo global para `admin`; los cobros se limitan al negocio del `owner` vía `client_apps`.
- Los listados admin de usuarios y cobros devuelven total exacto y páginas de 50 por defecto (máximo 100), con orden secundario por ID. Los filtros de usuarios se aplican en el servidor antes de contar y paginar.
- Reportes financieros (Control Apps #39891): agregan todo el intervalo por lotes, listan 50 transacciones por página (máximo 100) con total exacto y transmiten el CSV completo del intervalo; se conserva el ámbito del negocio de la sesión.
- Estadísticas del dashboard (Control Apps #39892): agregan ambos períodos en lotes y consultan las últimas 10 aparte; se limitan al negocio de la sesión owner.
- Reintentos en checkout MP: `rejected` dejó de ser terminal (`rejected -> approved | needs_refund`), `applyHubPayment` relee hasta 3 veces ante carrera CAS y el chequeo activo cubre `rejected`.
- El Hub notifica aprobaciones y reembolsos de suscripciones (`sub:`) a Control Apps (`POST /api/billing/webhooks/payalert`), con HMAC-SHA256 y sin revertir el cobro ante errores de entrega; usa `CONTROL_APPS_BILLING_WEBHOOK_URL` y `CONTROL_APPS_WEBHOOK_SECRET`. `app_slug` se limita al slug del cliente del Hub: si el `booking_id` incluye uno explícito, debe coincidir.
- Matching de cobros (Control Apps #39893): recorre `WAITING` por ID sin excluir vencidos y persiste la revisión con evidencia por cobro en un lote CAS; requiere `supabase/migrations/202612210001_matching_batch.sql` antes de publicar el código.
- Caducidad del Hub (Control Apps #39894): selecciona hasta 100 IDs vencidos por lote y los vence con un único UPDATE condicional a `pending` y al mismo corte. Cuenta solo los IDs actualizados; la reconciliación de reembolsos no cambia.
- /api/admin/apps: admin ve todas; owner solo las apps de su negocio (client_apps.business_id).
- Integraciones (Control Apps #38766, CU-01): el diálogo compartido confirma la desconexión y Sonner informa el resultado. El pie global carga el SVG local de TecnoFusion de forma diferida, sin llamadas nuevas a la API.

- SEO: `/robots.txt` y `/sitemap.xml` se sirven como metadata estática sin sesión. El sitemap incluye inicio, login y las páginas legales; usa `NEXT_PUBLIC_APP_URL` o el dominio canónico por defecto.

- Dependencias (Control Apps #41892): Next 16.5.3 fijo y Vitest 5 (los mocks usados con `new` van con `function`, no con flecha). `overrides` en `frontend` (`serialize-javascript`) y `mobile` (`plist`, `react-dom` igual a `react`; subirlo junto con React). Queda la alerta alta de `xlsx`, sin arreglo en npm: solo se usa para escribir el Excel de movimientos.

## Pendientes
- `MP_OAUTH_REDIRECT_URI` sigue apuntando a `payalert-kappa.vercel.app`; migrar la URL registrada en Mercado Pago y el webhook antes de apagar Vercel.
- Apagar Vercel (el cron de `vercel.json` duplica al de `payalert-cron`).
- Dev tenia commits propios no portados a test (`ed9de14` version.json endpoint, `ecdfc89` footer, `de802af` backup del server: docs/diagrams, investigacion). Siguen en `origin/dev-server-backup`/historia previa.

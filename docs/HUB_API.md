# PayAlert Hub API (v1)

Hub de cobros genérico para apps cliente, con o sin Firebase. PayAlert no almacena ni utiliza credenciales externas de Firebase: el estado del cobro vive en Supabase (`hub_charges`). Cada app cliente se identifica con su propia API key y solo puede consultar/modificar cobros vinculados a esa app.

> Antes de publicar este código, aplicar `docs/migrations/021_client_apps_item_title.sql`: la autenticación consulta `client_apps` mediante `select('*')` y requiere la columna `item_title`.

Todas las rutas requieren HTTP Bearer autenticando con la API key propia de la app. El Origin debe estar incluido exactamente en `client_apps.allowed_origins`. La comparación de la clave se realiza con SHA-256 y comparación en tiempo constante. Las operaciones sobre cobros deben aislar por `client_app_id`; las operaciones que consulten conexiones de pago también deben comprobar conjuntamente `connection_id` y `business_id`.

## Administración de apps vinculadas

Las rutas `/api/admin/client-apps` y `/api/admin/client-apps/{id}` están reservadas al administrador del sistema (401 sin sesión y 403 para cualquier rol distinto de `admin`). Los orígenes permitidos, importe predeterminado y título se pueden ajustar desde «Editar» después del alta. El alta solo requiere el nombre: se normaliza a un slug de minúsculas, sin tildes y con espacios convertidos en guiones; el slug debe cumplir `^[a-z0-9]+(-[a-z0-9]+)*$`. El servidor crea o reutiliza el negocio técnico `app:<slug>` y deja `allowed_origins` vacío. El slug debe ser único; si ya existe se responde con error y el administrador debe usar otro nombre distintivo. La API key se muestra una sola vez y el administrador genera el enlace de invitación desde la tarjeta de la app. Los campos `connection_id`, `allowed_origins`, `deposit_default` y `item_title` son opcionales al crear apps. Si se envía `connection_id`, se valida que sea una conexión del negocio técnico asignado. El título por defecto es `Seña`; el importe predeterminado sirve de compatibilidad cuando una app no envía `amount`. Auditoría registra acciones sin incluir claves ni hashes.

GET agrega métricas desde `hub_charges` y devuelve proveedor/estado de conexión sin seleccionar ni devolver credenciales. El elemento «Apps vinculadas» aparece en la navegación de administrador.

## Comisión de PayAlert

Cada app puede configurar `marketplace_fee` como una comisión fija (`fee_type=fixed`, importe en ARS) o porcentual (`fee_type=percent`, hasta 50%). Mercado Pago descuenta primero su propia comisión y luego la comisión de PayAlert del lado del vendedor. Solo aplica a pagos por Mercado Pago, no a transferencias. Los reembolsos reintegran la comisión de forma proporcional. Si la comisión es mayor o igual al monto del cobro, la creación responde `422`.

## Autenticación desde navegador (Firebase)

Huellitas puede invocar las rutas `/api/v1/browser/connect-link` y `/api/v1/browser/status?app=<slug>` desde un navegador sin almacenar una API key. Configurar `client_apps.firebase_project_id`, `client_apps.owner_emails` (hasta 5 correos) y `allowed_origins` desde Administración. El dueño debe iniciar sesión en Firebase; `connect-link` acepta `{ "app": "<slug>" }` más `Authorization: Bearer <Firebase ID token>` y `Origin` permitido. PayAlert verifica firma vía JWKS de Firebase, issuer, audience, expiración y `email_verified`, y solo habilita la cuenta si el email normalizado figura en `owner_emails`. Devuelve `{ "url", "expires_at" }`, o `{ "connected": true }` si ya existe conexión. Token ausente/inválido responde 401; email de otra persona u Origin no permitido responde 403. `status` no requiere token y devuelve `{ "connected": boolean }`; protege su lectura con el Origin permitido. Ambos endpoints implementan preflight OPTIONS. Aplicar manualmente `docs/migrations/024_client_apps_browser_auth.sql` antes de usar estas rutas; el SQL no es ejecutado por la aplicación.

## Cobros desde navegador (Firebase)\n\n`GET /api/v1/browser/config?app=<slug>` devuelve `{ "deposit": 5000, "connected": true }`. `POST /api/v1/browser/charges` recibe `{ "app": "<slug>", "bookingId": "...", "payerName": "..." }`, exige Origin allowlisted y `Authorization: Bearer <Firebase ID token>` con email verificado para el proyecto configurado. El bookingId cumple `^[A-Za-z0-9_-]{4,64}$`. El importe siempre es `client_apps.deposit_default`; cualquier `amount` enviado por el navegador se ignora. Devuelve `{ "init_point": "...", "status": "pending" }`; repite URL para cobros pendientes, `409 already_paid` para reservas aprobadas y `409 not_connected` si falta conexión MP. `GET /api/v1/browser/charges/{bookingId}?app=<slug>` devuelve solo `{ "status": "none|pending|approved|rejected|..." }`, sin importe. Los tres endpoints soportan CORS preflight y validan Origin contra apps activas. Las solicitudes de cobro generan acción de auditoría `browser_charge`.\n\n## Crear cobro\n

`POST /api/v1/charges` acepta JSON `{ "bookingId": "...", "payerRef": "user-opaque-id", "amount": 1000, "payerEmail": "person@example.test", "returnUrl": "https://shop.example.test/booking/123" }` y requiere autenticación API key y `Origin` permitido. `bookingId` y `payerRef` identifican la reserva/usuario en el sistema de la app cliente; PayAlert no consulta la reserva ni Firestore. `payerEmail` es opcional. `amount` es el importe a cobrar, en pesos enteros ARS de 1 a 1.000.000; se rechazan con 400 valores fraccionarios, no numéricos, menores a 1 o mayores al tope. Si se omite, `client_apps.deposit_default` se usa como valor de compatibilidad y debe ser válido. `maxInstallments` es opcional (entero 1 a 24) y limita la cantidad máxima de cuotas en el checkout (`payment_methods.installments` de la preferencia); si es inválido responde `400 { "error": "invalid_max_installments" }` y si se omite no cambia nada. `returnUrl` es obligatorio y debe comenzar con un valor de `allowed_origins`. Si `bookingId` ya tiene un cobro pendiente vigente para esa app, la API devuelve el mismo `checkoutUrl` cuando el importe coincide; si se reutiliza el mismo `bookingId` con otro importe, responde `409 { "error": "booking_amount_conflict" }`. La preferencia usa la conexión Mercado Pago de esa app, vence en 15 minutos y lleva `X-Idempotency-Key`. Responde `{ "chargeId": "...", "checkoutUrl": "...", "expiresAt": "...", "status": "pending" }`; si `client_apps.connection_id` es `null` o la conexión está ausente/inactiva produce `409 { "error": "connection_unavailable" }` con las cabeceras CORS del Origin autorizado; no se crea un claim ni se llama a Mercado Pago. Las apps nuevas pueden registrar cobros solo después de que la dueña complete la autorización por invitación.

Los campos opcionales de la preferencia se configuran por cobro:

| Campo | Validación | Efecto en Mercado Pago |
| --- | --- | --- |
| `title` | String, 1..120 caracteres después de trim, sin caracteres de control Unicode (tampoco en los extremos). | `items[0].title`; tiene prioridad sobre `client_apps.item_title` y luego `Seña`. Inválido: `400 invalid_title`. |
| `description` | String de hasta 255 caracteres; admite vacío, se envía sin modificar. | `items[0].description` solo si se envía. Inválido: `400 invalid_description`. |
| `excludeCash` | Booleano estricto. | Si es `true`, agrega `payment_methods.excluded_payment_types: [{"id":"ticket"},{"id":"atm"}]` (excluye Pago Fácil, Rapipago y cajeros), conservando `installments` si también se envía `maxInstallments`. Inválido: `400 invalid_exclude_cash`. |

Omitir estos campos conserva exactamente el payload anterior y el comportamiento de Huellitas. `excludeCash: false` no agrega exclusiones. `null` no equivale a omitir un campo y se rechaza. Los errores se devuelven como `{ "error": "<código>" }`, con las cabeceras CORS del origen autorizado y antes de crear cobros o llamar a Mercado Pago.

Ejemplo para Showroom Isabella (desde su servidor, con la API key fuera del navegador):

```json
{
  "bookingId": "pedido-123",
  "payerRef": "cliente-456",
  "amount": 25000,
  "returnUrl": "https://shop.example.test/pedidos/123",
  "title": "Vestido Isabella",
  "description": "Pedido 123 - talle M",
  "excludeCash": true,
  "maxInstallments": 3
}
```

El cobro es idempotente por app+booking. Reintentar con el mismo `bookingId` e importe reutiliza el checkout existente: cambiar título, descripción, cuotas o exclusiones no modifica una preferencia ya creada; se requiere un nuevo pedido/cobro para aplicar opciones nuevas. El navegador debe invocar esta ruta con `Origin` autorizado; `OPTIONS` debe permitir CORS solo para origins autorizados.

## Consultar estado

`GET /api/v1/charges/{bookingId}` usa la misma API key y validación de `Origin`. El segmento `{bookingId}` identifica el booking dentro de la app autenticada. Responde `{ "status": "...", "amount": 5000, "expiresAt": "...", "paymentId": "..." }`; `paymentId` solo se incluye cuando hay uno registrado. Si el booking no tiene cobro para la app autenticada, devuelve `404` sin revelar si existe para otra app.

## Solicitar enlace de conexión

POST /api/v1/connect-link requiere la API key Bearer de la app. Acepta un body JSON opcional con return_url HTTPS; por ahora se ignora, ya que el callback usa client_apps.connect_return_url configurado para esa app. Responde url y expires_at con un enlace de un solo uso válido 24 horas. Si ya hay conexión devuelve 409 con el error Ya hay una cuenta de Mercado Pago conectada. Valida Origin si está presente y permite llamadas servidor-a-servidor sin Origin.

## Estado de conexión

`GET /api/v1/status` usa la misma API key y validación de `Origin`. Responde `{ "connected": true, "deposit_default": 5000 }` solo cuando la app tiene `connection_id` y la conexión asociada a su `business_id` tiene estado `CONNECTED`; en los demás casos `connected` es `false`. No expone identificadores de conexión, cuenta ni credenciales. `OPTIONS` implementa el preflight CORS con el mismo mecanismo de autenticación y allowlist.


`POST /api/v1/charges/{bookingId}/refund` usa la misma API key y validación de `Origin`. El booking debe corresponder a un cobro aprobado de la app autenticada. La app puede enviar `{ "eventStartsAt": "2030-01-02T15:00:00.000Z" }`; si se incluye, PayAlert devuelve `409 refund_window_closed` cuando faltan menos de 24 horas. PayAlert no consulta Firestore ni aplica políticas de agenda propias. El reembolso usa CAS `approved -> refunding -> refunded`; el resultado ambiguo permanece `refunding` para conciliación y un rechazo definitivo del proveedor vuelve a `approved`. Responde `{ "status": "refunded" }` o `{ "status": "refunding" }`.

## Aislamiento y validaciones

Cada operación valida la API key activa y el Origin permitido, y limita el cobro por `client_app_id` de la app autenticada. Al acceder a la conexión de pago, se filtra por `connection_id` y `business_id` de esa misma app. Las respuestas de autenticación inválida/inactiva y Origin no permitido son genéricas y no revelan cuál de esas validaciones falló. PayAlert confía en la app cliente para autorizar usuarios y decidir quién puede pagar o reembolsar; no lee ni escribe Firebase/Firestore. `returnUrl` debe comenzar con una URL autorizada.

## Estado del cobro

Los registros y el estado del cobro se mantienen en Supabase (`hub_charges`). El webhook de Mercado Pago valida importe y moneda contra el registro autoritativo y actualiza el estado; `payment_id` se devuelve en el endpoint de consulta una vez disponible. Los estados posibles incluyen `creating`, `pending`, `approved`, `rejected`, `expired`, `refunding`, `refunded` y `needs_refund`. El estado `rejected` no es definitivo: si el usuario reintenta en el mismo checkout de Mercado Pago y se aprueba, puede pasar a `approved` (o `needs_refund` si ya venció). Los clientes deben seguir consultando cobros rechazados dentro de su ventana de reconciliación.

## Alta de la app del gimnasio

1. Aplicar `docs/migrations/021_client_apps_item_title.sql` antes de publicar este código.
2. Registrar la app con `deposit_default=1000` e `item_title='Cuota mensual'`.
3. Completar `allowed_origins` con los origins exactos del gimnasio.
4. Generar una API key aparte y guardarla como secreto en las Cloud Functions del gimnasio; almacenar solo su SHA-256 en `client_apps.api_key_hash`. No incluir valores reales ni claves en código o documentación.

1. Aplicar manualmente las migraciones Hub requeridas, incluida `022_client_apps_connection_nullable.sql`, con credenciales administrativas. Esta documentación no aplica migraciones automáticamente.
2. Registrar primero la app con `node scripts/register-client-app.js <config.json>`. El JSON admite `{ "slug": "huellitas", "allowed_origins": ["https://huellitas.example.test"], "deposit_default": 5000, "connect_return_url": "https://huellitas.example.test/connect/return", "business_id": "...", "connection_id": "..." }`; `business_id` y `connection_id` son opcionales. Sin `business_id` se crea/reutiliza un negocio oculto `app:<slug>`; sin `connection_id`, se almacena `null`. `connect_return_url` debe ser HTTPS y su origen estar incluido exactamente en `allowed_origins`.
3. El comando muestra la API key una sola vez; guardarla como secreto y no incluirla en código versionado. Cuando la app se registra sin conexión, también muestra el enlace de invitación.
4. Compartir ese enlace con la dueña: ella autoriza Mercado Pago desde su propia cuenta y la conexión se asocia a la app. Recién entonces el endpoint de creación de cobro funciona; antes responde `409 { "error": "connection_unavailable" }`.

En modo genérico, `client_apps.firebase_project_id` y `client_apps.firebase_sa_encrypted` son nullable y PayAlert no requiere ni usa credenciales Firebase de la app cliente.

## Conexión por invitación

La dueña puede delegar la autorización de Mercado Pago sin compartir su sesión de PayAlert. El orden es alta de app con `allowed_origins` y `connect_return_url` configurados → generar enlace de invitación → la dueña autoriza Mercado Pago → creación de cobros habilitada. Si el alta administrativa deja los orígenes vacíos, primero editar la app con la allowlist requerida; `connect_return_url` is managed through the app registration CLI or a direct database update and must be configured to an HTTPS URL whose origin appears in `allowed_origins`. The invite callback atomically associates the new connection only if `client_apps.connection_id` remains `null`. Para regenerar un enlace para una app activa, usar:

```bash
node scripts/register-client-app.js invite --slug <slug> [--hours 24]
```

El comando muestra un enlace aleatorio una sola vez y guarda solo el hash del token. El enlace vence según `--hours` (por defecto 24 h), es de un solo uso y solo funciona mientras la app esté activa. Quien lo abra autoriza la cuenta en Mercado Pago; el callback guarda la conexión y la vincula exclusivamente a esa app. Si falla el intercambio con Mercado Pago, la invitación sigue vigente y se puede reabrir para iniciar una autorización nueva.

Configurar `client_apps.connect_return_url` con una URL absoluta HTTPS de la app cliente. Su origen debe coincidir exactamente con una entrada de `client_apps.allowed_origins` (por ejemplo, `https://huellitas.example.test/connect/return`). Tras el callback, la app se vincula a la conexión solo si todavía no tenía una (`connection_id = null`), y PayAlert agrega `mp=connected` o `mp=failed` a esa URL. Si la URL no está permitida, el callback vuelve al dashboard de PayAlert. El enlace se debe tratar como un secreto: compartirlo solo con la persona encargada y no registrarlo en logs.

El flujo completo está en [docs/connect-invite-flow.md](connect-invite-flow.md).

- OAuth MP requiere MP_OAUTH_ENABLED, MP_CLIENT_ID, MP_CLIENT_SECRET, MP_OAUTH_REDIRECT_URI y MP_OAUTH_STATE_SECRET (mínimo 32 caracteres).
## Variables

- `MP_OAUTH_SCOPES`: default `offline_access read write`; permite los scopes requeridos por preferencias y reembolsos.
- `NEXT_PUBLIC_APP_URL`: URL base pública de PayAlert para la notificación Mercado Pago.
- `HUB_CRON_SECRET`: secreto para el endpoint tick.
- GitHub Actions secrets `PAYALERT_URL`, `HUB_CRON_SECRET`.
- Supabase service role ya requerido por backend.

## Tick

`POST /api/internal/hub-tick`, header `x-hub-cron-secret`. Workflow `hub-tick.yml` lo llama cada cinco minutos: solo vence cobros `pending` al superar sus 15 minutos de expiración, elimina claims `creating` antiguos y reconcilia reembolsos `refunding`. No sincroniza ni consulta Firestore.

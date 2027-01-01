# Runbook de la cola de webhooks

## Flujo y componentes

Los endpoints de entrada `frontend/app/api/webhooks/mercadopago/route.ts` y `frontend/app/api/webhooks/uala/route.ts` validan el evento y lo encolan; responden rápido sin ejecutar procesamiento de pagos en línea. `frontend/lib/server/webhookQueue.ts` encapsula la persistencia, el claim, los reintentos y las métricas. El cron llama a `frontend/app/api/internal/webhook-worker/route.ts`, que autoriza `CRON_SECRET` antes de invocar `frontend/lib/server/webhookWorker.ts`. El worker reclama un lote y procesa eventos usando `frontend/lib/server/webhookHandler.ts`.

```text
Proveedor -> endpoint webhook -> ACK + webhook_events -> cron/worker -> procesamiento -> DONE
                                                        └-> FAILED / DEAD -> replay owner
```

La deduplicación usa la restricción única `(provider, dedupe_key)`; el ACK puede reconocer eventos duplicados sin volver a encolarlos. `frontend/app/api/webhooks/replay/route.ts` permite a un dueño reencolar un evento DEAD de su propio negocio y deja auditoría mediante `frontend/lib/server/audit.ts`.

## Persistencia y estados

La tabla `webhook_events` (incluida en `frontend/db/migrations`) tiene `id`, `provider`, `connection_id`, `dedupe_key`, `payload`, `status`, `attempts`, `next_attempt_at`, `locked_at`, `last_error_code`, `created_at` y `updated_at`. Las funciones SQL `claim_webhook_events` y `webhook_queue_metrics` resuelven el claim y las métricas.

| Estado | Significado / transición |
| --- | --- |
| `PENDING` | Nuevo y listo para procesar. |
| `PROCESSING` | Reclamado por un worker; locks expirados pueden reclamarse de nuevo. |
| `DONE` | Procesamiento completado. |
| `FAILED` | Fallo reintentable; se reintenta al llegar `next_attempt_at`. |
| `DEAD` | Alcanzó el máximo de 8 intentos; requiere revisión/replay manual. |

Los fallos usan backoff exponencial con jitter, con demora base limitada a una hora; `last_error_code` guarda códigos seguros, no mensajes de error. El replay reinicia intentos y estado a `PENDING`, y sólo está disponible al dueño autenticado del negocio al que pertenece la conexión.

## Worker y cron

El servicio `webhook-cron` del compose llama cada minuto a `GET /api/internal/webhook-worker` (`deploy/webhook-cron.sh`). El worker procesa hasta 25 eventos por lote.

Configurar `CRON_SECRET` como secreto aleatorio de al menos 16 caracteres. Viaja como `Authorization: Bearer …`; el worker devuelve 503 si falta el secreto, 401 ante autorización inválida y procesa solo tras comparación constante. No registrar ni compartir su valor.

Si una ejecución falla, la siguiente retoma el trabajo: la deduplicación y la recuperación de locks evitan duplicados.

## Rate limit distribuido

La función SQL `rate_limit_hit` y la tabla `rate_limit_counters` mantienen contadores de ventana en PostgreSQL. `frontend/lib/security/rateLimiter.ts` configura límites para endpoints; `frontend/lib/security/withRateLimit.ts` responde 429 y `Retry-After` cuando corresponde. Si falla la consulta, el limitador usa fallback en memoria y emite sólo un evento seguro. Las métricas usan el limitador de API.

## Métricas, logs y alertas

`GET /api/internal/webhook-metrics` devuelve únicamente `pending`, `dead` y `oldestPendingAgeSeconds`; requiere sesión autenticada con rol `owner` y está rate-limited. Nunca expone payloads, firmas ni secretos.

Los logs estructurados usan `frontend/lib/server/structuredLog.ts` y eventos con campos seleccionados; los fallos de procesamiento usan códigos seguros. No añadir payloads, firmas, tokens, secretos ni mensajes de excepciones sin filtrar.

Alertas recomendadas:

- `dead > 0`: revisar los eventos DEAD y códigos de error; replay sólo después de corregir la causa.
- `oldestPendingAgeSeconds` supera el SLO operativo acordado: investigar cron, locks y capacidad del worker. Definir el umbral según el objetivo de servicio del despliegue.
- Incremento sostenido de respuestas 429 o 401 en logs: distinguir abuso/configuración de clientes de una credencial de cron inválida o vencida. Los logs no deben incluir la credencial.

## Verificación

1. El worker responde 503 sin secreto y 401 con Bearer incorrecto.
2. Los eventos de prueba se confirman rápido, se deduplican y llegan a `DONE`.
3. Las métricas dan 401 sin sesión y 403 a roles distintos de owner; nadie puede reencolar eventos de otro negocio.
4. Los registros no contienen payloads ni credenciales.

## Validación del dueño antes de replay

El dueño debe confirmar que el evento pertenece a su conexión/negocio, leer el código seguro y el contexto operativo del fallo, corregir la causa raíz y verificar que volver a procesarlo no duplicará el efecto de negocio. Después puede solicitar replay desde la ruta autenticada; la acción se audita. No copiar secretos ni payloads a tickets o logs.

# Guía de despliegue

PayAlert corre con Docker en el servidor propio, en `payalert.tecnofusion.dev`.

## Servicios (`deploy/docker-compose.yml`)

| Servicio | Función |
|---|---|
| `db` | PostgreSQL 17, volumen `payalert-data`, sin puerto publicado |
| `migrate` | Aplica las migraciones y termina |
| `payalert` | Aplicación (`127.0.0.1:3935` y Traefik en la red `edge`) |
| `webhook-cron` | Llama cada minuto a `/api/internal/webhook-worker` |

## Variables

Van en `deploy/.env.prod` (no versionado). La lista base está en [.env.example](../.env.example); además, `NEXT_PUBLIC_APP_URL`.

- `PAYALERT_DB_PASSWORD` y `DATABASE_URL`: la clave debe ser apta para URL.
- `PAYALERT_WEB_SSO_*`: ver [instalación](Manual_de_Instalacion_Backend.md#2-sso-de-control-apps).
- `PAYMENTS_ENCRYPTION_KEY`: 32 bytes en base64. Si se pierde, las credenciales guardadas quedan ilegibles.
- `CRON_SECRET`: protege el worker.
- Las `NEXT_PUBLIC_*` se fijan al compilar: cambiarlas exige reconstruir.

## Publicar

El desplegador de home-server detecta commits en `main`, ejecuta:

```bash
docker compose -p payalert --env-file deploy/.env.prod -f deploy/docker-compose.yml up -d --build
```

comprueba `http://127.0.0.1:3935/` y vuelve atrás si falla. Volver atrás el código no deshace las migraciones: respaldar la base antes de publicar una.

## Respaldo

```bash
docker compose -p payalert --env-file deploy/.env.prod -f deploy/docker-compose.yml exec -T db pg_dump -U payalert -d payalert -Fc > payalert.dump
```

## Integraciones

- Mercado Pago: webhook `https://payalert.tecnofusion.dev/api/webhooks/mercadopago`; [OAuth](OAUTH_MERCADOPAGO.md).
- Ualá: [configuración](providers/uala.md).

## Tareas sin programador

El compose solo programa el worker de webhooks. `/api/internal/sync-connections` ([sincronización](SYNC_AUTOMATICA.md)) y `/api/internal/hub-tick` ([Hub](HUB_API.md#tick)) necesitan un disparador externo.

## Verificación

- [ ] `migrate` terminó sin errores.
- [ ] La aplicación responde y el ingreso por SSO funciona.
- [ ] Los registros de `payalert-cron` no muestran `webhook-worker fallo`.

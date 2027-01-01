# Instalación de la base y los accesos

## 1. Base de datos

PayAlert usa PostgreSQL 17 propio. En Docker Compose, el servicio `db` la crea y el servicio `migrate` aplica las migraciones antes de iniciar la aplicación.

Fuera de Compose, desde `frontend/` y con `DATABASE_URL` definida:

```bash
npm run db:migrate
```

## 2. SSO de Control Apps

Registrar el cliente en Control Apps y definir:

| Variable | Valor |
|---|---|
| `PAYALERT_WEB_SSO_ORIGIN` | Origen público de PayAlert |
| `PAYALERT_WEB_SSO_PROVIDER_ORIGIN` | Origen de Control Apps |
| `PAYALERT_WEB_SSO_CLIENT_ID` | ID del cliente |
| `PAYALERT_WEB_SSO_CLIENT_SECRET` | Secreto del cliente |

Los orígenes deben ser HTTPS (HTTP solo en loopback), sin ruta. Si falta alguna, el ingreso responde 503.

## 3. Alta de accesos

Cada persona necesita las dos cosas:

1. Un usuario en `users` con rol `admin`, `owner` o `employee` y, salvo `admin`, su negocio. Los empleados se crean desde el panel del dueño.
2. Un vínculo en `web_sso_identities` con el ID de su cuenta de Control Apps.

El vínculo se carga a mano en la base:

```sql
INSERT INTO web_sso_identities (control_apps_user_id, payalert_user_id)
VALUES ('<id-en-control-apps>', '<id-en-users>');
```

No vincular por coincidencia de correo.

## 4. Problemas frecuentes

- **503 al ingresar:** falta o es inválida una variable `PAYALERT_WEB_SSO_*`, o Control Apps no responde.
- **"No se autorizó la solicitud":** la cuenta no está vinculada, o el origen no coincide con `PAYALERT_WEB_SSO_ORIGIN`.
- **Error de base:** revisar `DATABASE_URL` y que el servicio `migrate` haya terminado bien.

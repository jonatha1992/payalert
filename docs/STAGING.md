# Pruebas antes de producción

No hay un entorno de staging permanente. Se prueba con el preview local, que usa datos descartables.

```bash
docker compose -p payalert-test -f deploy/docker-compose.test.yml up -d --build
node --test deploy/preview/gateway.test.mjs
docker compose -p payalert-test -f deploy/docker-compose.test.yml down -v
```

Abrir `http://127.0.0.1:13935`. No usar datos ni credenciales de producción.

## Cubierto por el preview

Ingreso de un dueño por SSO simulado, lectura del panel y un cobro confirmado del día.

## Pendiente de validar con cuentas de prueba

- [ ] Aislamiento entre dos negocios.
- [ ] Integraciones: conectar, health check y listado sin secretos.
- [ ] Mercado Pago: evento firmado, una sola transacción tras reintento y firma inválida rechazada.
- [ ] Ualá: orden de bajo monto; un UUID desconocido no acredita pago (ver [Ualá](providers/uala.md)).
- [ ] Cobro esperado, matching y notificaciones.

# ¡Juege!

Tienda de camisetas: catálogo estático (`index.html`), carrito y checkout (`checkout.html`), estado del pedido (`pedido.html`), simulador de pago de prueba (`pago.html`) y administración protegida (`admin.html`). La lógica de precios, stock, pedidos y pagos corre en el servidor (`api/` como funciones, `server/lib/` como librería).

## Estado

- Rama `lanzamiento-tienda`, creada desde `demo-juegue`. No está publicada ni reemplaza el sitio actual.
- **No vende todavía.** Faltan los bloqueos de la sección siguiente.

## Variables de entorno

| Variable | Uso |
|---|---|
| `ADMIN_TOKEN` | Token de administración (mínimo 24 caracteres). Sin token, `admin.html` queda cerrado. |
| `SHIPPING_FEE_CLP` | Tarifa de envío en CLP. Sin valor, los pedidos que pagan envío no se pueden cerrar. |
| `PAYMENT_PROVIDER` | Vacío = sin cobros (el checkout responde `PAYMENT_NOT_CONFIGURED`). `sandbox` simula pagos, y solo fuera de producción. |
| `PERSISTENT_STORE` | Debe ser `1` en producción. Solo cuando exista una base de datos persistente. |

## Reglas de negocio (en el servidor)

- Precios por defecto: Normal $20.000, G5 $25.000 (se cambian en administración).
- Envío gratis solo si el neto (productos después de descuentos) **supera** $49.990.
- Stock por modelo, terminación y talla. Una talla sin stock cargado está agotada.
- El checkout reserva stock de forma atómica. Un pago rechazado libera el stock.
- Una misma clave de compra no crea dos pedidos. Un reintento devuelve el pedido existente.
- Las notificaciones de pago se verifican con el proveedor y son idempotentes.

## Bloqueos antes de la primera venta

1. **Base de datos persistente.** `server/lib/store.js` guarda todo en memoria: en Vercel cada instancia tiene la suya. Hay que implementar la misma interfaz sobre una base de datos (por ejemplo Postgres) y activar `PERSISTENT_STORE=1`.
2. **Proveedor de pago aprobado.** Sin `PAYMENT_PROVIDER` real no hay cobros. Falta la decisión y el acceso.
3. **Tarifa de envío aprobada.** Definir `SHIPPING_FEE_CLP` y la cobertura.
4. **Stock real.** Cargarlo desde `admin.html` (CSV). Nada se inventa.
5. **Decisión de lanzamiento.** Reemplazar el sitio público solo con aprobación.

## Pruebas

```bash
node --test test/api.test.js              # reglas de precio, stock, pagos, idempotencia, administración
node scripts/dev-server.js &               # servidor local en http://localhost:4173
python3 scripts/e2e.py http://localhost:4173   # recorrido en Chrome: escritorio y móvil
```

`scripts/` y `test/` no se publican (ver `.vercelignore`).

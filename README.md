# ¡Juege! · tienda

Página única (`index.html` + `tienda.js` + `tienda.css`), fotos en `jerseys/` y funciones de Vercel en `api/` con Postgres.

## Qué hace
- **Catálogo e inventario reales.** Cada modelo fotografiado tiene precio, estado *publicado* y stock por talla (S–XXL) en la base de datos. La tienda solo muestra modelos publicados, con precio y al menos una talla con stock; las tallas agotadas aparecen deshabilitadas. Al crear la base se cargan 57 modelos **ya publicados** a $19.990, con 1 unidad por talla disponible (`api/_lib/seed-catalog.js`). Después, precios y stock se administran en el panel.
- **Termoselladas a $25.000.** Al arrancar, una migración única (`precio_termosellada_25000`) sube a $25.000 los modelos cuyo título dice *termosellada* y seguían a $19.990. Las bordadas y el resto siguen a $19.990.
- **Dirección después de pagar.** Antes de pagar se piden nombre, correo, teléfono, región y comuna (lo justo para el envío). La calle y el número se piden en la página del pedido apenas se paga; el panel marca *Falta dirección* y el correo de confirmación trae el enlace para completarla.
- **Carrito y checkout en CLP.** El servidor recalcula precios, cupones y envío (el navegador nunca define montos). Envío gratis solo si los productos, **después de descuentos**, suman **más de $49.990**. El total con envío se muestra antes de pagar.
- **Reserva de stock.** Al crear el pedido se descuenta el stock de forma atómica (no se vende dos veces la última unidad). Si el pago se rechaza, se cancela o pasan 45 minutos sin pagar, el stock y el cupón se liberan. Un pago *pendiente* extiende la reserva a 72 h.
- **Pagos verificados en el servidor.** La notificación del proveedor se autentica (firma), se deduplica y el pago se consulta al proveedor antes de marcar el pedido como pagado; también se valida monto y moneda. Una notificación repetida no duplica el pedido ni la confirmación.
- **Confirmación al cliente.** Página del pedido (`/?pedido=J-XXXXXX&t=…`) que se actualiza sola, y correo de confirmación encolado una sola vez por pedido (se envía si hay proveedor de correo; si no, el panel permite enviarlo por WhatsApp).
- **Administración protegida** (botón *Administración* al pie o `/?admin`): resumen con lista de lanzamiento, pedidos con detalle e historial, estado de despacho y seguimiento, productos/precios/stock, despacho por región, cupones, datos de la tienda y políticas.
- **Niños.** Pestaña propia con tallas 8 a 16 (`api/_lib/seed-kids.js`); se muestra solo si hay modelos con stock.
- Fuera del lanzamiento: ruleta y métricas.

## Variables de entorno (Vercel → Settings → Environment Variables)
| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Postgres de ¡Juege! (por ejemplo Neon desde Vercel Marketplace). Usar **una base distinta para Preview y para Production**. |
| `ADMIN_PASSWORD` | Clave del panel, 12+ caracteres. |
| `ADMIN_SESSION_SECRET` | Texto aleatorio de 32+ caracteres para firmar la sesión del panel. |
| `PAYMENT_PROVIDER` | `test` (simulador, solo fuera de producción) o `mercadopago`. Sin valor: no se puede pagar en línea y el carrito ofrece pedir por WhatsApp. |
| `TEST_PAYMENT_SECRET` | 16+ caracteres, para el simulador. |
| `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` | Credenciales de Mercado Pago (usar primero las de **prueba**). Webhook: `https://<dominio>/api/webhook?provider=mercadopago`, evento *Order (Mercado Pago)*. Solo con `MP_CHECKOUT=preferences` se usa el evento *Pagos*. |
| `MP_TEST_PAYER_EMAIL` | Solo pruebas: correo del comprador de prueba de Mercado Pago (termina en `@testuser.com`). La API de Orders no acepta credenciales de prueba: el sandbox usa las credenciales de producción de un **usuario vendedor de prueba**. |
| `MP_CHECKOUT` | Opcional. Por defecto usa la API de Orders (`/v1/orders`); `preferences` usa la API anterior. |
| `STORE_LIVE` | `true` habilita cobros en **Production**. Sin esto, Production no cobra aunque haya credenciales. |
| `SITE_URL` | Dominio público, para enlaces de retorno y del correo. |
| `RESEND_API_KEY`, `MAIL_FROM` | Opcional: envío automático del correo de confirmación. |
| `STORE_EMAIL` | Opcional: copia de cada pedido pagado a la tienda. |
| `WHATSAPP_NUMBER` | Por defecto `56948427395`. |

## Desarrollo y pruebas
```
npm install
npm run dev                 # http://localhost:3000 · Postgres embebido en memoria, pagos simulados, clave del panel: clave-de-prueba-123
npm test                    # API: talla agotada, aprobado/rechazado/pendiente, notificación repetida, $49.990 vs $49.991, concurrencia, vencimiento
PORT=3100 npm run dev & python3 tests/e2e.py   # recorrido completo en navegador, móvil y escritorio
```
Con `DATABASE_URL` definido, el servidor local y las pruebas usan ese Postgres (las pruebas cargan sus propios datos: usar una base vacía de pruebas, nunca la de producción).

## Medición de clics y visitas

Igual que en Nutrición Pura, la tienda mide de forma anónima lo que hacen los clientes: visitas, origen (utm, Instagram, TikTok, Google…), cada botón o enlace que tocan, las pantallas que abren (ficha, carrito, ayuda, menú), cuánto bajan en la página y el embudo de compra (ver camiseta → carrito → despacho → pago o pedido por WhatsApp → compra).

- `track.js` envía los eventos a `/api/track`, que los guarda en la tabla `eventos` de la misma base (se crea sola al arrancar).
- Se ven en el panel, pestaña **Clics y visitas**, con filtro de 24 horas a 90 días y descarga en CSV.
- No guarda nombre, correo, teléfono, dirección ni lo que se escribe en formularios. La IP no se guarda: solo un código que cambia cada día. El panel de administración no se mide.
- No necesita variables nuevas. `TRACK_SALT` es opcional (si no está, usa `ADMIN_SESSION_SECRET`).

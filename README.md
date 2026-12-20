# ¡Juege!

Tienda de camisetas: una página (`index.html`) con fotos en `jerseys/` y funciones de Vercel en `api/`.

## Cómo vende
- **WhatsApp:** el carrito pide nombre, teléfono, dirección y comuna, y abre WhatsApp con el pedido completo.
- **Mercado Pago (Checkout Pro):** el botón "Pagar con Mercado Pago" aparece solo cuando existe `MP_ACCESS_TOKEN`. El precio lo calcula el servidor, no el navegador.
- **Panel de administración:** pide la clave `ADMIN_PASSWORD` y muestra los últimos 50 pagos de Mercado Pago con los datos de despacho.

## Variables de entorno (Vercel → Settings → Environment Variables)
| Variable | Para qué | Si falta |
|---|---|---|
| `MP_ACCESS_TOKEN` | Access Token de Mercado Pago (producción `APP_USR-…`) | No se muestra el pago en línea |
| `ADMIN_PASSWORD` | Clave del panel, 10 caracteres o más | El panel queda cerrado |
| `WHATSAPP_NUMBER` | Número que recibe los pedidos, ej. `56948427395` | Usa `56948427395` |
| `SHIPPING_FEE_CLP` | Costo de envío bajo $49.990 | Envío "por coordinar" |
| `PRICE_REGULAR` / `PRICE_REGULAR_OLD` | Precio y precio tachado versión Normal | 20000 / 25000 |
| `PRICE_THERMAL` / `PRICE_THERMAL_OLD` | Precio y precio tachado versión G5 | 25000 / 30000 |
| `SITE_URL` | Dominio final, para volver desde Mercado Pago | Usa el dominio de la visita |

## Catálogo
`api/_lib/catalog.json` es una copia de `products` y `photoModels` de `index.html`, para que el servidor valide los pedidos. Si agregas camisetas, vuelve a generarla.

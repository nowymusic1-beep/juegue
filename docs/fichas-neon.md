# Fichas de producto JUEGE · neón

Rama de trabajo basada en `tienda-real`; no publica ni modifica producción.

## Diseño
- Cantidad numérica nativa a la izquierda del botón Agregar al carrito; Comprar ahora debajo, a ancho completo.
- Iconos de carrito, bolsa de compra, cierre neón y escudo/candado; logo original JUEGE como marca de agua.
- Fondo de estadio adaptado a cada equipo en tarjeta de catálogo y ficha de producto. Los fondos no reemplazan las fotos del producto.
- Los medios de pago se muestran únicamente según la configuración de la tienda. En modo de prueba, el mensaje advierte que no se hará ningún cobro.
- El precio anterior y ahorro se muestran únicamente si el catálogo entrega un precio anterior real mayor que el precio actual. No se modifica el precio de venta ni se inventan descuentos.
- Cantidad limitada al stock restante y máximo de 10 por línea. Comprar ahora inicia despacho cuando está habilitado el pago; el servidor conserva el control de importe y stock.

## Imágenes
Fondos en `jerseys/backgrounds/` en formato WebP, generados con IA e inspirados en las hinchadas, no fotografías documentales de estadios específicos. Se incluyen los 23 equipos con modelos en el catálogo de inicialización (57 modelos), dos equipos adicionales (Noruega, Liverpool) y un fondo neutro para nuevas altas. El catálogo activo real depende de la base de datos y no se modifica en esta rama.

- Colo-Colo: `colo-colo-night.webp`
- U. de Chile: `u-de-chile-night.webp`
- U. Católica: `u-catolica-night.webp`
- Real Madrid: `real-madrid-night.webp`
- FC Barcelona: `barcelona-night.webp`
- Arsenal: `arsenal-night.webp`
- Bayern Múnich: `bayern-night.webp`
- Chelsea: `chelsea-night.webp`
- Inter Miami: `inter-miami-night.webp`
- Manchester City: `manchester-city-night.webp`
- Alemania: `alemania-night.webp`
- Argelia: `argelia-night.webp`
- Argentina: `argentina-night.webp`
- Brasil: `brasil-night.webp`
- Bélgica: `belgica-night.webp`
- Chile: `chile-night.webp`
- España: `espana-night.webp`
- Francia: `francia-night.webp`
- Jamaica: `jamaica-night.webp`
- Japón: `japon-night.webp`
- Portugal: `portugal-night.webp`
- Venezuela: `venezuela-night.webp`
- Colombia: `colombia-night.webp`

Maquetas de referencia anteriores: `docs/mockups/ficha-chile-v1.webp` y `docs/mockups/ficha-chile-v2.webp`. Sus precios ilustrativos no son datos comerciales.

## Prompt reutilizable
Genera una imagen vertical de fondo de estadio de fútbol nocturno inspirada en [equipo], con hinchada desenfocada y banderas en sus colores, iluminación cinematográfica en los bordes, centro y área inferior oscuros para facilitar la lectura, estilo deportivo premium, sin camisetas, sin texto o marcas de agua. Exportar a WebP.

## Validación
`node --test tests/detail-quantity.test.mjs` (4 pruebas). Sintaxis JS validada. Pendiente prueba de recorrido visual en navegador móvil y checkout con pasarela de prueba antes de fusionar.

// Datos iniciales de la tienda. Se cargan una sola vez al crear la base; después se editan en el panel.
// Despacho: mismas tarifas de Blue Express que Pasión Fútbol (1 camiseta / 2 o más), por zona.
// Plazos: los informados para Pasión Fútbol (RM en 1 día hábil; regiones de 1 a 7 días hábiles).
const RM = ['Metropolitana'];
const EXTREMAS = ['Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Aysén', 'Magallanes'];
const CENTRO = ['Atacama', 'Coquimbo', 'Valparaíso', "O'Higgins", 'Maule', 'Ñuble', 'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos'];

export const SEED_ZONES = [
  ...RM.map(region => ({ region, fee: 3100, fee_multi: 4200, carrier: 'Blue Express', eta: '1 día hábil' })),
  ...CENTRO.map(region => ({ region, fee: 4300, fee_multi: 5600, carrier: 'Blue Express', eta: '1 a 7 días hábiles' })),
  ...EXTREMAS.map(region => ({ region, fee: 5200, fee_multi: 9500, carrier: 'Blue Express', eta: '1 a 7 días hábiles' })),
];

const WA = '+56 9 4842 7395';
export const SEED_STORE = {
  legal_name: 'Ramón Ignacio Mansilla',
  rut: '19.038.929-4',
  email: 'ramcochile@gmail.com',
  address: '',
  despacho: `Despachamos a todo Chile continental con Blue Express, Starken o Correos de Chile. El costo depende de tu región y de cuántas camisetas compras, y lo ves antes de pagar. El envío es gratis cuando tus productos, después de descuentos, suman más de $49.990. Plazos estimados desde la confirmación del pago: Región Metropolitana, 1 día hábil; otras regiones, de 1 a 7 días hábiles. Cuando despachamos te enviamos el número de seguimiento. Por ahora no despachamos a Isla de Pascua, Juan Fernández ni Futaleufú.`,
  cambios: `Tienes 10 días desde que recibes tu pedido para cambiar la talla o retractarte de la compra, siempre que la camiseta esté sin uso, con sus etiquetas y en su empaque (derecho a retracto, Ley 19.496). Si el producto llega con una falla, tienes la garantía legal de 6 meses: eliges cambio, reparación o devolución del dinero, y nosotros pagamos el despacho. En cambios de talla por preferencia, el envío de vuelta lo paga el cliente. Para pedir un cambio o devolución escríbenos por WhatsApp al ${WA} con tu número de pedido.`,
  privacidad: `Usamos tu nombre, correo, teléfono y dirección solo para procesar tu pedido, despacharlo y avisarte su estado. El pago se hace en el sitio de Mercado Pago: no recibimos ni guardamos los datos de tu tarjeta. Compartimos tus datos de despacho solo con la empresa de transporte. No vendemos ni cedemos tus datos. Puedes pedir acceso, corrección o eliminación de tus datos escribiendo a ramcochile@gmail.com. Responsable: Ramón Ignacio Mansilla.`,
  photo_rights: false,
  brand_rights: false,
  policies_reviewed: false,
};

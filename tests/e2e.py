# Recorrido completo en navegador (móvil y escritorio) contra el servidor local con base de datos de prueba.
# Uso: node scripts/dev-server.mjs (puerto 3100) y luego python3 -I tests/e2e.py [carpeta_capturas]
import sys, re, hmac, hashlib, json
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:3100'
SHOTS = sys.argv[1] if len(sys.argv) > 1 else '/tmp/juege-e2e'
import os; os.makedirs(SHOTS, exist_ok=True)
results = []

def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASA ' if cond else 'FALLA ') + name + (' · ' + detail if detail else ''))

def clp(n): return '$' + format(n, ',').replace(',', '.')

def admin_setup_ui(pg):
    pg.goto(BASE + '/?admin')
    pg.fill('#adminLogin input[name=password]', 'clave-de-prueba-123')
    pg.click('#adminLogin button')
    pg.wait_for_selector('.checklist')
    pg.screenshot(path=f'{SHOTS}/escritorio-01-panel-resumen.png')
    pg.click('#adminNav [data-tab=products]')
    for model, price, stock in [('colo-colo-62', 59990, {'S': 0, 'M': 3, 'L': 1}), ('barcelona-1', 59991, {'M': 2})]:
        row = pg.locator(f'form.productRow[data-id="{model}"]')
        row.locator('input[name=price]').fill(str(price))
        row.locator('input[name=active]').check()
        for s, n in stock.items(): row.locator(f'input[name=stock_{s}]').fill(str(n))
        title = row.locator('input[name=title]').input_value()
        row.locator('button').click()
        expect(pg.locator('#adminFeedback')).to_have_text('Guardado: ' + title + '.')
    pg.locator('form.productRow[data-id="colo-colo-62"]').scroll_into_view_if_needed()
    pg.screenshot(path=f'{SHOTS}/escritorio-02-panel-stock.png')
    pg.click('#adminNav [data-tab=shipping]')
    r = pg.locator('tr[data-region="Metropolitana"]')
    r.locator('[name=enabled]').check(); r.locator('[name=fee]').fill('3990'); r.locator('[name=fee_multi]').fill('3990'); r.locator('[name=eta]').fill('1 a 3 días hábiles')
    pg.click('#shipAdmin > button'); expect(pg.locator('#adminFeedback')).to_contain_text('Despacho guardado')
    pg.click('#adminNav [data-tab=coupons]')
    pg.fill('#couponAdmin [name=code]', 'MENOS10MIL'); pg.select_option('#couponAdmin [name=kind]', 'amount'); pg.fill('#couponAdmin [name=value]', '10000')
    pg.click('#couponAdmin > button'); expect(pg.locator('#adminFeedback')).to_contain_text('Cupón guardado')
    pg.keyboard.press('Escape')

def open_model(pg, model):
    pg.goto(BASE + '/'); pg.wait_for_selector(f'[data-model="{model}"]')
    pg.locator(f'[data-model="{model}"] .tribunaAdd').click()
    pg.wait_for_selector('#productDetail[open]')

def add_to_cart(pg, model, size):
    open_model(pg, model)
    pg.click(f'#detailSizes [data-size="{size}"]')
    pg.click('#detailForm .detailSubmit')
    pg.wait_for_selector('#cart[open]')

def bill_total(pg):
    pg.wait_for_function("document.querySelector('#cartBill .net span:last-child')?.textContent.includes('$')")
    return pg.inner_text('#cartBill')

def checkout(pg, prefix, result, shot=False):
    pg.click('#goShip')
    f = '#shipForm '
    pg.fill(f + '[name=name]', 'Cliente Prueba'); pg.fill(f + '[name=email]', 'prueba@example.com'); pg.fill(f + '[name=phone]', '912345678')
    pg.select_option(f + '[name=region]', 'Metropolitana')
    if shot: pg.screenshot(path=f'{SHOTS}/{prefix}-05-datos-despacho.png')
    pg.click(f + 'button[type=submit]')
    pg.wait_for_selector('#stepPay:not([hidden])')
    summary = pg.inner_text('#stepPay')
    if shot: pg.screenshot(path=f'{SHOTS}/{prefix}-06-resumen-antes-de-pagar.png')
    pg.click('#payNow')
    pg.wait_for_url(re.compile('/api/test-pay'))
    if shot: pg.screenshot(path=f'{SHOTS}/{prefix}-07-pasarela-de-prueba.png')
    pg.click(f'button[value={result}]')
    pg.wait_for_selector('#orderView[open] .orderState')
    pg.wait_for_timeout(300)
    if result == 'aprobar':
        # La dirección se pide después de pagar.
        pg.wait_for_selector('#addressForm')
        if shot: pg.screenshot(path=f'{SHOTS}/{prefix}-08-direccion-despues-del-pago.png')
        pg.select_option('#addressForm [name=comuna]', 'Ñuñoa'); pg.fill('#addressForm [name=address]', 'Av. Siempre Viva 742')
        pg.click('#addressForm button[type=submit]')
        pg.wait_for_selector('#orderBody .payAddress >> text=Av. Siempre Viva 742')
        if shot: pg.screenshot(path=f'{SHOTS}/{prefix}-09-pedido-con-direccion.png')
    return summary, pg.inner_text('#orderBody'), pg.url

def run(p, label, viewport, setup):
    b = p.chromium.launch()
    ctx = b.new_context(viewport=viewport, device_scale_factor=2 if viewport['width'] < 500 else 1, is_mobile=viewport['width'] < 500, has_touch=viewport['width'] < 500)
    pg = ctx.new_page(); errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    if setup: admin_setup_ui(pg)

    # 1) Talla agotada y selección de talla
    open_model(pg, 'colo-colo-62')
    check(f'{label}: talla S agotada aparece deshabilitada', pg.is_disabled('#detailSizes [data-size="S"]'))
    check(f'{label}: talla M disponible', pg.is_enabled('#detailSizes [data-size="M"]'))
    pg.click('#detailSizes [data-size="M"]')
    pg.screenshot(path=f'{SHOTS}/{label}-01-ficha-tallas.png')
    pg.click('#detailForm .detailSubmit'); pg.wait_for_selector('#cart[open]')

    # 2) Totales del servidor y umbral de envío
    pg.select_option('#shipRegion', 'Metropolitana')
    t = bill_total(pg)
    check(f'{label}: $59.990 sin cupón → envío gratis', 'Gratis' in t and clp(59990) in t.split('Total')[-1], t.replace('\n', ' | '))
    pg.click('#cartCouponBox summary'); pg.fill('#couponInput', 'menos10mil'); pg.click('#couponFormCart button')
    pg.wait_for_function("document.querySelector('#cartBill').textContent.includes('Descuento')")
    t = bill_total(pg)
    check(f'{label}: productos $49.990 después de descuento → paga envío $3.990, total $53.980', clp(3990) in t and clp(53980) in t, t.replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/{label}-02-carrito-49990.png')
    summary, order, url = checkout(pg, label, 'aprobar', shot=True)
    check(f'{label}: resumen muestra total completo antes de pagar', clp(53980) in summary and clp(3990) in summary)
    check(f'{label}: pago aprobado → pedido confirmado', '¡Pago confirmado!' in order, order.split('\n')[0])
    pg.screenshot(path=f'{SHOTS}/{label}-08-pedido-confirmado.png')
    code = re.search(r'pedido=(J-[A-Z0-9]+)', url).group(1)
    check(f'{label}: carrito vacío tras pagar', pg.inner_text('#count').strip() == '0')

    # 3) $49.991 después de descuento → envío gratis
    pg.goto(BASE + '/'); add_to_cart(pg, 'barcelona-1', 'M')
    pg.click('#cartCouponBox summary'); pg.fill('#couponInput', 'MENOS10MIL'); pg.click('#couponFormCart button')
    pg.wait_for_function("document.querySelector('#cartBill').textContent.includes('Descuento')")
    t = bill_total(pg)
    check(f'{label}: productos $49.991 después de descuento → envío gratis, total $49.991', 'Gratis' in t and clp(49991) in t.split('Total')[-1], t.replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/{label}-03-carrito-49991.png')

    # 4) Pago rechazado: stock liberado, carrito intacto
    _, order, _ = checkout(pg, label, 'rechazar')
    check(f'{label}: pago rechazado informado', 'rechazado' in order and 'ningún cobro' in order)
    pg.screenshot(path=f'{SHOTS}/{label}-09-pago-rechazado.png')
    check(f'{label}: tras rechazo el carrito se conserva', pg.inner_text('#count').strip() == '1')

    # 5) Pago pendiente
    pg.click('#retryPay'); pg.wait_for_selector('#cart[open]'); bill_total(pg)
    _, order, _ = checkout(pg, label, 'pendiente')
    check(f'{label}: pago pendiente informado con reserva', 'pendiente' in order and 'reservadas' in order)
    pg.screenshot(path=f'{SHOTS}/{label}-10-pago-pendiente.png')

    # 6) El pedido aprobado aparece en administración
    pg.goto(BASE + '/?admin')
    if pg.locator('#adminLogin').count():
        pg.fill('#adminLogin input[name=password]', 'clave-de-prueba-123'); pg.click('#adminLogin button'); pg.wait_for_selector('.checklist')
    pg.click('#adminNav [data-tab=orders]'); pg.wait_for_selector(f'[data-order]')
    rowtxt = pg.locator('tr', has=pg.locator(f'text={code}')).inner_text()
    check(f'{label}: pedido {code} aparece como Pagado en administración', 'Pagado' in rowtxt, rowtxt.replace('\t', ' | '))
    pg.screenshot(path=f'{SHOTS}/{label}-11-admin-pedidos.png')
    pg.click(f'text={code}'); pg.wait_for_selector('#fulfillForm')
    detail = pg.inner_text('#adminPane')
    check(f'{label}: detalle con confirmación al cliente lista', 'Confirmación al cliente' in detail and 'Total pagado: ' + clp(53980) in pg.locator('.mailBody').text_content())
    pg.screenshot(path=f'{SHOTS}/{label}-12-admin-detalle.png', full_page=False)

    # 7) Notificación repetida (la pasarela reenvía el aviso del pago aprobado)
    oid = pg.locator('#fulfillForm').get_attribute('data-id')
    d = json.loads(pg.evaluate(f"fetch('/api/admin?action=order&id={oid}').then(r=>r.text())"))
    pid = d['order']['provider_ref']
    sig = hmac.new(b'local-test-secret-123456', ('test-pay.' + pid).encode(), hashlib.sha256).hexdigest()
    for ev in [pid + ':0', pid + ':reenvio']:
        pg.evaluate("([id,ev,sig])=>fetch('/api/webhook?provider=test',{method:'POST',headers:{'content-type':'application/json','x-test-signature':sig},body:JSON.stringify({id,event_id:ev})})", [pid, ev, sig])
    d2 = json.loads(pg.evaluate(f"fetch('/api/admin?action=order&id={oid}').then(r=>r.text())"))
    check(f'{label}: notificación repetida no duplica pedido ni confirmación', d2['order']['status'] == 'paid' and len(d2['outbox']) == 1 and sum('aprobado' in l['msg'] for l in d2['log']) == 1)

    check(f'{label}: sin errores de JavaScript', not errors, '; '.join(errors))
    b.close()

with sync_playwright() as p:
    run(p, 'escritorio', {'width': 1366, 'height': 900}, setup=True)
    # Reponer stock para la pasada móvil (las compras anteriores lo consumieron).
    b = p.chromium.launch(); pg = b.new_page()
    pg.goto(BASE + '/?admin'); pg.fill('#adminLogin input[name=password]', 'clave-de-prueba-123'); pg.click('#adminLogin button'); pg.wait_for_selector('.checklist')
    pg.evaluate("""async()=>{for(const [id,price,stock] of [['colo-colo-62',59990,{S:0,M:3,L:1}],['barcelona-1',59991,{M:2}]])
      await fetch('/api/admin?action=product.update',{method:'POST',headers:{'content-type':'application/json','x-juege-admin':'1'},body:JSON.stringify({id,price,active:true,stock})});}""")
    b.close()
    run(p, 'movil', {'width': 390, 'height': 844}, setup=False)

fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)}/{len(results)} verificaciones pasaron')
sys.exit(1 if fails else 0)

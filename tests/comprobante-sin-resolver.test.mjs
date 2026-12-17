// 16-12 (#1342, encargo de administración): en Despacho, un pedido con comprobante del cliente sin resolver NO sale
// (ni en "Traer pedidos de Voltra" ni "Desde Ventas") hasta que Enrique decida: Recibido = cobrar 0 · No entró = cobrar
// total. Corre contra el código real (compila una copia de DespachoPagina.jsx). Datos inventados.
import { writeFileSync, readFileSync, rmSync } from 'node:fs'
import { buildSync } from 'esbuild'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { conTagComprobante, idsComprobantesSinResolver, marcarFilasComprobante, tieneComprobanteSinResolver } from '../src/lib/comprobanteSinResolver.js'

const dir = new URL('../src/pages/despacho/', import.meta.url)
const fuente = readFileSync(new URL('DespachoPagina.jsx', dir), 'utf8')
const copia = new URL('_probe_comprobante.jsx', dir)
const salida = new URL('../_probe_comprobante.out.mjs', import.meta.url)
writeFileSync(copia, fuente + '\nexport { mapearGrupoAPedidos, salidaDePedido, clasificarVentasPendientes }\n')
let n = 0, fallas = 0
const ok = async (m, f) => { try { await f(); n++; console.log('✓ ' + m) } catch (e) { fallas++; console.log('✗ ' + m + '\n   ' + e.message.split('\n')[0]) } }
const fila = (tags, financial = 'pending') => [{
  Name: '#9100', Id: '9100', 'Created at': '2026-12-16 10:00:00', Tags: tags, 'Financial Status': financial, 'Fulfillment Status': '',
  'Note Attributes': '', Total: '158000', Subtotal: '158000', 'Shipping Name': 'Cliente Inventado', 'Shipping City': 'Ciudad del Este',
  'Shipping Address1': 'Calle Inventada 123', Phone: '0981000000', Vendor: 'VOLTRA PARAGUAY',
  'Lineitem name': 'Raspador de Lengua: aliento más limpio', 'Lineitem quantity': '2', 'Lineitem price': '79000',
}]
try {
  buildSync({
    bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.jsx': 'jsx', '.js': 'jsx' }, logLevel: 'silent', jsx: 'automatic',
    define: { 'import.meta.env': '{"VITE_SUPABASE_URL":"http://localhost","VITE_SUPABASE_ANON_KEY":"x"}' },
    entryPoints: [copia.pathname], outfile: salida.pathname,
  })
  const D = await import(pathToFileURL(salida.pathname).href)
  await ok('Traer: COMPROBANTE_SIN_VERIFICAR sin pagar → no sale, motivo "COMPROBANTE SIN RESOLVER"', () => {
    const [p] = D.mapearGrupoAPedidos(fila('CONFIRMADO, COMPROBANTE_SIN_VERIFICAR'))
    assert.equal(p.comprobanteSinVerificar, true)
    const r = D.salidaDePedido(p)
    assert.equal(r.sale, false)
    assert.equal(r.clave, 'comprobante')
    assert.match(r.motivo, /COMPROBANTE SIN RESOLVER/)
    assert.match(r.detalle, /verificar pago antes de imprimir/)
  })
  await ok('Traer: con Recibido (PAGADO) → sale como pagado', () => {
    const [p] = D.mapearGrupoAPedidos(fila('CONFIRMADO, COMPROBANTE_SIN_VERIFICAR, PAGADO, PAGO_VERIFICADO', 'paid'))
    assert.equal(p.comprobanteSinVerificar, false)
    assert.equal(D.salidaDePedido(p).sale, true)
  })
  await ok('Traer: sin comprobante → sale como siempre', () => {
    const [p] = D.mapearGrupoAPedidos(fila('CONFIRMADO'))
    assert.equal(D.salidaDePedido(p).sale, true)
  })
  await ok('Desde Ventas: comprobante sin resolver → "No sale hoy" con el motivo; pagado → sale', () => {
    const ventas = [{ n_referencia: 'VT-9100', ciudad: 'Ciudad del Este', transportadora: 'lucero', total: 158000, fecha: '2026-12-16' }]
    const r1 = D.clasificarVentasPendientes(ventas, [{ nombre: '#9100', tags: ['CONFIRMADO', 'COMPROBANTE_SIN_VERIFICAR'] }])
    assert.equal(r1.sale.length, 0)
    assert.equal(r1.noSale[0].clave, 'comprobante')
    const r2 = D.clasificarVentasPendientes(ventas, [{ nombre: '#9100', tags: ['CONFIRMADO', 'COMPROBANTE_SIN_VERIFICAR', 'PAGADO'] }])
    assert.equal(r2.sale.length, 1)
  })
  await ok('marca en memoria lo que trae la base (texto o lista, sin duplicar) y nada más', () => {
    const filas = [
      { shopify_order_id: 9100, raw: { tags: 'CONFIRMADO' } },
      { shopify_order_id: 9101, tags: ['CONFIRMADO'] },
      { shopify_order_id: 9102, raw: { tags: 'CONFIRMADO' } },
    ]
    marcarFilasComprobante(filas, new Set(['9100', '9101']))
    assert.equal(filas[0].raw.tags, 'CONFIRMADO, COMPROBANTE_SIN_VERIFICAR')
    assert.deepEqual(filas[1].tags, ['CONFIRMADO', 'COMPROBANTE_SIN_VERIFICAR'])
    assert.equal(filas[2].raw.tags, 'CONFIRMADO')
    assert.equal(conTagComprobante('A, COMPROBANTE_SIN_VERIFICAR'), 'A, COMPROBANTE_SIN_VERIFICAR')
    assert.equal(tieneComprobanteSinResolver('confirmado, pago_anticipado_comprobante'), true)
    assert.equal(tieneComprobanteSinResolver(['CONFIRMADO']), false)
  })
  await ok('si la base falla, conjunto vacío (vale la etiqueta)', async () => {
    const ids = await idsComprobantesSinResolver({ rpc: async () => ({ data: null, error: new Error('caída') }) })
    assert.equal(ids.size, 0)
    const ids2 = await idsComprobantesSinResolver({ rpc: async () => ({ data: [{ shopify_order_id: '9100' }], error: null }) })
    assert.deepEqual([...ids2], ['9100'])
  })
} finally {
  rmSync(copia, { force: true }); rmSync(salida, { force: true })
}
console.log(`\n${n} bloques de comprobante-sin-resolver OK${fallas ? ` · ${fallas} FALLAN` : ''}`)
if (fallas) process.exit(1)

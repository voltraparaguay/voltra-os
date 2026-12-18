// 21-11: devoluciones por doble cobro (Rendición). Prueba la lógica pura de src/pages/rendicion/logicaDevoluciones.js
// (separar pendientes/devueltas, total, fila del upsert, deshacer, error de vista faltante) y que la tarjeta esté
// en RendicionPage. Datos inventados (pedidos DEMO, sin clientes reales).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  separarDevoluciones, totalDevolver, filaMarcarDevuelta, cambioDeshacer, esFaltaVista, nombreCourier,
  accionDe, textoAccion, totalADevolverConfirmado, aVerificar, filaNoDobleCobro, devueltosDeMas, cambioDeMasResuelto, textoRendido,
} from '../src/pages/rendicion/logicaDevoluciones.js'

let n = 0, fallas = 0
const caso = (nombre, fn) => {
  n++
  try { fn(); console.log('  ok  ', nombre) } catch (e) { fallas++; console.error('  FALLA', nombre, '\n', e.message) }
}

const filas = [
  { ref: 'VT-9003', pedido: '#9003', courier: 'lucero', fecha_entrega: '2026-11-10', rendido: true, cobrado: 150000, saldo: null, monto_devolver: 150000, devuelta: false, devuelto_en: null, nota: null },
  { ref: 'VT-9001', pedido: '#9001', courier: 'pap', fecha_entrega: '2026-11-02', rendido: false, cobrado: 100000, saldo: 40000, monto_devolver: 60000, devuelta: false, devuelto_en: null, nota: null },
  { ref: 'VT-9002', pedido: '#9002', courier: 'lucero', fecha_entrega: '2026-11-05', rendido: true, cobrado: 120000, saldo: null, monto_devolver: 120000, devuelta: true, devuelto_en: '2026-11-15T13:00:00Z', nota: 'DEMO' },
  { ref: 'VT-9004', pedido: '#9004', courier: 'lucero', fecha_entrega: '2026-11-12', rendido: true, cobrado: 90000, saldo: null, monto_devolver: 90000, devuelta: true, devuelto_en: '2026-11-18T13:00:00Z', nota: null },
  // Defensa: monto 0 nunca es pendiente (la vista ya lo excluye).
  { ref: 'VT-9005', pedido: '#9005', courier: 'pap', fecha_entrega: '2026-11-01', rendido: false, cobrado: 30000, saldo: 30000, monto_devolver: 0, devuelta: false, devuelto_en: null, nota: null },
]

caso('separa pendientes y devueltas; pendientes de la entrega más vieja a la más nueva', () => {
  const { pendientes, devueltas } = separarDevoluciones(filas)
  assert.deepEqual(pendientes.map(f => f.ref), ['VT-9001', 'VT-9003'])
  assert.deepEqual(devueltas.map(f => f.ref), ['VT-9004', 'VT-9002']) // última devuelta arriba
})

caso('total pendiente = suma de monto_devolver (pago parcial ya descontado)', () => {
  const { pendientes, devueltas } = separarDevoluciones(filas)
  assert.equal(totalDevolver(pendientes), 210000)
  assert.equal(totalDevolver(devueltas), 210000)
  assert.equal(totalDevolver([]), 0)
  assert.equal(totalDevolver(null), 0)
})

caso('sin filas o null no rompe', () => {
  assert.deepEqual(separarDevoluciones(null), { pendientes: [], devueltas: [], noFueron: [] })
  assert.deepEqual(separarDevoluciones([]), { pendientes: [], devueltas: [], noFueron: [] })
})

caso('marcar devuelta: monto = monto_devolver, devuelto_en = ahora, nota vacía = null', () => {
  const ahora = new Date('2026-11-21T15:00:00Z')
  const f = filaMarcarDevuelta(filas[1], '   ', ahora, 'demo@ejemplo.test')
  assert.deepEqual(f, {
    ref: 'VT-9001', monto: 60000, devuelto_en: '2026-11-21T15:00:00.000Z', nota: null,
    actualizado_en: '2026-11-21T15:00:00.000Z', actualizado_por: 'demo@ejemplo.test',
  })
  assert.equal(filaMarcarDevuelta(filas[0], ' transferencia DEMO ', ahora).nota, 'transferencia DEMO')
  assert.equal(filaMarcarDevuelta({ ref: 'VT-9', monto_devolver: -5 }, '', ahora).monto, 0) // check monto >= 0
})

caso('deshacer: devuelto_en vuelve a null', () => {
  const c = cambioDeshacer(new Date('2026-11-21T15:00:00Z'))
  assert.equal(c.devuelto_en, null)
  assert.equal(c.actualizado_en, '2026-11-21T15:00:00.000Z')
})

caso('vista faltante (migración sin aplicar) se reconoce; otros errores no', () => {
  assert.equal(esFaltaVista({ code: 'PGRST205', message: "Could not find the table 'public.devoluciones_doble_cobro' in the schema cache" }), true)
  assert.equal(esFaltaVista({ code: '42P01', message: 'relation "public.devoluciones_doble_cobro" does not exist' }), true)
  assert.equal(esFaltaVista({ message: 'relation "public.devoluciones_cliente" does not exist' }), true)
  assert.equal(esFaltaVista({ code: '42501', message: 'permission denied for view devoluciones_doble_cobro' }), false)
  assert.equal(esFaltaVista(null), false)
})

caso('nombre del courier', () => {
  assert.equal(nombreCourier('pap'), 'PaP')
  assert.equal(nombreCourier('lucero'), 'Lucero')
  assert.equal(nombreCourier(null), '—')
})

caso('la tarjeta está en Rendición, arriba de los KPIs, y la migración usa security_invoker', () => {
  const pagina = readFileSync(new URL('../src/pages/rendicion/RendicionPage.jsx', import.meta.url), 'utf8')
  const iTarjeta = pagina.indexOf('<DevolucionesDobleCobro')
  assert.ok(iTarjeta > 0, 'falta <DevolucionesDobleCobro> en RendicionPage')
  assert.ok(iTarjeta < pagina.indexOf('KPIs principales'), 'la tarjeta tiene que ir arriba')
  const sql = readFileSync(new URL('../supabase/migrations/20261121000001_devoluciones_doble_cobro.sql', import.meta.url), 'utf8')
  assert.match(sql, /devoluciones_doble_cobro with \(security_invoker = true\)/)
  assert.match(sql, /VOLVER ATRÁS/)
  assert.doesNotMatch(sql, /begin;|rollback;/i)
})

console.log(`\n${n - fallas}/${n} pruebas OK`)
if (fallas) process.exit(1)

// 02-12: solo "devolver" (rendido) suma al total en rojo; sin rendir es "a verificar" o "pedir ₲0" (#1335, #1330). Datos inventados.
{
  const filas = [
    { ref: 'VT-9101', monto_devolver: 112000, accion: 'devolver' },
    { ref: 'VT-9102', monto_devolver: 129000, accion: 'pedir_cobrado_0' },
    { ref: 'VT-9103', monto_devolver: 99000, accion: 'verificar' },
    { ref: 'VT-9104', monto_devolver: 50000 }, // vista vieja sin `accion` = devolver
  ]
  assert.equal(totalADevolverConfirmado(filas), 162000)
  assert.deepEqual(aVerificar(filas).map(f => f.ref), ['VT-9102', 'VT-9103'])
  assert.equal(accionDe(filas[3]), 'devolver')
  assert.match(textoAccion(filas[1]), /guía en ₲0/)
  const n = filaNoDobleCobro({ ref: 'VT-9102' }, '', new Date('2026-12-02T12:00:00Z'), 'x@y')
  assert.deepEqual(n, { ref: 'VT-9102', monto: 0, no_doble_cobro: true, devuelto_en: null, nota: 'No fue doble cobro', actualizado_en: '2026-12-02T12:00:00.000Z', actualizado_por: 'x@y' })
  console.log('ok - 02-12: devolver solo lo rendido; marca "no fue doble cobro"')
}

// 02-12: "devuelto de más" en su sección, fuera de "Ya devueltas" y de pendientes. Datos inventados.
{
  const filas = [
    { ref: 'VT-9201', monto_devolver: 158000, devuelta: true, accion: 'devuelto_de_mas', devuelto_en: '2026-11-23T10:00:00Z' },
    { ref: 'VT-9202', monto_devolver: 112000, devuelta: true, accion: 'devolver', devuelto_en: '2026-11-20T10:00:00Z' },
  ]
  const { pendientes, devueltas } = separarDevoluciones(filas)
  assert.deepEqual([pendientes.length, devueltas.map(f => f.ref)], [0, ['VT-9202']])
  assert.deepEqual(devueltosDeMas(filas).map(f => f.ref), ['VT-9201'])
  const c = cambioDeMasResuelto('', new Date('2026-12-02T12:00:00Z'), null)
  assert.deepEqual(c, { de_mas_resuelto: true, actualizado_en: '2026-12-02T12:00:00.000Z', actualizado_por: null })
  console.log('ok - 02-12: devuelto de más aparte, con "Resuelto"')
}

// 18-12: "Devolver" solo con la rendición real (Lucero: planilla con neto > 0; PaP: archivo de rendición en efectivo).
// Los 8 casos del 18-12 con pedidos DEMO (mismas cifras, sin clientes reales); `accion` es lo que dio la vista nueva
// ensayada contra la base. Lo que se prueba acá es qué hace la pantalla con cada acción.
{
  const filas = [
    { ref: 'VT-9301', courier: 'lucero', fecha_entrega: '2026-12-10', rendido: true, fecha_rendido: '2026-12-17', cobrado: 158000, monto_devolver: 158000, devuelta: false, accion: 'devolver', rendicion_dice: 'cobro', fuente_plata: 'rendicion_lucero', neto_depositado: 118000 },
    { ref: 'VT-9302', courier: 'lucero', fecha_entrega: '2026-12-11', rendido: true, fecha_rendido: '2026-12-17', cobrado: 158000, monto_devolver: 158000, devuelta: false, accion: 'devolver', rendicion_dice: 'cobro', fuente_plata: 'rendicion_lucero', neto_depositado: 133000 },
    { ref: 'VT-9303', courier: 'lucero', fecha_entrega: '2026-12-01', rendido: true, fecha_rendido: '2026-12-15', cobrado: 129000, monto_devolver: 129000, devuelta: false, accion: 'no_doble_cobro', rendicion_dice: 'no_cobro', fuente_plata: 'rendicion_lucero', neto_depositado: -30000, nota: 'No fue doble cobro (automático): DEMO' },
    { ref: 'VT-9304', courier: 'lucero', fecha_entrega: '2026-12-02', rendido: true, fecha_rendido: '2026-12-15', cobrado: 112000, monto_devolver: 112000, devuelta: false, accion: 'no_doble_cobro', rendicion_dice: 'no_cobro', fuente_plata: 'rendicion_lucero', neto_depositado: -35000 },
    { ref: 'VT-9305', courier: 'lucero', fecha_entrega: '2026-12-14', rendido: true, fecha_rendido: '2026-12-18', cobrado: 198000, monto_devolver: 198000, devuelta: false, accion: 'verificar', rendicion_dice: null, fuente_plata: 'export_lucero', neto_depositado: 158000 },
    { ref: 'VT-9306', courier: 'lucero', fecha_entrega: '2026-12-15', rendido: true, fecha_rendido: '2026-12-18', cobrado: 158000, monto_devolver: 158000, devuelta: false, accion: 'pedir_cobrado_0', rendicion_dice: null, fuente_plata: 'export_lucero', neto_depositado: 123000 },
    { ref: 'VT-9307', courier: 'lucero', fecha_entrega: '2026-12-16', rendido: false, cobrado: 112000, monto_devolver: 112000, devuelta: false, accion: 'pedir_cobrado_0', rendicion_dice: null, fuente_plata: 'export_lucero', neto_depositado: null },
    { ref: 'VT-9308', courier: 'pap', fecha_entrega: '2026-12-12', rendido: false, cobrado: 158000, monto_devolver: 158000, devuelta: false, accion: 'verificar', rendicion_dice: null, fuente_plata: 'excel_pap', neto_depositado: null },
  ]
  const { pendientes, noFueron } = separarDevoluciones(filas)
  // Los "no fue doble cobro" salen solos de pendientes y van aparte, con su nota.
  assert.deepEqual(noFueron.map(f => f.ref), ['VT-9303', 'VT-9304'])
  assert.ok(!pendientes.some(f => f.accion === 'no_doble_cobro'))
  // Solo 2 a devolver: ₲316.000; los otros 4 a verificar / pedir guía en ₲0.
  assert.equal(totalADevolverConfirmado(pendientes), 316000)
  assert.deepEqual(pendientes.filter(f => accionDe(f) === 'devolver').map(f => f.ref), ['VT-9301', 'VT-9302'])
  assert.deepEqual(aVerificar(pendientes).map(f => f.ref).sort(), ['VT-9305', 'VT-9306', 'VT-9307', 'VT-9308'])
  assert.match(textoAccion(filas[0]), /rendición del courier confirma/)
  assert.match(textoAccion(filas[4]), /Verificar/)
  assert.match(textoAccion(filas[2]), /No fue doble cobro/)
  // Acción desconocida: nunca "Devolver".
  assert.doesNotMatch(textoAccion({ accion: 'algo_nuevo' }), /^Devolver/)
  // "Rendido" del export no se muestra como rendición confirmada.
  assert.equal(textoRendido(filas[0]), 'Sí (17/12)')
  assert.equal(textoRendido(filas[4]), 'Sin rendición real (18/12)')
  assert.equal(textoRendido(filas[6]), 'No')
  assert.equal(textoRendido({ rendido: true, fecha_rendido: '2026-11-10' }), 'Sí (10/11)') // vista vieja
  // La migración: Devolver solo con rendición real, export nunca confirma, columna de PaP, y cómo volver atrás.
  const sql = readFileSync(new URL('../supabase/migrations/20261218000001_doble_cobro_plata_real.sql', import.meta.url), 'utf8')
  assert.match(sql, /s\.fuente_plata = 'rendicion_lucero'/)
  assert.match(sql, /s\.neto_depositado > 0/)
  assert.match(sql, /cobro_efectivo_rendicion > 0/)
  assert.match(sql, /when m\.rendicion_dice = 'cobro' then 'devolver'/)
  assert.doesNotMatch(sql, /when coalesce\(m\.rendido, false\) then 'devolver'/)
  assert.match(sql, /VOLVER ATRÁS/)
  assert.doesNotMatch(sql, /begin;|rollback;/i)
  console.log('ok - 18-12: devolver solo con la rendición real; los 8 casos')
}

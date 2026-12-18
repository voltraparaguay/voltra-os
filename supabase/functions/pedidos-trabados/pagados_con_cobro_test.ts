// 16-11 (paquete a): pagados por adelantado con guía a cobrar. Datos inventados (N.º 9xxx, guías falsas).
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  accionCobrado, armarFilas, CANDADO_BASE_PAGADO_COBRO, casoPagadoCobro, claveCandadoPagadoCobro, configPagadoCobro, type DepsPagadoCobro,
  type FilaPagadoCobro, procesarPagadosConCobro, rendicionDice, senalPago, textoCobrado, textoEnCamino, textoResumenInicial,
} from "./pagados_con_cobro.ts";

// Lunes 16-11-2026, 11:00 en Paraguay.
const AHORA = new Date("2026-11-16T14:00:00Z");
const CFG = configPagadoCobro(null);
const F = (o: Partial<FilaPagadoCobro> = {}): FilaPagadoCobro => ({
  ref: "VT-9001", courier: "lucero", categoria: "en_proceso", importe: 158000, cobrado: 0, guia: "77001", ciudad: "Luque",
  fechaEntrega: null, senal: "pagado", saldo: null, ...o,
});
// 18-12: entregado y RENDIDO CON LA RENDICIÓN REAL que dice que cobró (Lucero: planilla con neto > 0; PaP: efectivo).
const R = (o: Partial<FilaPagadoCobro> = {}): FilaPagadoCobro => {
  const f = F({ rendido: true, ...o });
  const c = f.cobrado || f.importe;
  return f.courier === "pap" ? { cobroEfectivo: c, ...f } : { fuentePlata: "rendicion_lucero", neto: c - 30000, ...f };
};

function deps(o: { base?: boolean; avisadoAlVerificar?: string[]; falla?: number } = {}) {
  const candados = new Set<string>(o.base ? [CANDADO_BASE_PAGADO_COBRO] : []), telegram: { t: string; tipo?: string }[] = [];
  let fallas = o.falla ?? 0;
  const d: DepsPagadoCobro = {
    tomarCandado: (id) => Promise.resolve(candados.has(id) ? false : (candados.add(id), true)),
    soltarCandado: (id) => Promise.resolve(void candados.delete(id)),
    existeCandado: (id) => Promise.resolve(candados.has(id)),
    avisar: (t, _b, opts) => Promise.resolve(fallas > 0 ? (fallas--, { ok: false, error: "caído" }) : (telegram.push({ t, tipo: opts?.tipo }), { ok: true })),
    esperar: () => Promise.resolve(),
    yaAvisadoAlVerificar: (p) => Promise.resolve((o.avisadoAlVerificar ?? []).includes(p)),
  };
  return { d, candados, telegram };
}

Deno.test("señal de pago: mismo criterio que Despacho ('paid' suelto NO cuenta)", () => {
  assertEquals(senalPago({ tags: ["PAGO_VERIFICADO"] }), "pagado");
  assertEquals(senalPago({ tags: ["pagado"] }), "pagado");
  assertEquals(senalPago({ tags: ["PAGADO_QR"] }), "pagado");
  assertEquals(senalPago({ tags: ["CREDITO"] }), "credito");
  assertEquals(senalPago({ tags: [], pagoAnticipado: true }), "pagado");
  assertEquals(senalPago({ tags: ["PAGO_ANTICIPADO_COMPROBANTE"], financiero: "paid" }), "pagado");
  assertEquals(senalPago({ tags: ["PAGO_ANTICIPADO_COMPROBANTE"], financiero: "pending" }), null); // comprobante sin verificar
  assertEquals(senalPago({ tags: ["CONFIRMADO"], financiero: "paid" }), null); // contra entrega: Shopify pone paid al entregar
  assertEquals(senalPago({ tags: ["SALDO_PENDIENTE", "SALDO_52000"], pagoAnticipado: true }), "parcial");
  assertEquals(senalPago({ tags: null }), null);
});

Deno.test("caso: en camino con monto → en_camino; entregado con monto → cobrado; ₲0, devuelto o sin señal → nada", () => {
  assertEquals(casoPagadoCobro(F()), "en_camino");
  assertEquals(casoPagadoCobro(R({ categoria: "entregado", cobrado: 158000 })), "cobrado");
  assertEquals(casoPagadoCobro(R({ categoria: "entregado", importe: 158000, cobrado: 0 })), "cobrado"); // guía con monto
  assertEquals(casoPagadoCobro(F({ importe: 0, cobrado: 0 })), null); // pagó antes de la planilla: salió con ₲0
  assertEquals(casoPagadoCobro(F({ categoria: "devuelto" })), null);
  assertEquals(casoPagadoCobro(F({ categoria: "no_despachado" })), null);
  assertEquals(casoPagadoCobro(F({ senal: null })), null);
  // pago parcial: solo si la guía supera el saldo conocido
  assertEquals(casoPagadoCobro(F({ senal: "parcial", saldo: 52000, importe: 112000 })), "en_camino");
  assertEquals(casoPagadoCobro(F({ senal: "parcial", saldo: 52000, importe: 52000 })), null);
});

Deno.test("armarFilas: cruza entregas → venta (venta_id o n_referencia) → pedido de Shopify; solo Voltra desde la fecha", () => {
  const entregas = [
    { nro_guia_pap: "L-VT-9001", guia_transportadora: "77001", transportadora: "lucero", categoria: "entregado", rendido: true, importe: 158000, cobrado: 158000, fecha_entrega: "2026-11-05", ciudad: "Luque", n_referencia: "VT-9001", venta_id: "v1", created_at: "2026-11-04T18:00:00Z", tienda: "voltra" },
    { nro_guia_pap: "99887766", guia_transportadora: null, transportadora: "pap", categoria: "en_proceso", importe: 112000, cobrado: 0, fecha_entrega: null, ciudad: "Itá", n_referencia: null, venta_id: "v2", created_at: "2026-11-15T18:00:00Z", tienda: "voltra" },
    { nro_guia_pap: "L-VT-9003", guia_transportadora: null, transportadora: "lucero", categoria: "entregado", rendido: true, importe: 99000, cobrado: 99000, fecha_entrega: "2026-11-10", ciudad: "CDE", n_referencia: "VT-9003", venta_id: null, created_at: "2026-11-09T18:00:00Z", tienda: "voltra" },
    { nro_guia_pap: "L-VT-9004", guia_transportadora: "77004", transportadora: "lucero", categoria: "entregado", rendido: true, importe: 99000, cobrado: 99000, fecha_entrega: "2026-09-10", ciudad: "CDE", n_referencia: "VT-9004", venta_id: null, created_at: "2026-09-09T18:00:00Z", tienda: "voltra" },
    { nro_guia_pap: "L-VT-9005", guia_transportadora: "77005", transportadora: "lucero", categoria: "entregado", rendido: true, importe: 99000, cobrado: 99000, fecha_entrega: "2026-11-10", ciudad: "CDE", n_referencia: "VT-9005", venta_id: null, created_at: "2026-11-09T18:00:00Z", tienda: "fw" },
    { nro_guia_pap: "L-VT-9006", guia_transportadora: "77006", transportadora: "lucero", categoria: "entregado", rendido: true, importe: 99000, cobrado: 99000, fecha_entrega: "2026-11-10", ciudad: "CDE", n_referencia: "VT-9006", venta_id: "v6", created_at: "2026-11-09T18:00:00Z", tienda: "voltra" },
  ];
  const ventas = [
    { id: "v1", n_referencia: "VT-9001", pago_anticipado: false, deleted_at: null },
    { id: "v2", n_referencia: "VT-9002", pago_anticipado: true, deleted_at: null },
    { id: "v6", n_referencia: "VT-9006", pago_anticipado: true, deleted_at: "2026-11-11T00:00:00Z" }, // venta borrada
  ];
  const pedidos = [
    { nombre: "#9001", tags: ["CONFIRMADO", "PAGO_VERIFICADO", "PAGADO"], financiero: "paid" },
    { nombre: "#9002", tags: ["CONFIRMADO"], financiero: "pending" },
    { nombre: "#9003", tags: ["CONFIRMADO", "ENTREGADO"], financiero: "paid" }, // contra entrega normal
  ];
  const filas = armarFilas(entregas, ventas, pedidos, "2026-10-07");
  assertEquals(filas.map((f) => [f.ref, f.senal, f.guia]), [["VT-9001", "pagado", "77001"], ["VT-9002", "pagado", "99887766"], ["VT-9003", null, null]]);
});

Deno.test("textos: guía, courier, monto y texto listo para reenviar; sin datos del cliente", () => {
  const t = textoEnCamino(F());
  assertStringIncludes(t, "#9001");
  assertStringIncludes(t, "pedile a Lucero que la guía 77001 pase a ₲0");
  assertStringIncludes(t, "Reenviale esto a Lucero");
  assertStringIncludes(t, "ya está pagado por transferencia: entregar SIN COBRAR (Gs 0)");
  const c = textoCobrado(R({ categoria: "entregado", cobrado: 188000, fechaEntrega: "2026-11-06", courier: "pap", guia: "99887766" }));
  // 21-11: "Doble cobro: devolver ₲X al cliente" y dónde queda anotado.
  assertStringIncludes(c, "<b>Doble cobro</b> #9001: devolver ₲188.000 al cliente");
  assertStringIncludes(c, "Punto a Punto (guía 99887766) igual cobró ₲188.000 al entregar el 06/11/2026");
  assertStringIncludes(c, "Devoluciones por doble cobro");
  assert(!/Luque|Ana|0981/.test(c), c); // la ciudad solo va en el texto de en camino; nunca nombre ni teléfono
  const p = textoEnCamino(F({ senal: "parcial", saldo: 52000, importe: 112000 }));
  assertStringIncludes(p, "pago parcial");
  assertStringIncludes(p, "₲52.000");
  const r = textoResumenInicial([R({ categoria: "entregado", cobrado: 112000, fechaEntrega: "2026-10-19", ref: "VT-9010" }), R({ categoria: "entregado", cobrado: 153000, fechaEntrega: "2026-10-20", ref: "VT-9011" })]);
  assertStringIncludes(r, "2 pedidos");
  assertStringIncludes(r, "₲265.000");
  assertStringIncludes(r, "#9010");
  assertStringIncludes(r, "#9011");
});

Deno.test("config: sin fila = prendido desde 07-10 con resumen de +14 días; 'apagado' o activo:false lo apaga", () => {
  assertEquals(configPagadoCobro(null), { activo: true, desde: "2026-10-07", diasResumen: 14 });
  assertEquals(configPagadoCobro("apagado").activo, false);
  assertEquals(configPagadoCobro(JSON.stringify({ activo: false })).activo, false);
  assertEquals(configPagadoCobro(JSON.stringify({ desde: "2026-11-01", dias_resumen: 7 })), { activo: true, desde: "2026-11-01", diasResumen: 7 });
  assertEquals(configPagadoCobro("{basura").activo, true);
});

Deno.test("primera corrida: entregados de +14 días van en UN resumen; los recientes, uno por pedido; después, nada repetido", async () => {
  const filas = [
    R({ ref: "VT-9010", categoria: "entregado", cobrado: 112000, fechaEntrega: "2026-10-19" }),
    R({ ref: "VT-9011", categoria: "entregado", cobrado: 153000, fechaEntrega: "2026-10-20" }),
    R({ ref: "VT-9012", categoria: "entregado", cobrado: 158000, fechaEntrega: "2026-11-05" }), // 11 días: individual
    F({ ref: "VT-9013" }), // en camino: individual
    F({ ref: "VT-9014", importe: 0 }), // pagó antes: nada
  ];
  const { d, candados, telegram } = deps();
  const h = await procesarPagadosConCobro(filas, AHORA, CFG, d);
  assertEquals(telegram.length, 3);
  assertStringIncludes(telegram[0].t, "2 pedidos");
  assert(telegram.every((x) => x.tipo === "pagado_con_cobro"));
  assertStringIncludes(telegram[1].t, "#9012: devolver ₲158.000 al cliente");
  assertStringIncludes(telegram[2].t, "#9013 pagado: pedile a Lucero");
  assert(candados.has(CANDADO_BASE_PAGADO_COBRO));
  for (const r of ["VT-9010", "VT-9011", "VT-9012"]) assert(candados.has(claveCandadoPagadoCobro("cobrado", r)), r);
  assert(candados.has(claveCandadoPagadoCobro("en_camino", "VT-9013")));
  assertEquals(h.filter((x) => x.resultado === "resumen_inicial").length, 2);
  // segunda corrida: nada nuevo
  const h2 = await procesarPagadosConCobro(filas, AHORA, CFG, d);
  assertEquals(telegram.length, 3);
  assert(h2.every((x) => x.resultado === "ya_avisado"), JSON.stringify(h2));
  // el que estaba en camino se entrega y figura cobrado: segundo caso, un aviso más
  await procesarPagadosConCobro([R({ ref: "VT-9013", categoria: "entregado", cobrado: 158000, fechaEntrega: "2026-11-16" })], AHORA, CFG, d);
  assertEquals(telegram.length, 4);
  assertStringIncludes(telegram[3].t, "Doble cobro");
});

Deno.test("después de la primera corrida, un entregado viejo nuevo sale solo (no en resumen)", async () => {
  const { d, telegram } = deps({ base: true });
  await procesarPagadosConCobro([R({ ref: "VT-9020", categoria: "entregado", cobrado: 99000, fechaEntrega: "2026-10-01" })], AHORA, CFG, d);
  assertEquals(telegram.length, 1);
  assertStringIncludes(telegram[0].t, "#9020: devolver ₲99.000 al cliente");
});

Deno.test("en camino ya avisado al verificar el pago (pago_courier_no_cobrar): no se repite, queda el candado", async () => {
  const { d, candados, telegram } = deps({ base: true, avisadoAlVerificar: ["#9030"] });
  const h = await procesarPagadosConCobro([F({ ref: "VT-9030" })], AHORA, CFG, d);
  assertEquals(telegram.length, 0);
  assertEquals(h[0].resultado, "ya_avisado_al_verificar");
  assert(candados.has(claveCandadoPagadoCobro("en_camino", "VT-9030")));
});

Deno.test("apagado: no hace nada; simular: no toca candados ni Telegram", async () => {
  const filas = [F({ ref: "VT-9040" }), R({ ref: "VT-9041", categoria: "entregado", cobrado: 99000, fechaEntrega: "2026-10-01" })];
  const a = deps();
  assertEquals(await procesarPagadosConCobro(filas, AHORA, { ...CFG, activo: false }, a.d), []);
  assertEquals(a.telegram.length + a.candados.size, 0);
  const s = deps();
  const h = await procesarPagadosConCobro(filas, AHORA, CFG, s.d, true);
  assertEquals(s.telegram.length + s.candados.size, 0);
  assertEquals(h.map((x) => x.resultado), ["simulado", "resumen_inicial (simulado)"]);
});

Deno.test("Telegram caído: el resumen no toma candados (se reintenta en 10 min); el individual suelta el suyo", async () => {
  const filas = [R({ ref: "VT-9050", categoria: "entregado", cobrado: 99000, fechaEntrega: "2026-10-01" }), F({ ref: "VT-9051" })];
  const { d, candados, telegram } = deps({ falla: 6 });
  const h = await procesarPagadosConCobro(filas, AHORA, CFG, d);
  assertEquals(telegram.length, 0);
  assertEquals(candados.size, 0);
  assert(h.every((x) => x.resultado.startsWith("error")), JSON.stringify(h));
});

// 21-11 (caso #1248): cuánto se devuelve y el aviso repetido el día del reparto.
Deno.test("monto a devolver: lo cobrado; con pago parcial, lo cobrado de más sobre el saldo", async () => {
  const { montoADevolver } = await import("./pagados_con_cobro.ts");
  assertEquals(montoADevolver(R({ categoria: "entregado", cobrado: 158000 })), 158000);
  assertEquals(montoADevolver(R({ categoria: "entregado", cobrado: 112000, senal: "parcial", saldo: 52000 })), 60000);
  assertStringIncludes(textoCobrado(R({ categoria: "entregado", cobrado: 112000, senal: "parcial", saldo: 52000, fechaEntrega: "2026-11-12" })), "devolver ₲60.000 al cliente");
});

Deno.test("reparto: se repite el aviso UNA vez cuando la guía pasa a 'En camino' / 'Asignado a ruta'; no en la misma corrida del primero", async () => {
  const { enReparto } = await import("./pagados_con_cobro.ts");
  assert(enReparto("En camino") && enReparto("Asignado a ruta") && !enReparto("Aceptado") && !enReparto(null));
  const { d, telegram, candados } = deps({ base: true });
  // día 1: aceptado → primer aviso
  await procesarPagadosConCobro([F({ estadoCourier: "Aceptado" })], AHORA, CFG, d);
  assertEquals(telegram.length, 1);
  // día 2: sale a reparto → se repite
  await procesarPagadosConCobro([F({ estadoCourier: "En camino" })], AHORA, CFG, d);
  assertEquals(telegram.length, 2);
  assertStringIncludes(telegram[1].t, "ya está en camino al cliente con Lucero");
  assertStringIncludes(telegram[1].t, "entregar SIN COBRAR (Gs 0)");
  assert(candados.has(claveCandadoPagadoCobro("en_reparto", "VT-9001")));
  // sigue en camino al otro día: no se repite más
  await procesarPagadosConCobro([F({ estadoCourier: "En camino" })], AHORA, CFG, d);
  assertEquals(telegram.length, 2);
  // otro pedido que aparece directamente en reparto: un solo aviso (no dos seguidos)
  await procesarPagadosConCobro([F({ ref: "VT-9002", estadoCourier: "Asignado a ruta", courier: "pap" })], AHORA, CFG, d);
  assertEquals(telegram.length, 3);
  assert(candados.has(claveCandadoPagadoCobro("en_reparto", "VT-9002")));
});

// ── 02-12: sin rendir, "cobrado" de la planilla del courier no prueba cobro (#1335, #1330) ──
Deno.test("02-12: accion: rendido → devolver; pagó el día de la entrega o después → pedir ₲0; pagó antes → verificar", () => {
  assertEquals(accionCobrado({ courier: "lucero", rendido: true, fuentePlata: "rendicion_lucero", neto: 118000, pagadoEn: "2026-12-01T13:36:00Z", fechaEntrega: "2026-12-01" }), "devolver");
  assertEquals(accionCobrado({ rendido: false, pagadoEn: "2026-12-01T13:36:00Z", fechaEntrega: "2026-12-01" }), "pedir_cobrado_0");
  assertEquals(accionCobrado({ rendido: null, pagadoEn: "2026-12-02T02:30:00Z", fechaEntrega: "2026-12-01" }), "pedir_cobrado_0"); // 23:30 del 01-12 en PY
  assertEquals(accionCobrado({ rendido: false, pagadoEn: "2026-11-28T15:00:00Z", fechaEntrega: "2026-12-01" }), "verificar");
  assertEquals(accionCobrado({ rendido: false, pagadoEn: null, fechaEntrega: "2026-12-01" }), "verificar");
});
Deno.test("02-12: textos sin rendir: 'pedir a Lucero la guía en ₲0' o 'posible doble cobro', nunca 'devolver'", () => {
  const cero = textoCobrado(F({ categoria: "entregado", cobrado: 112000, fechaEntrega: "2026-12-01", pagadoEn: "2026-12-01T13:36:00Z" }));
  assertStringIncludes(cero, "pase la guía a ₲0");
  assert(!/devolver ₲/.test(cero));
  const ver = textoCobrado(F({ categoria: "entregado", cobrado: 112000, fechaEntrega: "2026-12-01", pagadoEn: "2026-11-28T15:00:00Z" }));
  assertStringIncludes(ver, "Posible doble cobro");
  assert(!/devolver ₲/.test(ver));
});
Deno.test("02-12: marcado 'no fue doble cobro' no avisa; sin rendir avisa una vez y al rendirse sale el 'devolver'", async () => {
  assertEquals(casoPagadoCobro(F({ categoria: "entregado", cobrado: 112000, descartado: true })), null);
  const { d, telegram } = deps({ base: true });
  const sinRendir = F({ ref: "VT-9050", categoria: "entregado", cobrado: 112000, fechaEntrega: "2026-11-30", pagadoEn: "2026-11-25T15:00:00Z" });
  await procesarPagadosConCobro([sinRendir], AHORA, CFG, d);
  await procesarPagadosConCobro([sinRendir], AHORA, CFG, d);
  assertEquals(telegram.length, 1);
  assertStringIncludes(telegram[0].t, "Posible doble cobro");
  await procesarPagadosConCobro([{ ...sinRendir, rendido: true, fuentePlata: "rendicion_lucero", neto: 82000 }], AHORA, CFG, d);
  assertEquals(telegram.length, 2);
  assertStringIncludes(telegram[1].t, "devolver ₲112.000");
});
Deno.test("02-12: armarFilas lleva rendido, pagado_en y la marca de descartado", () => {
  const [f] = armarFilas(
    [{ nro_guia_pap: "L-VT-9060", guia_transportadora: "1", transportadora: "lucero", categoria: "entregado", importe: 112000, cobrado: 112000, fecha_entrega: "2026-12-01", ciudad: "X", n_referencia: "VT-9060", venta_id: null, created_at: "2026-11-30T10:00:00Z", tienda: "voltra", rendido: false }],
    [{ id: "v1", n_referencia: "VT-9060", pago_anticipado: false, deleted_at: null }],
    [{ nombre: "#9060", tags: ["PAGO_VERIFICADO"], financiero: "pending", pagado_en: "2026-12-01T13:00:00Z" }],
    "2026-11-01", new Set(["VT-9060"]),
  );
  assertEquals([f.rendido, f.pagadoEn, f.descartado], [false, "2026-12-01T13:00:00Z", true]);
});

// ── 18-12: "Devolver" solo con la rendición real (Enrique: "siempre marca doble cobro y le escribimos al cliente y dice que
// no es así"). Los 8 casos del 18-12 con pedidos DEMO y las mismas cifras de la base (sin clientes reales). ──
Deno.test("18-12: los 8 casos: devolver solo con rendición real; neto ≤ 0 sale solo; export/gestión nunca devuelve", () => {
  const E = (o: Partial<FilaPagadoCobro>) => F({ categoria: "entregado", ...o });
  const casos: [string, FilaPagadoCobro, string, string | null][] = [
    // Lucero, planilla de rendición con depósito > 0 → cobró: devolver
    ["#1328", E({ ref: "VT-9501", cobrado: 158000, rendido: true, fuentePlata: "rendicion_lucero", neto: 118000, fechaEntrega: "2026-12-10" }), "devolver", "cobrado"],
    ["#1368", E({ ref: "VT-9502", cobrado: 158000, rendido: true, fuentePlata: "rendicion_lucero", neto: 133000, fechaEntrega: "2026-12-11" }), "devolver", "cobrado"],
    // Lucero, planilla de rendición que solo descontó el flete → no cobró: sale solo, sin aviso
    ["#1330", E({ ref: "VT-9503", cobrado: 129000, rendido: true, fuentePlata: "rendicion_lucero", neto: -30000, fechaEntrega: "2026-12-01" }), "no_doble_cobro", null],
    ["#1335", E({ ref: "VT-9504", cobrado: 112000, rendido: true, fuentePlata: "rendicion_lucero", neto: -35000, fechaEntrega: "2026-12-02" }), "no_doble_cobro", null],
    // "Rendido" + neto calculado por el EXPORT de Lucero: no prueba cobro → verificar / pedir ₲0
    ["#1383", E({ ref: "VT-9505", cobrado: 198000, rendido: true, fuentePlata: "export_lucero", neto: 158000, fechaEntrega: "2026-12-14", pagadoEn: "2026-12-10T15:00:00Z" }), "verificar", "cobrado"],
    ["#1387", E({ ref: "VT-9506", cobrado: 158000, rendido: true, fuentePlata: "export_lucero", neto: 123000, fechaEntrega: "2026-12-15", pagadoEn: "2026-12-15T18:00:00Z" }), "pedir_cobrado_0", "cobrado"],
    ["#1391", E({ ref: "VT-9507", cobrado: 112000, rendido: false, fuentePlata: "export_lucero", neto: null, fechaEntrega: "2026-12-16", pagadoEn: "2026-12-16T20:00:00Z" }), "pedir_cobrado_0", "cobrado"],
    // PaP sin archivo de rendición (solo el reporte de gestión) → verificar
    ["#1342", E({ ref: "VT-9508", courier: "pap", cobrado: 158000, rendido: false, fuentePlata: "excel_pap", fechaEntrega: "2026-12-12", pagadoEn: "2026-12-09T15:00:00Z" }), "verificar", "cobrado"],
  ];
  for (const [nombre, f, accion, caso] of casos) {
    assertEquals(accionCobrado(f), accion, `${nombre}: acción`);
    assertEquals(casoPagadoCobro(f), caso, `${nombre}: aviso`);
    if (accion !== "devolver" && caso) assert(!/devolver ₲/.test(textoCobrado(f)), `${nombre}: el aviso no dice "devolver"`);
  }
  assertStringIncludes(textoCobrado(casos[0][1]), "devolver ₲158.000");
  assertStringIncludes(textoCobrado(casos[4][1]), "no hay rendición de Lucero que confirme");
});
Deno.test("18-12: PaP: archivo de rendición en efectivo → devolver; transferencia → no fue; 'Rendido Tesorero' solo → verificar", () => {
  const P = (o: Partial<FilaPagadoCobro>) => F({ categoria: "entregado", courier: "pap", cobrado: 158000, fechaEntrega: "2026-12-12", ...o });
  assertEquals(accionCobrado(P({ rendido: true, cobroEfectivo: 158000 })), "devolver");
  assertEquals(accionCobrado(P({ rendido: true, cobroEfectivo: 0 })), "no_doble_cobro");
  assertEquals(casoPagadoCobro(P({ rendido: true, cobroEfectivo: 0 })), null);
  assertEquals(accionCobrado(P({ rendido: true, fuentePlata: "excel_pap" })), "verificar");
});
Deno.test("18-12: pago parcial: cobró de más solo si lo cobrado supera el saldo", () => {
  const base = { courier: "lucero", rendido: true, fuentePlata: "rendicion_lucero", senal: "parcial" as const, saldo: 60000, costoEnvio: 30000 };
  assertEquals(rendicionDice({ ...base, neto: 30000 }), "no_cobro"); // cobró 60.000 = el saldo
  assertEquals(rendicionDice({ ...base, neto: 128000 }), "cobro"); // cobró 158.000 > saldo
  assertEquals(rendicionDice({ ...base, courier: "pap", fuentePlata: null, cobroEfectivo: 60000 }), "no_cobro");
  assertEquals(rendicionDice({ ...base, courier: "pap", fuentePlata: null, cobroEfectivo: 158000 }), "cobro");
  // Sin dato real: null (nunca "cobro").
  assertEquals(rendicionDice({ courier: "lucero", rendido: true, fuentePlata: "export_lucero", neto: 128000 }), null);
  assertEquals(rendicionDice({ courier: "lucero", rendido: true, fuentePlata: "rendicion_lucero", neto: null }), null);
  assertEquals(rendicionDice({ courier: "otro", rendido: true, fuentePlata: "rendicion_lucero", neto: 100000 }), null);
});
Deno.test("18-12: armarFilas lleva fuente de la plata, neto, flete y cobro en efectivo de PaP", () => {
  const [f] = armarFilas(
    [{ nro_guia_pap: "L-VT-9510", guia_transportadora: "1", transportadora: "lucero", categoria: "entregado", importe: 158000, cobrado: 158000, fecha_entrega: "2026-12-10", ciudad: "X", n_referencia: "VT-9510", venta_id: null, created_at: "2026-12-09T10:00:00Z", tienda: "voltra", rendido: true, fuente_plata: "rendicion_lucero", neto_depositado: "118000", costo_envio: 40000, cobro_efectivo_rendicion: null }],
    [{ id: "v1", n_referencia: "VT-9510", pago_anticipado: true, deleted_at: null }],
    [{ nombre: "#9510", tags: ["PAGADO"], financiero: "paid", pagado_en: "2026-12-08T13:00:00Z" }],
    "2026-11-01",
  );
  assertEquals([f.fuentePlata, f.neto, f.costoEnvio, f.cobroEfectivo, accionCobrado(f)], ["rendicion_lucero", 118000, 40000, null, "devolver"]);
});

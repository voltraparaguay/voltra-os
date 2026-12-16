// 16-12 · Comprobante avisado sin resolver (caso #1342): qué hace en cada situación. Datos inventados.
import { assert, assertEquals } from "@std/assert";
import { accionesComprobante, claveReaviso, configComprobante, type FilaComprobante, textoReaviso } from "./comprobante_sin_verificar.ts";

const base: FilaComprobante = {
  orderId: "9000000000001", nombre: "#9001", avisadoEn: "2026-12-02T12:10:00Z", total: 158000, pagado: false, cerrado: false,
  entregado: false, tieneTag: false, reavisos: 0, reavisadoHoy: false, storagePath: "demo/comprobante.pdf", mime: "application/pdf",
  guia: { courier: "pap", importe: 158000, estado: "Asignado a ruta" },
};
const A_LAS = (hhmmPy: string) => new Date(`2026-12-16T${hhmmPy}:00-03:00`);

Deno.test("avisado hace más de 24 h, sin pagar, en horario → etiqueta + re-aviso", () => {
  assertEquals(accionesComprobante(base, A_LAS("10:00")), ["poner_tag", "reavisar"]);
});
Deno.test("menos de 24 h desde el aviso → nada", () => {
  assertEquals(accionesComprobante({ ...base, avisadoEn: "2026-12-15T15:00:00Z" }, A_LAS("10:00")), []);
});
Deno.test("de noche: etiqueta sí, re-aviso no (sale a las 8)", () => {
  assertEquals(accionesComprobante(base, A_LAS("22:30")), ["poner_tag"]);
  assertEquals(accionesComprobante(base, A_LAS("07:50")), ["poner_tag"]);
  assertEquals(accionesComprobante(base, A_LAS("08:00")), ["poner_tag", "reavisar"]);
});
Deno.test("1 re-aviso por día y máximo 3", () => {
  assertEquals(accionesComprobante({ ...base, tieneTag: true, reavisos: 1, reavisadoHoy: true }, A_LAS("10:00")), []);
  assertEquals(accionesComprobante({ ...base, tieneTag: true, reavisos: 2 }, A_LAS("10:00")), ["reavisar"]);
  assertEquals(accionesComprobante({ ...base, tieneTag: true, reavisos: 3 }, A_LAS("10:00")), []);
});
Deno.test("pagado, cancelado o no entregado → se saca la etiqueta (si la tiene) y no se avisa", () => {
  assertEquals(accionesComprobante({ ...base, pagado: true, tieneTag: true }, A_LAS("10:00")), ["quitar_tag"]);
  assertEquals(accionesComprobante({ ...base, cerrado: true, tieneTag: true }, A_LAS("10:00")), ["quitar_tag"]);
  assertEquals(accionesComprobante({ ...base, pagado: true }, A_LAS("10:00")), []);
});
Deno.test("etiqueta sin aviso en la ventana (puesta a mano o vieja) → no se toca mientras no esté pagado", () => {
  assertEquals(accionesComprobante({ ...base, avisadoEn: null, tieneTag: true }, A_LAS("10:00")), []);
});
Deno.test("texto: guía en camino vs ya entregado; botón y monto", () => {
  const t = textoReaviso(base, 1);
  assert(t.includes("re-aviso 1 de 3"));
  assert(t.includes("La guía de PaP (Asignado a ruta) va a cobrar Gs 158.000"));
  assert(t.includes("aviso del 02-12"));
  const e = textoReaviso({ ...base, entregado: true }, 2);
  assert(e.includes("se cobró dos veces"));
  assert(!textoReaviso({ ...base, guia: null }, 1).includes("guía"));
});
Deno.test("clave del candado por día de Paraguay e interruptor", () => {
  assertEquals(claveReaviso("9000000000001", new Date("2026-12-17T02:30:00Z")), "auto_comprobante_reaviso:9000000000001:2026-12-16");
  assertEquals(configComprobante(null).activo, true);
  assertEquals(configComprobante("apagado").activo, false);
  assertEquals(configComprobante('{"activo": false}').activo, false);
  assertEquals(configComprobante({ activo: true }).activo, true);
});

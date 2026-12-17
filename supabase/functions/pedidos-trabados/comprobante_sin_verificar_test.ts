// 16-12 · Comprobante del cliente sin resolver (caso #1342): qué hace en cada situación. Datos inventados.
import { assert, assertEquals } from "@std/assert";
import { accionesComprobante, claveReaviso, configComprobante, type FilaComprobante, textoReaviso } from "./comprobante_sin_verificar.ts";

const base: FilaComprobante = {
  orderId: "9000000000001", nombre: "#9001", comprobanteEn: "2026-12-02T12:10:00Z", total: 158000, resuelto: false,
  tieneTag: false, reavisos: 0, reavisadoHoy: false, storagePath: "demo/comprobante.pdf", mime: "application/pdf",
  guia: { courier: "pap", importe: 158000, estado: "Asignado a ruta" },
};
const A_LAS = (hhmmPy: string) => new Date(`2026-12-16T${hhmmPy}:00-03:00`);

Deno.test("minuto 0: comprobante recién llegado → etiqueta ya, re-aviso todavía no", () => {
  assertEquals(accionesComprobante({ ...base, comprobanteEn: "2026-12-16T12:59:00Z", guia: null }, A_LAS("10:00")), ["poner_tag"]);
  assertEquals(accionesComprobante({ ...base, comprobanteEn: "2026-12-16T12:59:00Z", tieneTag: true }, A_LAS("10:00")), []);
});
Deno.test("más de 24 h sin resolver, en horario → etiqueta + re-aviso", () => {
  assertEquals(accionesComprobante(base, A_LAS("10:00")), ["poner_tag", "reavisar"]);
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
Deno.test("resuelto (Recibido, No entró, cancelado, entregado) → se saca la etiqueta si la tiene; nunca avisa", () => {
  const r = { ...base, resuelto: true, comprobanteEn: null };
  assertEquals(accionesComprobante({ ...r, tieneTag: true }, A_LAS("10:00")), ["quitar_tag"]);
  assertEquals(accionesComprobante(r, A_LAS("10:00")), []);
});
Deno.test("texto: guía cargada con monto vs sin guía; los dos botones explicados", () => {
  const t = textoReaviso(base, 1);
  assert(t.includes("re-aviso 1 de 3"));
  assert(t.includes("La guía de PaP (Asignado a ruta) ya está cargada cobrando Gs 158.000"));
  assert(t.includes("comprobante el 02-12"));
  assert(t.includes("No entró · cobrar total"));
  const sin = textoReaviso({ ...base, guia: null }, 1);
  assert(sin.includes("no sale en la lista de despacho"));
  assert(!sin.includes("La guía de"));
});
Deno.test("clave del candado por día de Paraguay e interruptor", () => {
  assertEquals(claveReaviso("9000000000001", new Date("2026-12-17T02:30:00Z")), "auto_comprobante_reaviso:9000000000001:2026-12-16");
  assertEquals(configComprobante(null).activo, true);
  assertEquals(configComprobante("apagado").activo, false);
  assertEquals(configComprobante('{"activo": false}').activo, false);
  assertEquals(configComprobante({ activo: true }).activo, true);
});

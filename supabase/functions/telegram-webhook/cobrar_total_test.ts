// 16-12 · Botón "No entró · cobrar total". Datos inventados (pedido #9001, id 9000000000001).
import { assert, assertEquals } from "@std/assert";
import { claveCobrarTotal, procesarCobrarTotal } from "./cobrar_total.ts";
import type { Dependencias, PedidoContexto, TgCallbackQuery } from "./procesar.ts";

function fake(pedido: Partial<PedidoContexto> | null) {
  const log: string[] = [];
  const eventos = new Set<string>();
  const d = {
    ahora: () => new Date("2026-12-16T15:00:00Z"),
    obtenerPedido: async () => (pedido ? { shopify_order_id: 9000000000001, nombre: "#9001", estado_confirmacion: "confirmado", estado_envio: null, cliente: null, conversacion: null, tags: [], raw: {}, ...pedido } : null),
    liberarAccion: async (c: string) => { eventos.delete(c); log.push(`liberar ${c}`); },
    reclamarAccion: async (c: string) => { if (eventos.has(c)) return false; eventos.add(c); log.push(`reclamar ${c}`); return true; },
    responderCallback: async (_id: string, t: string) => { log.push(`responder ${t}`); },
    marcarEventoProcesado: async (_id: string, e?: string) => { log.push(`procesado ${e ?? "ok"}`); },
    editarMensaje: async (_c: number, _m: number, html: string, b: unknown[]) => { log.push(`editar ${b.length} ${html}`); },
    editarLeyenda: async (_c: number, _m: number, html: string, b: unknown[]) => { log.push(`leyenda ${b.length} ${html}`); },
  } as unknown as Dependencias;
  return { d, log, eventos };
}
const cq = (conArchivo: boolean): TgCallbackQuery => ({
  id: "cb1", from: { id: 1 }, data: "cobrar_total:9000000000001",
  message: { message_id: 5, date: 1, chat: { id: 1 }, ...(conArchivo ? { caption: "💸 #9001 · comprobante sin verificar" } : { text: "#9001 frenado" }) },
} as unknown as TgCallbackQuery);

Deno.test("sin pagar → anota la decisión, saca los botones y deja constancia en la leyenda", async () => {
  const { d, log, eventos } = fake({});
  const r = await procesarCobrarTotal(cq(true), "ev1", d);
  assertEquals(r.resultado, "hecho");
  assert(eventos.has(claveCobrarTotal("9000000000001")));
  assert(log.some((l) => l.startsWith("leyenda 0 ") && l.includes("No entró: el courier cobra el total")));
  assert(log.includes("responder Listo: #9001 cobra el total."));
});
Deno.test("mensaje de texto (sin archivo) → edita el texto", async () => {
  const { d, log } = fake({});
  await procesarCobrarTotal(cq(false), "ev1", d);
  assert(log.some((l) => l.startsWith("editar 0 ")));
});
Deno.test("tocarlo dos veces renueva la decisión (no queda 'ya hecho')", async () => {
  const { d, log } = fake({});
  await procesarCobrarTotal(cq(true), "ev1", d);
  const r = await procesarCobrarTotal(cq(true), "ev2", d);
  assertEquals(r.resultado, "hecho");
  assertEquals(log.filter((l) => l.startsWith("reclamar")).length, 2);
});
Deno.test("ya pagado (Recibido antes) → no anota nada", async () => {
  const { d, eventos, log } = fake({ tags: ["PAGADO", "PAGO_VERIFICADO"] });
  const r = await procesarCobrarTotal(cq(true), "ev1", d);
  assertEquals(r.resultado, "ya_pagado");
  assertEquals(eventos.size, 0);
  assert(log.includes("responder Ya figura pagado: no cambié nada."));
});
Deno.test("pedido inexistente → error, sin anotar", async () => {
  const { d, eventos } = fake(null);
  const r = await procesarCobrarTotal(cq(true), "ev1", d);
  assertEquals(r.resultado, "error");
  assertEquals(eventos.size, 0);
});

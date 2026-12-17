// 16-12 · marcarComprobantesSinResolver: agrega la etiqueta en memoria a lo que trae la base (datos inventados).
import { assertEquals } from "@std/assert";
import { marcarComprobantesSinResolver, type FilaPedido } from "./carga.ts";

const fila = (id: number, tags: unknown) => ({ shopify_order_id: id, nombre: `#${id}`, estado_envio: null, es_borrador: false, creado_en: "2026-12-16T12:00:00Z", raw: { tags } }) as unknown as FilaPedido;

Deno.test("marca solo los que trae la base, sin duplicar la etiqueta", async () => {
  const fs = [fila(1, "CONFIRMADO"), fila(2, "CONFIRMADO, COMPROBANTE_SIN_VERIFICAR"), fila(3, "CONFIRMADO"), fila(4, ["CONFIRMADO"])];
  const ids = await marcarComprobantesSinResolver(fs, async () => [{ shopify_order_id: "1" }, { shopify_order_id: 2 }, { shopify_order_id: "4" }]);
  assertEquals(ids, ["1", "2", "4"]);
  assertEquals(fs[0].raw?.tags, "CONFIRMADO, COMPROBANTE_SIN_VERIFICAR");
  assertEquals(fs[1].raw?.tags, "CONFIRMADO, COMPROBANTE_SIN_VERIFICAR");
  assertEquals(fs[2].raw?.tags, "CONFIRMADO");
  assertEquals(fs[3].raw?.tags, "CONFIRMADO, COMPROBANTE_SIN_VERIFICAR");
});
Deno.test("si la base falla, no marca nada ni corta la lista", async () => {
  const fs = [fila(1, "CONFIRMADO")];
  assertEquals(await marcarComprobantesSinResolver(fs, async () => { throw new Error("caída"); }), []);
  assertEquals(fs[0].raw?.tags, "CONFIRMADO");
});

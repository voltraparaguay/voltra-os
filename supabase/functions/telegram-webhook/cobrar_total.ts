// telegram-webhook · botón "No entró · cobrar total" (cobrar_total:<shopify_order_id>), 16-12-2026 (encargo de
// administración, caso #1342). Es la otra mitad de "Recibido": Enrique miró el banco y la transferencia NO entró.
// Qué hace: deja la decisión en eventos_crudos (fuente telegram, id_externo accion:cobrar_total:<id>, con la hora de
// ahora). comprobantes_sin_resolver() deja de traer el pedido (salvo que después llegue otro comprobante), así la lista
// de despacho y Despacho lo largan cobrando el total y pedidos-trabados saca la etiqueta COMPROBANTE_SIN_VERIFICAR.
// No toca Shopify, ni montos, ni guías, ni le escribe al cliente. Si el pedido ya figura pagado, no hace nada.
// Tocarlo otra vez renueva la hora (sirve si llegó un comprobante nuevo después de la primera decisión).
import { LIMITE_LEYENDA_TELEGRAM, LIMITE_TEXTO_TELEGRAM, textoConDecision } from "../_shared/telegram_formato.ts";
import { pedidoPagado } from "../_shared/pago_anticipado.ts";
import { esMensajeConArchivo, type Dependencias, type TgCallbackQuery } from "./procesar.ts";

export const RE_COBRAR_TOTAL = /^cobrar_total:(\d{1,19})$/;
export const claveCobrarTotal = (id: string) => `accion:cobrar_total:${id}`;
export const DECISION_COBRAR_TOTAL = "No entró: el courier cobra el total";

export type ResultadoCobrarTotal =
  | { tipo: "cobrar_total"; id: string; resultado: "hecho" | "ya_pagado" | "error"; error?: string };

export async function procesarCobrarTotal(cq: TgCallbackQuery, idEvento: string, deps: Dependencias): Promise<ResultadoCobrarTotal> {
  const id = (cq.data ?? "").match(RE_COBRAR_TOTAL)?.[1] ?? "";
  const ahora = deps.ahora();
  const terminar = async (r: ResultadoCobrarTotal, aviso: string) => {
    await deps.responderCallback(cq.id, aviso);
    await deps.marcarEventoProcesado(idEvento, r.resultado === "error" ? r.error : undefined);
    return r;
  };
  try {
    const pedido = await deps.obtenerPedido(Number(id));
    if (!pedido) return terminar({ tipo: "cobrar_total", id, resultado: "error", error: "no encontré el pedido en Voltra OS" }, "No se pudo: no encontré el pedido.");
    if (pedidoPagado({ tags: pedido.tags ?? [], raw: pedido.raw })) {
      return terminar({ tipo: "cobrar_total", id, resultado: "ya_pagado" }, "Ya figura pagado: no cambié nada.");
    }
    // Renovar la hora de la decisión: se borra la anterior (si había) y se vuelve a anotar.
    await deps.liberarAccion(claveCobrarTotal(id));
    const ok = await deps.reclamarAccion(claveCobrarTotal(id), {
      tipo: "decision_cobrar_total", shopify_order_id: id, decidido_en: ahora.toISOString(), origen: "telegram",
    });
    if (!ok) throw new Error("no se pudo anotar la decisión");
    if (cq.message && cq.message.date !== 0) {
      const nota = [`${pedido.nombre ?? `#${id}`} sale en la lista de despacho cobrando el total.`];
      if (esMensajeConArchivo(cq.message) && deps.editarLeyenda) {
        await deps.editarLeyenda(cq.message.chat.id, cq.message.message_id,
          textoConDecision(cq.message.caption ?? "", DECISION_COBRAR_TOTAL, nota, ahora, LIMITE_LEYENDA_TELEGRAM), []);
      } else {
        await deps.editarMensaje(cq.message.chat.id, cq.message.message_id,
          textoConDecision(cq.message.text ?? cq.message.caption ?? "", DECISION_COBRAR_TOTAL, nota, ahora, LIMITE_TEXTO_TELEGRAM), []);
      }
    }
    return terminar({ tipo: "cobrar_total", id, resultado: "hecho" }, `Listo: ${pedido.nombre ?? `#${id}`} cobra el total.`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return terminar({ tipo: "cobrar_total", id, resultado: "error", error: msg }, `No se pudo: ${msg}`);
  }
}

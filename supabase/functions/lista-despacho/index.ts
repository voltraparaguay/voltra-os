// lista-despacho · Edge Function (solo service role). 27-10-2026.
// Cron L-V 12:30 PY (15:30 UTC, migración 20261027000001): UN mensaje a Enrique con lo confirmado y despachable,
// agrupado por courier, con la nota de armado. Sin pedidos, no manda nada. Una vez por día (telegram_enviados).
// Interruptor: config.lista_despacho {"activo": true|false}. Body {prueba:true}: arma el texto con los pedidos reales y NO lo manda.
import { conServiceRole } from "../_shared/auth_servicio.ts";
import { db } from "../_shared/db.ts";
import { avisar } from "../_shared/telegram.ts";
import { type PedidoLista, textoDecisionComprobante, textoLista } from "./logica.ts";
// 05-11: la carga vive en carga.ts (la usa también seguimiento-chat/pedidos_48h: mismo motivo que la lista).
import { cargarListaDespacho } from "./carga.ts";
// 21-12: días sin despacho (Enrique no está; calendario CIERRES de plazo_zona, el mismo del vendedor).
import { hoySinDespacho, proximoDespacho } from "../_shared/cierre_despacho.ts";

async function activa(): Promise<boolean> {
  const { data } = await db().from("config").select("valor").eq("clave", "lista_despacho").maybeSingle();
  try { return JSON.parse(String(data?.valor ?? "{}"))?.activo === true; } catch { return false; }
}

Deno.serve(conServiceRole(async (req: Request) => {
  try {
    const b = await req.json().catch(() => ({})) as { prueba?: boolean };
    const prueba = b.prueba === true;
    if (!prueba && !(await activa())) return Response.json({ ok: true, omitido: "apagada" });
    const ahora = new Date();
    // 21-12: en un cierre o feriado no sale nada al courier → no se manda la lista. Lo confirmado se acumula (la carga mira
    // 30 días hacia atrás) y sale entero en la lista del día que vuelve el despacho (ej. lun 04-01).
    if (!prueba && hoySinDespacho(ahora)) return Response.json({ ok: true, omitido: "cierre", vuelve: proximoDespacho(ahora) });
    const { lista } = await cargarListaDespacho(ahora);
    const texto = textoLista(lista, ahora, prueba);
    const resumen = { despachar: [...lista.porCourier.values()].reduce((s, l) => s + l.length, 0), retiros: lista.retiros.length, no_despachar: lista.noDespachar.length, sin_confirmar: lista.sinConfirmar };
    if (prueba || !texto) {
      const frenados = lista.noDespachar.filter((x) => x.clave === "comprobante").map((x) => ({ pedido: x.p.nombre, texto: textoDecisionComprobante(x.p) }));
      return Response.json({ ok: true, prueba, enviado: false, ...resumen, texto, comprobantes: frenados });
    }
    const hoy = new Date(ahora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
    const r = await avisar(texto, undefined, { tipo: "lista_despacho", destino: "enrique", unaVezPorDia: true, clave: hoy });
    // 16-12 (#1342): por cada pedido frenado por comprobante sin resolver, un mensaje con los dos botones (Enrique decide).
    const decisiones = r.ok ? await avisarComprobantes(lista.noDespachar.filter((x) => x.clave === "comprobante").map((x) => x.p), hoy) : [];
    console.log("lista-despacho", JSON.stringify({ hoy, ...resumen, ok: r.ok, decisiones }));
    return Response.json({ ok: r.ok, enviado: r.ok, ...resumen, error: r.error, texto, decisiones });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("lista-despacho:", msg);
    await avisar(`<b>Lista de despacho: falló</b>\n${msg.replace(/[<>&]/g, " ").slice(0, 400)}`, undefined, { tipo: "lista_despacho_error", destino: "enrique", unaVezPorDia: true, clave: "corrida" }).catch(() => {});
    return Response.json({ ok: false, error: msg }, { status: 500 });
  }
}));

async function avisarComprobantes(ps: PedidoLista[], hoy: string) {
  const out: Array<{ pedido: string; ok: boolean; error?: string }> = [];
  for (const p of ps) {
    if (!p.id) continue;
    const botones = [[{ texto: "Recibido", callback: `pagado:${p.id}` }], [{ texto: "No entró · cobrar total", callback: `cobrar_total:${p.id}` }]];
    const r = await avisar(textoDecisionComprobante(p), botones, { tipo: "comprobante_sin_verificar", destino: "enrique", pedido: p.nombre, unaVezPorDia: true, clave: `lista:${p.id}:${hoy}` })
      .catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    out.push({ pedido: p.nombre, ok: r.ok, ...(r.ok ? {} : { error: r.error }) });
  }
  return out;
}

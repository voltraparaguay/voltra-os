// pedidos-trabados · I/O de comprobante_sin_verificar.ts (16-12-2026). Lee los avisos de comprobante que quedaron
// "avisado" (wa_mensajes, 30 días) y los pedidos con la etiqueta; pone o saca la etiqueta y manda el re-aviso con el
// comprobante (Storage wa-media) y el botón "Recibido". No toca wa_mensajes ni marca nada pagado.
import { db } from "../_shared/db.ts";
import { avisar, avisarConArchivo, type OpcionesAviso } from "../_shared/telegram.ts";
import { pedidoPagado } from "../_shared/pago_anticipado.ts";
import { etiqueta, tomarCandado } from "./io.ts";
import {
  accionesComprobante, CLAVE_CFG_COMPROBANTE, claveReaviso, configComprobante, type FilaComprobante, prefijoReaviso,
  TAG_COMPROBANTE_SIN_VERIFICAR, textoReaviso,
} from "./comprobante_sin_verificar.ts";

type Obj = Record<string, unknown>;
const txt = (x: unknown) => (typeof x === "string" ? x : x == null ? "" : String(x));
const ESTADOS_CERRADOS = ["NO_ENTREGADO", "CANCELADO"];
const ESTADOS_ENTREGADOS = ["ENTREGADO", "RENDIDO"];

export async function leerFilasComprobante(ahora: Date): Promise<FilaComprobante[]> {
  const s = db();
  const desde = new Date(ahora.getTime() - 30 * 86_400_000).toISOString();
  const { data: ms, error } = await s.from("wa_mensajes").select("creado_en,contenido")
    .eq("contenido->aviso_comprobante_resuelto->>estado", "avisado").gte("creado_en", desde).limit(200);
  if (error) throw new Error(`wa_mensajes: ${error.message}`);
  // Un pedido puede tener varios comprobantes: vale el primer aviso.
  const avisos = new Map<string, { en: string; path: string | null; mime: string | null }>();
  for (const m of (ms ?? []) as Array<{ contenido: Obj }>) {
    const p = (m.contenido.aviso_comprobante_pendiente ?? {}) as Obj, r = (m.contenido.aviso_comprobante_resuelto ?? {}) as Obj;
    const id = txt(p.pedido).trim(), en = txt(r.en);
    if (!/^\d{1,19}$/.test(id) || Number.isNaN(Date.parse(en))) continue;
    const previo = avisos.get(id);
    if (previo && Date.parse(previo.en) <= Date.parse(en)) continue;
    avisos.set(id, { en, path: typeof m.contenido.storage_path === "string" ? m.contenido.storage_path : null, mime: txt(p.mime) || null });
  }
  const { data: conTag, error: e2 } = await s.from("shopify_pedidos").select("shopify_order_id").contains("tags", [TAG_COMPROBANTE_SIN_VERIFICAR]);
  if (e2) throw new Error(`shopify_pedidos (etiqueta): ${e2.message}`);
  const ids = [...new Set([...avisos.keys(), ...((conTag ?? []) as Obj[]).map((x) => txt(x.shopify_order_id))])];
  if (!ids.length) return [];
  const { data: ps, error: e3 } = await s.from("shopify_pedidos")
    .select("shopify_order_id,nombre,total,tags,estado_envio,raw->>financial_status,raw->>cancelled_at").in("shopify_order_id", ids);
  if (e3) throw new Error(`shopify_pedidos: ${e3.message}`);
  const { data: pv } = await s.from("pagos_verificados").select("shopify_order_id").in("shopify_order_id", ids);
  const verificados = new Set(((pv ?? []) as Obj[]).map((x) => txt(x.shopify_order_id)));
  const filas: FilaComprobante[] = [];
  for (const p of (ps ?? []) as Obj[]) {
    const id = txt(p.shopify_order_id), nombre = txt(p.nombre), av = avisos.get(id) ?? null;
    const tags = Array.isArray(p.tags) ? (p.tags as string[]) : [];
    const estado = txt(p.estado_envio).toUpperCase();
    const ref = `VT-${nombre.replace(/\D/g, "")}`;
    const { data: es } = await s.from("entregas").select("transportadora,importe,estado_pap,created_at")
      .eq("tienda", "voltra").eq("n_referencia", ref).order("created_at", { ascending: false }).limit(1);
    const e = ((es ?? []) as Obj[])[0];
    const { data: cs } = await s.from("eventos_crudos").select("id_externo").eq("fuente", "shopify").like("id_externo", `${prefijoReaviso(id)}%`);
    const reavisos = (cs ?? []) as Obj[];
    filas.push({
      orderId: id, nombre: nombre || `#${id}`, avisadoEn: av?.en ?? null, total: Number(p.total ?? 0),
      pagado: pedidoPagado({ tags, raw: { financial_status: p.financial_status } }) || verificados.has(id),
      cerrado: !!txt(p.cancelled_at) || ESTADOS_CERRADOS.includes(estado), entregado: ESTADOS_ENTREGADOS.includes(estado),
      tieneTag: tags.some((t) => t.toUpperCase() === TAG_COMPROBANTE_SIN_VERIFICAR),
      reavisos: reavisos.length, reavisadoHoy: reavisos.some((c) => txt(c.id_externo) === claveReaviso(id, ahora)),
      storagePath: av?.path ?? null, mime: av?.mime ?? null,
      guia: e ? { courier: txt(e.transportadora), importe: Number(e.importe ?? 0), estado: txt(e.estado_pap) || null } : null,
    });
  }
  return filas;
}

const BOTONES = (id: string) => [[{ texto: "Recibido", callback: `pagado:${id}` }]];

async function mandarReaviso(f: FilaComprobante, texto: string): Promise<{ ok: boolean; error?: string }> {
  const opts: OpcionesAviso = { tipo: "comprobante_sin_verificar", destino: "enrique", pedido: f.nombre, clave: f.orderId };
  if (f.storagePath) {
    const { data: a, error } = await db().storage.from("wa-media").download(f.storagePath);
    if (!error && a) {
      const ext = f.storagePath.split(".").pop() ?? "jpg";
      return await avisarConArchivo(texto, { bytes: new Uint8Array(await a.arrayBuffer()), mime: f.mime ?? a.type, nombre: `comprobante-${f.orderId}.${ext}` }, BOTONES(f.orderId), opts);
    }
  }
  return await avisar(texto, BOTONES(f.orderId), opts);
}

export interface HechoComprobante { pedido: string; accion: string; resultado: string }

export async function procesarComprobantes(filas: FilaComprobante[], ahora: Date, simular: boolean): Promise<HechoComprobante[]> {
  const hechos: HechoComprobante[] = [];
  for (const f of filas) {
    for (const acc of accionesComprobante(f, ahora)) {
      if (simular) { hechos.push({ pedido: f.nombre, accion: acc, resultado: "simulado" }); continue; }
      try {
        if (acc === "poner_tag" || acc === "quitar_tag") {
          const err = await etiqueta(Number(f.orderId), TAG_COMPROBANTE_SIN_VERIFICAR, acc === "poner_tag");
          hechos.push({ pedido: f.nombre, accion: acc, resultado: err ? `error: ${err}` : "ok" });
          continue;
        }
        const id = claveReaviso(f.orderId, ahora);
        if (!(await tomarCandado(id, { pedido: f.nombre, n: f.reavisos + 1 }))) { hechos.push({ pedido: f.nombre, accion: acc, resultado: "ya_avisado" }); continue; }
        const r = await mandarReaviso(f, textoReaviso(f, f.reavisos + 1));
        if (!r.ok) await db().from("eventos_crudos").delete().eq("fuente", "shopify").eq("id_externo", id); // reintenta en 10 min
        hechos.push({ pedido: f.nombre, accion: acc, resultado: r.ok ? "avisado" : `error: ${r.error ?? "Telegram falló"}` });
      } catch (e) {
        hechos.push({ pedido: f.nombre, accion: acc, resultado: `error: ${e instanceof Error ? e.message : String(e)}` });
      }
    }
  }
  return hechos;
}

/** Entrada del cron de 10 min. */
export async function alertaComprobanteSinVerificar(ahora: Date, simular: boolean) {
  const { data } = await db().from("config").select("valor").eq("clave", CLAVE_CFG_COMPROBANTE).maybeSingle();
  if (!configComprobante(data?.valor ?? null).activo) return { activo: false, hechos: [] };
  return { activo: true, hechos: await procesarComprobantes(await leerFilasComprobante(ahora), ahora, simular) };
}

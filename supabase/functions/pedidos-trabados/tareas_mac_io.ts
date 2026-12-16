// pedidos-trabados · I/O de tareas_mac.ts (16-12-2026): latidos de tareas_latido, candado por día y Telegram.
import { db } from "../_shared/db.ts";
import { avisar } from "../_shared/telegram.ts";
import { tomarCandado } from "./io.ts";
import { CLAVE_CFG_TAREAS_MAC, claveAvisoMac, configTareasMac, faltaTarea, type Latido, TAREAS_MAC, textoAvisoMac } from "./tareas_mac.ts";

export async function alertaTareasMac(ahora: Date, simular: boolean) {
  const { data: cfg } = await db().from("config").select("valor").eq("clave", CLAVE_CFG_TAREAS_MAC).maybeSingle();
  if (!configTareasMac(cfg?.valor ?? null).activo) return { activo: false, hechos: [] };
  const desde = new Date(ahora.getTime() - 2 * 86_400_000).toISOString();
  const { data, error } = await db().from("tareas_latido").select("tarea,fase,en").gte("en", desde);
  if (error) throw new Error(`tareas_latido: ${error.message}`);
  const latidos = (data ?? []) as Latido[];
  const hechos: Array<{ tarea: string; falta: string; resultado: string }> = [];
  for (const t of TAREAS_MAC) {
    // ¿Alguna vez anotó un latido? (sin eso, todavía no está conectada: no se avisa)
    const conectada = latidos.some((l) => l.tarea === t.clave) ||
      ((await db().from("tareas_latido").select("id").eq("tarea", t.clave).limit(1)).data?.length ?? 0) > 0;
    const falta = faltaTarea(t, latidos, conectada, ahora);
    if (!falta) continue;
    const id = claveAvisoMac(t, falta, ahora);
    if (simular) { hechos.push({ tarea: t.clave, falta, resultado: "simulado" }); continue; }
    if (!(await tomarCandado(id, { tarea: t.clave, falta }))) continue; // ya avisado hoy
    const r = await avisar(textoAvisoMac(t, falta), undefined, { tipo: "tarea_mac_no_corrio", destino: "enrique", clave: `${t.clave}:${falta}` });
    if (!r.ok) await db().from("eventos_crudos").delete().eq("fuente", "shopify").eq("id_externo", id); // reintenta en 10 min
    hechos.push({ tarea: t.clave, falta, resultado: r.ok ? "avisado" : `error: ${r.error ?? "Telegram falló"}` });
  }
  return { activo: true, hechos };
}

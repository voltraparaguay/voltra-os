// pedidos-trabados · comprobante del cliente sin resolver (16-12-2026; caso #1342). Lógica pura; I/O en _io.ts.
// Qué pasó: el cliente mandó el comprobante (02-12), seguimiento-chat avisó UNA vez a Enrique con el botón "Recibido",
// nadie lo tocó, el pedido siguió sin pagar en el sistema y la guía de PaP salió cobrando el total otra vez.
// Regla (encargo de administración 16-12, "desde el minuto 0"): la base (comprobantes_sin_resolver()) dice qué pedidos
// tienen un comprobante sin "Recibido" ni "No entró · cobrar total", de cualquier antigüedad. Para cada uno:
//   · etiqueta COMPROBANTE_SIN_VERIFICAR en Shopify apenas aparece (la lista de despacho y Despacho no lo largan, y el
//     aviso de "ya está por llegar" no le dice un monto al cliente);
//   · desde las 24 h, re-aviso a Enrique con el comprobante y los botones "Recibido" (cobrar 0) y "No entró · cobrar
//     total", 1 por día, máximo 3, de 8 a 21 h.
// Nunca decide solo: "Recibido" o "No entró" los toca Enrique. Resuelto (pagado, cobrar total, cancelado o entrega
// terminada) → la etiqueta se saca sola en la próxima corrida.
// Interruptor: config.alerta_comprobante_sin_verificar (sin fila = prendido; "apagado" o {"activo": false} lo apaga).
import { escaparHtml } from "../_shared/telegram_formato.ts";

export const TAG_COMPROBANTE_SIN_VERIFICAR = "COMPROBANTE_SIN_VERIFICAR";
export const CLAVE_CFG_COMPROBANTE = "alerta_comprobante_sin_verificar";
export const HORAS_ESPERA = 24;
export const MAX_REAVISOS = 3;
export const HORARIO_REAVISO = { desde: 8, hasta: 21 }; // hora de Paraguay, [desde, hasta)

export interface GuiaComprobante { courier: string; importe: number; estado: string | null }
export interface FilaComprobante {
  orderId: string;
  nombre: string;
  /** Cuándo llegó el primer comprobante; null = ya no figura sin resolver (pagado, cobrar total, cancelado, entregado). */
  comprobanteEn: string | null;
  total: number;
  /** false = comprobantes_sin_resolver() lo trae hoy. */
  resuelto: boolean;
  tieneTag: boolean;
  reavisos: number;
  reavisadoHoy: boolean;
  storagePath: string | null;
  mime: string | null;
  guia: GuiaComprobante | null;
}
export type AccionComprobante = "poner_tag" | "quitar_tag" | "reavisar";

const pyMs = (d: Date) => d.getTime() - 3 * 3_600_000;
export const diaPy = (d: Date) => new Date(pyMs(d)).toISOString().slice(0, 10);
const horaPy = (d: Date) => new Date(pyMs(d)).getUTCHours();

export function configComprobante(valor: unknown): { activo: boolean } {
  if (valor == null) return { activo: true };
  if (typeof valor === "string") {
    const v = valor.trim();
    if (/^apagad[oa]$/i.test(v)) return { activo: false };
    try { return configComprobante(JSON.parse(v)); } catch { return { activo: true }; }
  }
  if (typeof valor === "object" && (valor as { activo?: unknown }).activo === false) return { activo: false };
  return { activo: true };
}

export function accionesComprobante(f: FilaComprobante, ahora: Date): AccionComprobante[] {
  if (f.resuelto || !f.comprobanteEn) return f.tieneTag ? ["quitar_tag"] : [];
  const a: AccionComprobante[] = f.tieneTag ? [] : ["poner_tag"]; // minuto 0
  const t = Date.parse(f.comprobanteEn);
  if (Number.isNaN(t) || ahora.getTime() - t < HORAS_ESPERA * 3_600_000) return a;
  const h = horaPy(ahora);
  if (!f.reavisadoHoy && f.reavisos < MAX_REAVISOS && h >= HORARIO_REAVISO.desde && h < HORARIO_REAVISO.hasta) a.push("reavisar");
  return a;
}

export const prefijoReaviso = (orderId: string) => `auto_comprobante_reaviso:${orderId}:`;
export const claveReaviso = (orderId: string, ahora: Date) => `${prefijoReaviso(orderId)}${diaPy(ahora)}`;

const gs = (n: number) => `Gs ${Math.round(n).toLocaleString("es-PY")}`;
const NOMBRE_COURIER: Record<string, string> = { pap: "PaP", lucero: "Lucero" };
const diaCorto = (iso: string) => { const d = new Date(pyMs(new Date(iso))); return `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

/** Texto del re-aviso (HTML ya escapado). `n` = número de re-aviso (1..3). */
export function textoReaviso(f: FilaComprobante, n: number): string {
  const et = escaparHtml(f.nombre);
  const l = [`💸 <b>${et}</b> · comprobante sin verificar (re-aviso ${n} de ${MAX_REAVISOS}).`];
  l.push(`El cliente mandó el comprobante${f.comprobanteEn ? ` el ${diaCorto(f.comprobanteEn)}` : ""} y el pedido sigue sin pagar en el sistema. Total: ${gs(f.total)}.`);
  if (f.guia && f.guia.importe > 0) {
    const c = escaparHtml(NOMBRE_COURIER[f.guia.courier] ?? f.guia.courier);
    const est = f.guia.estado ? ` (${escaparHtml(f.guia.estado)})` : "";
    l.push(`⚠️ La guía de ${c}${est} ya está cargada cobrando ${gs(f.guia.importe)}.`);
  } else {
    l.push("Hasta que decidas, el pedido no sale en la lista de despacho.");
  }
  l.push("Mirá en el banco si entró la plata:");
  l.push("• Entró → tocá <b>Recibido</b> (queda pagado: cobrar 0; si la guía ya está cargada te llega el texto para el courier).");
  l.push("• No entró → tocá <b>No entró · cobrar total</b> (sale cobrando el total).");
  return l.join("\n");
}

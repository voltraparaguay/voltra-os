// pedidos-trabados · comprobante "avisado" sin resolver (16-12-2026, búsqueda de mejoras frente 9, caso #1342).
// Lógica pura; la lectura y los envíos están en comprobante_sin_verificar_io.ts.
// Qué pasó: el cliente mandó el comprobante (02-12), seguimiento-chat avisó UNA vez a Enrique con el botón "Recibido",
// nadie lo tocó, el pedido siguió sin pagar en el sistema y la guía de PaP salió cobrando el total otra vez.
// Regla: si el aviso lleva 24 h sin resolver y el pedido sigue sin figurar pagado →
//   · etiqueta COMPROBANTE_SIN_VERIFICAR en Shopify (la lista de despacho y el parte la muestran: "¿cobrar 0?");
//   · re-aviso a Enrique con el comprobante y el mismo botón "Recibido" (pagado:<id>), 1 por día, máximo 3, de 8 a 21 h.
// Nunca marca pagado solo: eso lo confirma Enrique con "Recibido". Cuando el pedido figura pagado (o se cancela / no se
// entregó), la etiqueta se saca sola en la próxima corrida.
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
  /** Cuándo salió el primer aviso (aviso_comprobante_resuelto.en); null = el pedido tiene la etiqueta pero ya no hay aviso. */
  avisadoEn: string | null;
  total: number;
  pagado: boolean;
  /** Cancelado en Shopify, o la entrega terminó sin cobro (NO_ENTREGADO / CANCELADO): no hay nada que cobrar ni devolver. */
  cerrado: boolean;
  entregado: boolean;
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
  if (f.pagado || f.cerrado) return f.tieneTag ? ["quitar_tag"] : [];
  if (!f.avisadoEn) return []; // etiqueta puesta a mano o aviso fuera de la ventana: se deja como está
  const t = Date.parse(f.avisadoEn);
  if (Number.isNaN(t) || ahora.getTime() - t < HORAS_ESPERA * 3_600_000) return [];
  const a: AccionComprobante[] = [];
  if (!f.tieneTag) a.push("poner_tag");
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
  l.push(`El cliente mandó el comprobante${f.avisadoEn ? ` (aviso del ${diaCorto(f.avisadoEn)})` : ""} y el pedido sigue sin pagar en el sistema. Total: ${gs(f.total)}.`);
  if (f.guia && f.guia.importe > 0) {
    const c = escaparHtml(NOMBRE_COURIER[f.guia.courier] ?? f.guia.courier);
    const est = f.guia.estado ? ` (${escaparHtml(f.guia.estado)})` : "";
    l.push(f.entregado
      ? `⚠️ Ya se entregó cobrando ${gs(f.guia.importe)} por ${c}: si la transferencia entró, se cobró dos veces.`
      : `⚠️ La guía de ${c}${est} va a cobrar ${gs(f.guia.importe)}.`);
  }
  l.push("Mirá en el banco si entró la plata:");
  l.push("• Entró → tocá <b>Recibido</b> (queda pagado y te llega el texto para el courier: cobrar 0).");
  l.push("• No entró → no toques nada; el courier cobra como siempre.");
  return l.join("\n");
}

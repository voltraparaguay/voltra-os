// pedidos-trabados · tareas de la Mac que no corrieron (16-12-2026, búsqueda de mejoras frente 9).
// El parte diario y el control de la noche corren en la Mac de Enrique: si está apagada, dormida o sin red, no corren y
// nadie se entera (01→16-12: faltaron 4 partes y 3 controles). Cada tarea anota un latido en la base al empezar y al
// terminar (socio/latido.py → tabla tareas_latido). Este control corre en Supabase cada 10 min, así avisa aunque la Mac
// esté apagada:
//   · sin_inicio: pasada la hora límite, la tarea no dio señal en su ventana de hoy → Telegram (1 por día y tarea).
//   · sin_fin: empezó pero no terminó a la hora límite de fin → Telegram (1 por día y tarea).
// Una tarea que nunca anotó un latido todavía no está conectada: no se avisa (así no salen falsas alarmas al instalar).
// Interruptor: config.alerta_tareas_mac (sin fila = prendido; "apagado" o {"activo": false} lo apaga).

export interface TareaMac {
  clave: string;
  nombre: string;
  /** Ventana del día (hora de Paraguay, minutos desde 00:00) en la que cuenta un latido de inicio. */
  desdeMin: number;
  /** Hora límite para el inicio (minutos). */
  limiteInicioMin: number;
  /** Hora límite para el fin (minutos). */
  limiteFinMin: number;
  /** Qué se pierde si no corre (va en el aviso). */
  queFalta: string;
}

export const TAREAS_MAC: TareaMac[] = [
  { clave: "parte", nombre: "el parte diario", desdeMin: 6 * 60, limiteInicioMin: 9 * 60 + 30, limiteFinMin: 11 * 60,
    queFalta: "hoy no hay parte (números, stock, deudas, caja)" },
  { clave: "control_noche", nombre: "el control de la noche", desdeMin: 20 * 60, limiteInicioMin: 22 * 60 + 15, limiteFinMin: 23 * 60 + 30,
    queFalta: "esta noche nadie revisa el costo por pedido ni pausa los anuncios que pierden" },
];
export const CLAVE_CFG_TAREAS_MAC = "alerta_tareas_mac";

export interface Latido { tarea: string; fase: "inicio" | "fin"; en: string }
export type FaltaMac = "sin_inicio" | "sin_fin";

const pyMs = (d: Date) => d.getTime() - 3 * 3_600_000;
const diaPy = (d: Date) => new Date(pyMs(d)).toISOString().slice(0, 10);
const minPy = (d: Date) => { const x = new Date(pyMs(d)); return x.getUTCHours() * 60 + x.getUTCMinutes(); };

export function configTareasMac(valor: unknown): { activo: boolean } {
  if (valor == null) return { activo: true };
  if (typeof valor === "string") {
    const v = valor.trim();
    if (/^apagad[oa]$/i.test(v)) return { activo: false };
    try { return configTareasMac(JSON.parse(v)); } catch { return { activo: true }; }
  }
  if (typeof valor === "object" && (valor as { activo?: unknown }).activo === false) return { activo: false };
  return { activo: true };
}

/**
 * Qué falta hoy para la tarea `t`. `latidos` = los de los últimos 2 días; `conectada` = alguna vez anotó un latido.
 * Solo cuentan los latidos de HOY desde `desdeMin` (una corrida atrasada de ayer que termina hoy a la mañana no tapa el hueco).
 */
export function faltaTarea(t: TareaMac, latidos: Latido[], conectada: boolean, ahora: Date): FaltaMac | null {
  if (!conectada) return null;
  const hoy = diaPy(ahora), m = minPy(ahora);
  if (m < t.limiteInicioMin) return null;
  const deHoy = latidos.filter((l) => l.tarea === t.clave && diaPy(new Date(l.en)) === hoy && minPy(new Date(l.en)) >= t.desdeMin);
  if (!deHoy.length) return "sin_inicio";
  if (m >= t.limiteFinMin && !deHoy.some((l) => l.fase === "fin")) return "sin_fin";
  return null;
}

export const claveAvisoMac = (t: TareaMac, falta: FaltaMac, ahora: Date) => `auto_tarea_mac:${t.clave}:${falta}:${diaPy(ahora)}`;

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function textoAvisoMac(t: TareaMac, falta: FaltaMac): string {
  if (falta === "sin_inicio") {
    return [
      `⏰ <b>No corrió ${t.nombre}</b> (a las ${hhmm(t.limiteInicioMin)} no dio señal).`,
      "La Mac está apagada, dormida o sin internet.",
      `Qué se pierde: ${t.queFalta}.`,
      "Prendé la Mac con el cargador y la app de Claude abierta: la tarea corre sola al volver.",
    ].join("\n");
  }
  return [
    `⏰ <b>${t.nombre[0].toUpperCase()}${t.nombre.slice(1)} empezó pero no terminó</b> (a las ${hhmm(t.limiteFinMin)} sigue sin cerrar).`,
    "Puede haberse cortado la red o haberse dormido la Mac a mitad de camino.",
    `Qué se pierde: ${t.queFalta}.`,
  ].join("\n");
}

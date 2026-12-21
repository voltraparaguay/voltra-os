// _shared/cierre_despacho.ts · 21-12-2026. Días sin despacho porque Enrique no está (calendario CIERRES de plazo_zona.ts,
// el mismo que usa el vendedor). Enrique, 21-12: "HASTA MAÑANA NOMAS TRABAJO ESTE 2026 DESPUES VUELVO 1 DE ENERO Y DEL 23
// AL 29 DE ENERO Y DEL 11 AL 21 DE FEBRERO NO VOY A ESTAR". Lo usan lista-despacho (no manda la lista de las 12:30) y
// pedidos-trabados (no manda el Telegram diario de "pedidos sin despachar": en un cierre son todos, a propósito).
import { CIERRES, fechaLocal, FERIADOS } from "./plazo_zona.ts";

/** Fecha de Asunción ("2026-12-23") dentro de un cierre (ambas puntas incluidas). */
export const fechaEnCierre = (fecha: string): boolean => CIERRES.some((c) => fecha >= c.desde && fecha <= c.hasta);

/** Hoy (Asunción) Enrique no está: no hay despacho ni retiro. */
export const hoyEnCierre = (ahora: Date): boolean => fechaEnCierre(fechaLocal(ahora));

/** Hoy no sale nada al courier: cierre o feriado (25-12, 01-01). Fines de semana los maneja el cron (L-V). */
export const hoySinDespacho = (ahora: Date): boolean => {
  const hoy = fechaLocal(ahora);
  return fechaEnCierre(hoy) || FERIADOS.has(hoy);
};

/** Próximo día (Asunción, desde mañana) que no es cierre, feriado ni fin de semana: el día en que vuelve el despacho. */
export function proximoDespacho(ahora: Date): string {
  const d = new Date(`${fechaLocal(ahora)}T12:00:00Z`);
  for (let i = 0; i < 90; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const f = d.toISOString().slice(0, 10);
    const finde = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    if (!finde && !fechaEnCierre(f) && !FERIADOS.has(f)) return f;
  }
  return d.toISOString().slice(0, 10);
}

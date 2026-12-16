// 16-12 · Tareas de la Mac sin latido: cuándo se avisa. Datos inventados.
import { assert, assertEquals } from "@std/assert";
import { claveAvisoMac, configTareasMac, faltaTarea, type Latido, TAREAS_MAC, textoAvisoMac } from "./tareas_mac.ts";

const parte = TAREAS_MAC.find((t) => t.clave === "parte")!;
const noche = TAREAS_MAC.find((t) => t.clave === "control_noche")!;
const py = (s: string) => new Date(`${s}-03:00`);
const lat = (tarea: string, fase: "inicio" | "fin", s: string): Latido => ({ tarea, fase, en: py(s).toISOString() });

Deno.test("parte: antes de las 09:30 no se mira; a las 09:30 sin señal → sin_inicio", () => {
  assertEquals(faltaTarea(parte, [], true, py("2026-12-16T09:29")), null);
  assertEquals(faltaTarea(parte, [], true, py("2026-12-16T09:30")), "sin_inicio");
});
Deno.test("parte: empezó → ok hasta las 11; a las 11 sin fin → sin_fin; con fin → ok", () => {
  const i = [lat("parte", "inicio", "2026-12-16T08:55")];
  assertEquals(faltaTarea(parte, i, true, py("2026-12-16T10:00")), null);
  assertEquals(faltaTarea(parte, i, true, py("2026-12-16T11:00")), "sin_fin");
  assertEquals(faltaTarea(parte, [...i, lat("parte", "fin", "2026-12-16T09:20")], true, py("2026-12-16T11:00")), null);
});
Deno.test("latido de ayer no cuenta para hoy; tarea nunca conectada no avisa", () => {
  assertEquals(faltaTarea(parte, [lat("parte", "fin", "2026-12-15T09:10")], true, py("2026-12-16T09:40")), "sin_inicio");
  assertEquals(faltaTarea(parte, [], false, py("2026-12-16T09:40")), null);
});
Deno.test("control de la noche: corrida atrasada de la mañana no tapa el hueco de esta noche", () => {
  const atrasada = [lat("control_noche", "inicio", "2026-12-16T10:16"), lat("control_noche", "fin", "2026-12-16T10:40")];
  assertEquals(faltaTarea(noche, atrasada, true, py("2026-12-16T22:15")), "sin_inicio");
  assertEquals(faltaTarea(noche, [lat("control_noche", "inicio", "2026-12-16T21:40")], true, py("2026-12-16T22:15")), null);
  assertEquals(faltaTarea(noche, [lat("control_noche", "inicio", "2026-12-16T21:40")], true, py("2026-12-16T23:30")), "sin_fin");
});
Deno.test("una tarea no tapa a la otra", () => {
  assertEquals(faltaTarea(noche, [lat("parte", "inicio", "2026-12-16T21:00")], true, py("2026-12-16T22:20")), "sin_inicio");
});
Deno.test("clave por día, textos e interruptor", () => {
  assertEquals(claveAvisoMac(parte, "sin_inicio", py("2026-12-16T09:30")), "auto_tarea_mac:parte:sin_inicio:2026-12-16");
  assert(textoAvisoMac(parte, "sin_inicio").includes("No corrió el parte diario"));
  assert(textoAvisoMac(noche, "sin_fin").includes("El control de la noche empezó pero no terminó"));
  assertEquals(configTareasMac("apagado").activo, false);
  assertEquals(configTareasMac(null).activo, true);
});

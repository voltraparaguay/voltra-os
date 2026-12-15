// 28-11 · Ciudad del pin desde la base: cómo se lee la respuesta de pin_ciudad (sin red).
import { assertEquals } from "@std/assert";
import { interpretarPin } from "./io.ts";

Deno.test("interpretarPin: ok, pendiente, fallo, fuera y respuestas raras", () => {
  assertEquals(interpretarPin({ estado: "ok", ciudad: " Capiatá ", depto: "Departamento Central", fuente: "photon" }), { estado: "ok", ciudad: "Capiatá", depto: "Departamento Central", alternativas: [] });
  assertEquals(interpretarPin({ estado: "ok", ciudad: "Lambaré", depto: null }), { estado: "ok", ciudad: "Lambaré", depto: null, alternativas: [] });
  assertEquals(interpretarPin({ estado: "pendiente", intentos: 1 }), { estado: "pendiente" });
  assertEquals(interpretarPin({ estado: "fallo", intentos: 4, detalle: "photon 403; nominatim 403; " }), { estado: "fallo", detalle: "sin ciudad después de 4 intentos (photon 403; nominatim 403)" });
  assertEquals(interpretarPin({ estado: "fuera" }), { estado: "fallo", detalle: "el pin no está en Paraguay" });
  // ok sin ciudad o algo inesperado → pendiente (nunca se carga una ciudad vacía ni se gasta el intento)
  assertEquals(interpretarPin({ estado: "ok", ciudad: "" }), { estado: "pendiente" });
  assertEquals(interpretarPin(null), { estado: "pendiente" });
});

Deno.test("interpretarPin 15-12: alternativas limpias, sin repetir la ciudad (barrio de Photon con el municipio aparte)", () => {
  assertEquals(
    interpretarPin({ estado: "ok", ciudad: "Ycuá Satí", depto: "Distrito Capital de Paraguay", fuente: "photon", alternativas: [" Asunción ", "", "Ycuá Satí", 7] }),
    { estado: "ok", ciudad: "Ycuá Satí", depto: "Distrito Capital de Paraguay", alternativas: ["Asunción"] },
  );
  assertEquals(interpretarPin({ estado: "ok", ciudad: "Asunción", alternativas: null }), { estado: "ok", ciudad: "Asunción", depto: null, alternativas: [] });
});

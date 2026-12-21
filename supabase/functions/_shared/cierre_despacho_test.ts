import { assertEquals } from "jsr:@std/assert@1";
import { fechaEnCierre, hoyEnCierre, hoySinDespacho, proximoDespacho } from "./cierre_despacho.ts";

// Hora de Asunción (UTC−3) → Date.
const py = (fecha: string, hora = "12:30") => new Date(`${fecha}T${hora}:00-03:00`);

Deno.test("cierres de Enrique: puntas incluidas, día anterior y siguiente afuera", () => {
  for (const f of ["2026-12-23", "2026-12-31", "2027-01-01", "2027-01-23", "2027-01-29", "2027-02-11", "2027-02-21"]) {
    assertEquals(fechaEnCierre(f), true, f);
  }
  for (const f of ["2026-12-22", "2027-01-02", "2027-01-04", "2027-01-22", "2027-01-30", "2027-02-10", "2027-02-22"]) {
    assertEquals(fechaEnCierre(f), false, f);
  }
});

Deno.test("lista de las 12:30: mar 22-12 sale; 23-12 a 01-01 no; lun 04-01 sale", () => {
  assertEquals(hoySinDespacho(py("2026-12-22")), false);
  for (const f of ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]) {
    assertEquals(hoySinDespacho(py(f)), true, f);
  }
  assertEquals(hoySinDespacho(py("2027-01-04")), false);
  // Enero y febrero: último despacho vie 22-01 y mié 10-02; vuelve lun 01-02 y lun 22-02.
  assertEquals(hoySinDespacho(py("2027-01-22")), false);
  assertEquals(hoySinDespacho(py("2027-01-25")), true);
  assertEquals(hoySinDespacho(py("2027-01-29")), true);
  assertEquals(hoySinDespacho(py("2027-02-01")), false);
  assertEquals(hoySinDespacho(py("2027-02-10")), false);
  assertEquals(hoySinDespacho(py("2027-02-11")), true);
  assertEquals(hoySinDespacho(py("2027-02-19")), true);
  assertEquals(hoySinDespacho(py("2027-02-22")), false);
  // Un martes cualquiera sin cierre.
  assertEquals(hoySinDespacho(py("2027-03-02")), false);
});

Deno.test("hora de Asunción, no UTC: 23-12 a las 22:00 PY (01:00 UTC del 24) sigue en cierre; 22-12 22:00 PY no", () => {
  assertEquals(hoyEnCierre(py("2026-12-22", "22:00")), false);
  assertEquals(hoyEnCierre(py("2026-12-23", "00:30")), true);
  assertEquals(hoyEnCierre(py("2027-01-03", "23:59")), false);
});

Deno.test("próximo despacho: el día que vuelve", () => {
  assertEquals(proximoDespacho(py("2026-12-22")), "2027-01-04");
  assertEquals(proximoDespacho(py("2026-12-28")), "2027-01-04");
  assertEquals(proximoDespacho(py("2027-01-22")), "2027-02-01");
  assertEquals(proximoDespacho(py("2027-02-10")), "2027-02-22");
  assertEquals(proximoDespacho(py("2027-03-05")), "2027-03-08"); // viernes → lunes
});

-- 20261215000001 · Ciudad de un pin: el municipio, no el barrio (15-12-2026).
--
-- Por qué: #1377 tenía el pin en Asunción y quedó con ciudad "Ycuá Satí" (barrio de Asunción). Ningún courier tiene
-- "Ycuá Satí" en la tabla → CIUDAD_SIN_TARIFA y 3 días trabado. Prueba del 15-12 con ese punto:
--   · Photon     → city "Ycuá Satí" (el barrio), district "Asunción".
--   · Nominatim  → city "Asunción" (zoom 10 = nivel municipio).
--   pin_ciudad (20261128000001) tomaba primero el "city" de Photon → ganaba el barrio.
--
-- Qué cambia:
--   1. Manda Nominatim (municipio). Photon queda de respaldo si Nominatim no contestó en 10 min o no dio ciudad.
--   2. Se devuelven también 'alternativas' (los otros nombres que dieron los dos servicios: district, county, etc.).
--      pedidos-trabados prueba la ciudad y después cada alternativa contra la tabla de tarifas y usa la primera que
--      algún courier tenga. Así un barrio nunca gana si el municipio está en la tabla.
--   3. Los pins ya guardados con fuente Photon se vuelven a consultar la próxima vez que se pidan (pueden tener un
--      barrio guardado como ciudad).
--
-- Vuelta atrás exacta: volver a correr la función de 20261128000001 (create or replace) y
--   alter table public.geo_pin drop column if exists alternativas;
--   (los pins reseteados se vuelven a consultar solos con la función vieja)

alter table public.geo_pin add column if not exists alternativas text[];

create or replace function public.pin_ciudad(p_lat double precision, p_lng double precision) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  k text; g public.geo_pin%rowtype; r record; j jsonb;
  nom_c text; nom_d text; nom_alt text[] := '{}';
  pho_c text; pho_d text; pho_alt text[] := '{}';
  nom_esperando boolean := false; pho_esperando boolean := false;
  c text; d text; f text; alt text[];
  resumen text := '';
  max_intentos constant integer := 4;
  espera constant interval := interval '50 minutes';
begin
  -- Paraguay con margen: lat −27,7…−19,2 · lng −62,7…−54,2.
  if p_lat is null or p_lng is null or p_lat not between -27.7 and -19.2 or p_lng not between -62.7 and -54.2 then
    return jsonb_build_object('estado', 'fuera');
  end if;
  k := round(p_lat::numeric, 5)::text || ',' || round(p_lng::numeric, 5)::text;
  insert into public.geo_pin (clave, lat, lng) values (k, p_lat, p_lng) on conflict (clave) do nothing;
  select * into g from public.geo_pin where clave = k for update;
  if g.estado = 'ok' then
    return jsonb_build_object('estado', 'ok', 'ciudad', g.ciudad, 'depto', g.depto, 'fuente', g.fuente,
                              'alternativas', to_jsonb(coalesce(g.alternativas, '{}'::text[])));
  end if;

  -- Nominatim (manda: zoom 10 = municipio).
  if g.req_nominatim is not null then
    select status_code, content, timed_out, error_msg into r from net._http_response where id = g.req_nominatim;
    if not found then
      nom_esperando := true;
    else
      resumen := resumen || 'nominatim ' || coalesce(r.status_code::text, case when r.timed_out then 'timeout' else left(coalesce(r.error_msg, 'sin respuesta'), 60) end) || '; ';
      if r.status_code = 200 then
        begin j := (r.content::jsonb) -> 'address'; exception when others then j := null; end;
        if j is not null and lower(coalesce(j ->> 'country_code', '')) = 'py' then
          nom_c := coalesce(nullif(btrim(j ->> 'city'), ''), nullif(btrim(j ->> 'town'), ''), nullif(btrim(j ->> 'village'), ''),
                            nullif(btrim(j ->> 'municipality'), ''), nullif(btrim(j ->> 'county'), ''));
          nom_d := nullif(btrim(j ->> 'state'), '');
          nom_alt := array_remove(array[nullif(btrim(j ->> 'town'), ''), nullif(btrim(j ->> 'village'), ''),
                                        nullif(btrim(j ->> 'municipality'), ''), nullif(btrim(j ->> 'county'), '')], null);
        end if;
      end if;
    end if;
  end if;

  -- Photon (respaldo y alternativas: en Asunción su "city" puede ser el barrio y "district" el municipio).
  if g.req_photon is not null then
    select status_code, content, timed_out, error_msg into r from net._http_response where id = g.req_photon;
    if not found then
      pho_esperando := true;
    else
      resumen := resumen || 'photon ' || coalesce(r.status_code::text, case when r.timed_out then 'timeout' else left(coalesce(r.error_msg, 'sin respuesta'), 60) end) || '; ';
      if r.status_code = 200 then
        begin j := (r.content::jsonb) -> 'features' -> 0 -> 'properties'; exception when others then j := null; end;
        if j is not null and upper(coalesce(j ->> 'countrycode', '')) = 'PY' then
          pho_c := coalesce(nullif(btrim(j ->> 'city'), ''), nullif(btrim(j ->> 'town'), ''), nullif(btrim(j ->> 'village'), ''), nullif(btrim(j ->> 'county'), ''));
          pho_d := nullif(btrim(j ->> 'state'), '');
          pho_alt := array_remove(array[nullif(btrim(j ->> 'city'), ''), nullif(btrim(j ->> 'district'), ''), nullif(btrim(j ->> 'town'), ''),
                                        nullif(btrim(j ->> 'village'), ''), nullif(btrim(j ->> 'county'), '')], null);
        end if;
      end if;
    end if;
  end if;

  if nom_c is not null then
    c := nom_c; d := nom_d; f := 'nominatim';
  elsif pho_c is not null and not (nom_esperando and g.ultimo_intento > now() - interval '10 minutes') then
    -- Photon solo si Nominatim ya contestó sin ciudad, o no contestó en 10 min.
    c := pho_c; d := coalesce(pho_d, nom_d); f := 'photon';
  end if;
  if c is not null then
    select coalesce(array_agg(x order by o), '{}') into alt
      from (select distinct on (lower(x)) x, o from unnest(nom_alt || pho_alt) with ordinality as t(x, o)
             where lower(x) <> lower(c) order by lower(x), o) s;
    update public.geo_pin set estado = 'ok', ciudad = c, depto = d, fuente = f, alternativas = alt, detalle = resumen, actualizado_en = now() where clave = k;
    return jsonb_build_object('estado', 'ok', 'ciudad', c, 'depto', d, 'fuente', f, 'alternativas', to_jsonb(alt));
  end if;

  -- Todavía no llegó alguna respuesta (y el intento es reciente): esperar a la próxima corrida.
  if (nom_esperando or pho_esperando) and g.ultimo_intento > now() - interval '10 minutes' then
    return jsonb_build_object('estado', 'pendiente', 'intentos', g.intentos);
  end if;
  if g.intentos >= max_intentos then
    update public.geo_pin set estado = 'fallo', detalle = nullif(resumen, ''), actualizado_en = now() where clave = k;
    return jsonb_build_object('estado', 'fallo', 'intentos', g.intentos, 'detalle', nullif(resumen, ''));
  end if;
  if g.ultimo_intento is not null and g.ultimo_intento > now() - espera then
    update public.geo_pin set detalle = coalesce(nullif(resumen, ''), detalle), actualizado_en = now() where clave = k;
    return jsonb_build_object('estado', 'pendiente', 'intentos', g.intentos, 'reintento_desde', g.ultimo_intento + espera);
  end if;

  -- Nuevo intento: los dos servicios a la vez.
  update public.geo_pin set
    req_photon = net.http_get(
      url := 'https://photon.komoot.io/reverse',
      params := jsonb_build_object('lat', p_lat::text, 'lon', p_lng::text),
      headers := jsonb_build_object('User-Agent', 'VoltraOS/1.0'),
      timeout_milliseconds := 15000),
    req_nominatim = net.http_get(
      url := 'https://nominatim.openstreetmap.org/reverse',
      params := jsonb_build_object('format', 'jsonv2', 'zoom', '10', 'addressdetails', '1', 'accept-language', 'es', 'lat', p_lat::text, 'lon', p_lng::text),
      headers := jsonb_build_object('User-Agent', 'VoltraOS/1.0 (+https://divapyweb-toto.github.io/facial-wellness-os/)'),
      timeout_milliseconds := 15000),
    intentos = intentos + 1, ultimo_intento = now(), estado = 'pendiente',
    detalle = coalesce(nullif(resumen, ''), detalle), actualizado_en = now()
  where clave = k;
  return jsonb_build_object('estado', 'pendiente', 'intentos', g.intentos + 1);
end;
$$;
revoke all on function public.pin_ciudad(double precision, double precision) from anon, authenticated, public;
grant execute on function public.pin_ciudad(double precision, double precision) to service_role;

-- Pins guardados con Photon: se vuelven a consultar (pueden tener un barrio como ciudad).
update public.geo_pin
   set estado = 'nuevo', intentos = 0, req_photon = null, req_nominatim = null, ultimo_intento = null,
       detalle = 'reconsulta 15-12 (antes: ' || coalesce(ciudad, '-') || ' por photon)', ciudad = null, depto = null, fuente = null,
       actualizado_en = now()
 where fuente = 'photon';

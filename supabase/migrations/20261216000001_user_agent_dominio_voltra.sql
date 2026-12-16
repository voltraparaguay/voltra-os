-- 16-12-2026 · Voltra OS pasa a https://os.voltraparaguay.com/ (antes divapyweb-toto.github.io/facial-wellness-os).
-- Cambia solo el texto de contacto del User-Agent que mandan a Nominatim las funciones que lo tengan.
-- Lee la definición viva de cada función y reemplaza la dirección; no toca ninguna otra línea.
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc like '%divapyweb-toto.github.io/facial-wellness-os/%'
  loop
    d := pg_get_functiondef(r.oid);
    execute replace(d, 'https://divapyweb-toto.github.io/facial-wellness-os/', 'https://os.voltraparaguay.com/');
  end loop;
end $$;

-- 20261216000001 · Latidos de las tareas que corren en la Mac (16-12-2026, búsqueda de mejoras frente 9).
-- El parte diario y el control de la noche anotan una fila al empezar y otra al terminar (socio/latido.py, con la
-- service role del .env.produccion de la Mac). pedidos-trabados (cron de 10 min, en Supabase) avisa por Telegram si a
-- la hora límite no hubo señal: así se sabe aunque la Mac esté apagada.
--
-- Vuelta atrás exacta:
--   drop table if exists public.tareas_latido;
--   (y config.alerta_tareas_mac = 'apagado' corta el aviso sin desplegar)

create table if not exists public.tareas_latido (
  id      bigint generated always as identity primary key,
  tarea   text not null check (tarea ~ '^[a-z0-9_]{1,40}$'),
  fase    text not null check (fase in ('inicio', 'fin')),
  en      timestamptz not null default now(),
  equipo  text
);
create index if not exists tareas_latido_tarea_en on public.tareas_latido (tarea, en desc);
comment on table public.tareas_latido is 'Latido de tareas de la Mac (parte, control_noche): inicio y fin. Lo escribe socio/latido.py; lo lee pedidos-trabados (tareas_mac).';
alter table public.tareas_latido enable row level security;
revoke all on public.tareas_latido from anon, authenticated, public;
grant all on public.tareas_latido to service_role;

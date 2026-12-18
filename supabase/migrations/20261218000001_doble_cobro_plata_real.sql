-- 18-12 (FUNCIONES; pedido de Enrique vía administración: "siempre marca doble cobro y le escribimos al cliente y dice que
-- no es así"). La lista "Devoluciones por doble cobro" decía "Devolver" con cualquier `rendido`, también el que pone el
-- export de seguimiento de Lucero: ese archivo repite el monto de la guía y calcula un neto (total − tarifa) que nadie
-- depositó (#1383, #1387 el 18-12). Lo único que prueba que el courier cobró es la plata de su rendición real:
--   · Lucero: la planilla de rendición (fuente_plata = 'rendicion_lucero') deposita cobrado − flete. neto_depositado > 0 =
--     cobró; ≤ 0 = solo descontó el flete (no cobró). El export nunca confirma (queda "verificar" / "pedir guía en ₲0").
--   · PaP: la conciliación del archivo de rendición (Efectivo / Transferencia). Columna nueva entregas.cobro_efectivo_rendicion:
--     Efectivo = lo cobrado, Transferencia = 0, sin archivo = null. El "Rendido Tesorero" del reporte de gestión no confirma.
-- Columnas nuevas de la vista (al final): rendicion_dice ('cobro' | 'no_cobro' | null), neto_depositado, fuente_plata.
-- accion: 'devolver' (la rendición real dice que cobró) | 'no_doble_cobro' (la rendición real dice que no cobró: sale sola
--   de lo pendiente con nota automática; se ve 30 días) | 'pedir_cobrado_0' | 'verificar' (sin rendición real) |
--   'devuelto_de_mas' (ya devuelta y la rendición real dice que no cobró).
-- No escribe datos: agrega una columna vacía y rehace la vista.
-- VOLVER ATRÁS: volver a correr la vista de 20261202000002_devuelto_de_mas_y_fecha_entrega.sql (desde "drop view" hasta
--   el grant) y después: alter table public.entregas drop column if exists cobro_efectivo_rendicion;

alter table public.entregas add column if not exists cobro_efectivo_rendicion integer;
comment on column public.entregas.cobro_efectivo_rendicion is
  'PaP: lo que el archivo de RENDICIÓN dice que el courier cobró en efectivo al cliente (Transferencia = 0; null = sin archivo). La escribe la conciliación de Rendición; los reportes de gestión no la tocan.';

drop view if exists public.devoluciones_doble_cobro;
create view public.devoluciones_doble_cobro with (security_invoker = true) as
with e as (
  -- Entregas de Voltra entregadas y cobradas, con su venta: por venta_id; si no, por n_referencia (venta no anulada).
  select en.transportadora, en.guia_transportadora, en.nro_guia_pap, en.fecha_entrega, en.rendido, en.fecha_rendido,
         en.cobrado, en.created_at, coalesce(vi.n_referencia, vr.n_referencia, en.n_referencia) as ref_venta,
         coalesce(vi.deleted_at, vr.deleted_at) as venta_anulada,
         coalesce(vi.pago_anticipado, vr.pago_anticipado, false) as pago_anticipado,
         en.neto_depositado, en.costo_envio, en.fuente_plata, en.cobro_efectivo_rendicion
  from public.entregas en
  left join public.ventas vi on vi.id = en.venta_id
  left join lateral (
    select v.n_referencia, v.deleted_at, v.pago_anticipado from public.ventas v
    where vi.id is null and v.n_referencia = en.n_referencia and v.deleted_at is null
    order by v.created_at desc limit 1
  ) vr on true
  where en.tienda = 'voltra' and en.categoria = 'entregado' and coalesce(en.cobrado, 0) > 0
),
c as (
  -- Pedido de Shopify por nombre '#'||número (sin borradores) y sus tags en mayúscula.
  select e.*, p.pagado_en, p.financiero,
         coalesce(p.tags_m, '{}'::text[]) as tags_m
  from e
  left join lateral (
    select sp.pagado_en, sp.raw->>'financial_status' as financiero,
           array(select upper(trim(t)) from unnest(coalesce(sp.tags, '{}'::text[])) t) as tags_m
    from public.shopify_pedidos sp
    where sp.nombre = '#' || regexp_replace(e.ref_venta, '^VT-', '', 'i') and sp.es_borrador = false
    order by sp.creado_en desc nulls last limit 1
  ) p on true
  where e.venta_anulada is null and e.ref_venta is not null
),
s as (
  select c.*,
    case
      when c.tags_m && array['SALDO_PENDIENTE', 'PAGO_PARCIAL'] then 'parcial'
      when c.tags_m && array['PAGO_VERIFICADO', 'PAGADO', 'PAGADO_QR'] or c.pago_anticipado
           or ('PAGO_ANTICIPADO_COMPROBANTE' = any(c.tags_m) and lower(coalesce(c.financiero, '')) = 'paid') then 'pagado'
      when 'CREDITO' = any(c.tags_m) then 'credito'
    end as senal,
    (select substring(t from '^SALDO_(\d+)$')::bigint from unnest(c.tags_m) t where t ~ '^SALDO_\d+$' limit 1) as saldo
  from c
),
m as (
  select s.*,
    case when s.senal = 'parcial' and s.saldo is not null then greatest(s.cobrado - s.saldo, 0) else s.cobrado end::bigint as monto_devolver,
    -- 18-12: qué dice la rendición REAL del courier (null = no hay rendición real: export, gestión o nada).
    -- Lo que el courier cobró de verdad se compara con lo que tenía que cobrar (0, o el saldo si el pago era parcial).
    case
      when s.transportadora = 'lucero' and s.fuente_plata = 'rendicion_lucero' and coalesce(s.rendido, false)
           and s.neto_depositado is not null then
        case when (case when s.senal = 'parcial' and s.saldo is not null
                        then s.neto_depositado + coalesce(s.costo_envio, 0) > s.saldo
                        else s.neto_depositado > 0 end) then 'cobro' else 'no_cobro' end
      when s.transportadora = 'pap' and s.cobro_efectivo_rendicion is not null then
        case when (case when s.senal = 'parcial' and s.saldo is not null
                        then s.cobro_efectivo_rendicion > s.saldo
                        else s.cobro_efectivo_rendicion > 0 end) then 'cobro' else 'no_cobro' end
    end as rendicion_dice
  from s
  where s.senal in ('pagado', 'parcial')
),
u as (
  -- Un renglón por pedido (si hubo reenvío, la entrega más nueva).
  select distinct on (m.ref_venta)
    m.ref_venta as ref,
    '#' || regexp_replace(m.ref_venta, '^VT-', '', 'i') as pedido,
    m.transportadora as courier,
    coalesce(nullif(trim(m.guia_transportadora), ''),
             case when trim(coalesce(m.nro_guia_pap, '')) <> '' and m.nro_guia_pap !~* '^L-VT-' then trim(m.nro_guia_pap) end) as guia,
    m.fecha_entrega,
    coalesce(m.rendido, false) as rendido,
    m.fecha_rendido,
    m.cobrado::bigint as cobrado,
    m.saldo,
    case when d.devuelto_en is not null and m.rendicion_dice = 'no_cobro' and not coalesce(d.de_mas_resuelto, false)
         then d.monto::bigint else m.monto_devolver end as monto_devolver,
    m.pagado_en,
    (d.devuelto_en is not null) as devuelta,
    d.devuelto_en,
    coalesce(d.nota, case when m.rendicion_dice = 'no_cobro' and d.devuelto_en is null then
      'No fue doble cobro (automático): la rendición de ' || case m.transportadora when 'pap' then 'PaP lo rindió como transferencia, sin cobro en efectivo'
        else 'Lucero depositó ' || case when m.neto_depositado < 0 then '−' else '' end || '₲'
          || replace(to_char(abs(coalesce(m.neto_depositado, 0)), 'FM999,999,999,990'), ',', '.') || ' (solo descontó el flete)' end
      || '. Pedir la guía en ₲0 si sigue figurando cobrada.' end) as nota,
    -- 18-12: "Devolver" SOLO con la rendición real. Sin ella, la planilla/export repite el monto de la guía aunque no se
    -- haya cobrado: si pagó el día de la entrega o después → pedir la guía en ₲0; si pagó antes → verificar.
    case
      when d.devuelto_en is not null and m.rendicion_dice = 'no_cobro' and not coalesce(d.de_mas_resuelto, false) then 'devuelto_de_mas'
      when m.rendicion_dice = 'cobro' then 'devolver'
      when m.rendicion_dice = 'no_cobro' then 'no_doble_cobro'
      when m.pagado_en is not null and m.fecha_entrega is not null
           and (m.pagado_en at time zone 'America/Asuncion')::date >= m.fecha_entrega then 'pedir_cobrado_0'
      else 'verificar'
    end as accion,
    m.rendicion_dice,
    m.neto_depositado::bigint as neto_depositado,
    m.fuente_plata,
    coalesce(m.fecha_rendido, m.fecha_entrega) as fecha_corte
  from m
  left join public.devoluciones_cliente d on d.ref = m.ref_venta
  where m.monto_devolver > 0 and not coalesce(d.no_doble_cobro, false)
  order by m.ref_venta, m.fecha_entrega desc nulls last, m.created_at desc nulls last
)
(
select ref, pedido, courier, guia, fecha_entrega, rendido, fecha_rendido, cobrado, saldo, monto_devolver, pagado_en, devuelta,
       devuelto_en, nota, accion, rendicion_dice, neto_depositado, fuente_plata
from u
-- Los "no fue doble cobro" automáticos se muestran 30 días (para que se vea por qué salieron) y después desaparecen.
where not (accion = 'no_doble_cobro' and fecha_corte is not null and fecha_corte < (now() at time zone 'America/Asuncion')::date - 30)
)
union all
-- 02-12: DEVUELTO DE MÁS. Se marcó devuelta y después la rendición del courier dijo que no cobró (cobrado 0): Enrique
-- devolvió plata que el cliente no había pagado dos veces (VT-1239 y VT-1256, ₲158.000 cada uno, devueltos el 23-11).
(
select distinct on (d.ref)
  d.ref,
  '#' || regexp_replace(d.ref, '^VT-', '', 'i') as pedido,
  en.transportadora as courier,
  coalesce(nullif(trim(en.guia_transportadora), ''),
           case when trim(coalesce(en.nro_guia_pap, '')) <> '' and en.nro_guia_pap !~* '^L-VT-' then trim(en.nro_guia_pap) end) as guia,
  en.fecha_entrega,
  coalesce(en.rendido, false) as rendido,
  en.fecha_rendido,
  0::bigint as cobrado,
  null::bigint as saldo,
  d.monto::bigint as monto_devolver,
  null::timestamptz as pagado_en,
  true as devuelta,
  d.devuelto_en,
  d.nota,
  'devuelto_de_mas'::text as accion,
  'no_cobro'::text as rendicion_dice,
  en.neto_depositado::bigint as neto_depositado,
  en.fuente_plata
from public.devoluciones_cliente d
join public.entregas en on en.n_referencia = d.ref and en.tienda = 'voltra' and en.categoria = 'entregado'
where d.devuelto_en is not null and d.monto > 0 and not coalesce(d.no_doble_cobro, false) and not coalesce(d.de_mas_resuelto, false)
  and coalesce(en.rendido, false) and coalesce(en.cobrado, 0) = 0
  and not exists (select 1 from public.entregas x where x.n_referencia = d.ref and x.tienda = 'voltra' and x.categoria = 'entregado' and coalesce(x.cobrado, 0) > 0)
order by d.ref, en.fecha_rendido desc nulls last, en.created_at desc nulls last
);
comment on view public.devoluciones_doble_cobro is
  'Pagados por transferencia que el courier figura cobrado. accion: devolver (solo con la rendición real) / no_doble_cobro (la rendición real dice que no cobró) / pedir_cobrado_0 / verificar / devuelto_de_mas.';
revoke all on public.devoluciones_doble_cobro from anon, public;
grant select on public.devoluciones_doble_cobro to authenticated, service_role;

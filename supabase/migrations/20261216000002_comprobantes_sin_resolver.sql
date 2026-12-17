-- 16-12-2026 · FUNCIONES · comprobantes_sin_resolver(): pedidos con un comprobante del cliente que nadie resolvió, desde el
-- minuto 0 (encargo de administración 16-12, caso #1342: salió con cobro de ₲158.000 teniendo comprobante desde el 02-12).
-- "Comprobante" = mensaje entrante marcado por el bot con contenido.comprobante_pago_anticipado = <pedido> y que el
-- clasificador no descartó (comprobante_clasificado.es <> false). Sigue "sin resolver" mientras el pedido:
--   · no figure pagado (etiquetas PAGADO / PAGO_VERIFICADO / PAGADO_QR, financial_status paid o fila en pagos_verificados);
--   · no esté cancelado, borrador ni con la entrega terminada (ENTREGADO / RENDIDO / NO_ENTREGADO / CANCELADO);
--   · y Enrique no haya tocado "No entró · cobrar total" (eventos_crudos telegram accion:cobrar_total:<id>) DESPUÉS del
--     último comprobante (un comprobante nuevo vuelve a frenar).
-- La leen pedidos-trabados (etiqueta COMPROBANTE_SIN_VERIFICAR + re-aviso), lista-despacho y Despacho (Voltra OS).
-- Devuelve solo ids, número de pedido, fechas y la ruta del archivo (bucket privado): nada del cliente.
-- VOLVER ATRÁS: drop function if exists public.comprobantes_sin_resolver();
create or replace function public.comprobantes_sin_resolver()
returns table (shopify_order_id text, nombre text, desde timestamptz, ultimo timestamptz, storage_path text, mime text)
language sql
stable
security definer
set search_path = public
as $$
  with c as (
    select m.contenido ->> 'comprobante_pago_anticipado' as oid,
           min(m.creado_en) as desde,
           max(m.creado_en) as ultimo,
           (array_agg(m.contenido ->> 'storage_path' order by m.creado_en))[1] as storage_path,
           (array_agg(m.contenido -> 'aviso_comprobante_pendiente' ->> 'mime' order by m.creado_en))[1] as mime
    from wa_mensajes m
    where m.direccion = 'in'
      and m.contenido ? 'comprobante_pago_anticipado'
      and coalesce(m.contenido -> 'comprobante_clasificado' ->> 'es', 'true') <> 'false'
      and m.creado_en > now() - interval '120 days'
    group by 1
  )
  select p.shopify_order_id::text, p.nombre, c.desde, c.ultimo, c.storage_path, c.mime
  from c
  join shopify_pedidos p on p.shopify_order_id::text = c.oid
  where not coalesce(p.es_borrador, false)
    and (p.raw ->> 'cancelled_at') is null
    and upper(coalesce(p.estado_envio, '')) not in ('ENTREGADO', 'RENDIDO', 'NO_ENTREGADO', 'CANCELADO')
    and not (coalesce(p.tags, '{}'::text[]) && array['PAGADO', 'PAGO_VERIFICADO', 'PAGADO_QR'])
    and lower(coalesce(p.raw ->> 'financial_status', '')) <> 'paid'
    and not exists (select 1 from pagos_verificados v where v.shopify_order_id = p.shopify_order_id)
    and not exists (
      select 1 from eventos_crudos e
      where e.fuente = 'telegram'
        and e.id_externo = 'accion:cobrar_total:' || p.shopify_order_id::text
        and e.recibido_en >= c.ultimo
    )
$$;

revoke all on function public.comprobantes_sin_resolver() from public, anon;
grant execute on function public.comprobantes_sin_resolver() to authenticated, service_role;

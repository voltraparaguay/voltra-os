// 16-12-2026 (#1342, encargo de administración): comprobante del cliente sin "Recibido" ni "No entró · cobrar total".
// La base lo sabe desde el minuto 0 (función comprobantes_sin_resolver()); pedidos-trabados además pone la etiqueta
// COMPROBANTE_SIN_VERIFICAR en Shopify. Despacho usa las dos cosas: un pedido así NO se imprime hasta que Enrique
// decida con los botones del aviso de Telegram (Recibido = cobrar 0 · No entró = cobrar total). Nunca se elige solo.
export const TAG_COMPROBANTE = 'COMPROBANTE_SIN_VERIFICAR'
const TAGS = ['comprobante_sin_verificar', 'pago_anticipado_comprobante'] // la nueva y la vieja (el bot ya no pone la vieja)

const listaTags = (t) => (Array.isArray(t) ? t : String(t || '').split(',')).map(x => String(x).trim()).filter(Boolean)

/** true si las etiquetas (texto "A, B" o lista) dicen comprobante sin resolver. */
export function tieneComprobanteSinResolver(tags) {
  return listaTags(tags).some(x => TAGS.includes(x.toLowerCase()))
}

/** Las mismas etiquetas con COMPROBANTE_SIN_VERIFICAR agregada (mismo formato: texto o lista). */
export function conTagComprobante(tags) {
  const l = listaTags(tags)
  if (l.some(x => x.toUpperCase() === TAG_COMPROBANTE)) return tags
  return Array.isArray(tags) ? [...l, TAG_COMPROBANTE] : [...l, TAG_COMPROBANTE].join(', ')
}

/** Ids (texto) de pedidos con comprobante sin resolver. Si la consulta falla, conjunto vacío: vale la etiqueta. */
export async function idsComprobantesSinResolver(cliente) {
  try {
    const { data, error } = await cliente.rpc('comprobantes_sin_resolver')
    if (error) throw error
    return new Set((data || []).map(x => String(x.shopify_order_id)))
  } catch (e) {
    console.warn('Despacho: comprobantes_sin_resolver falló (vale solo la etiqueta):', e?.message || e)
    return new Set()
  }
}

/** Marca en memoria (no toca la base) las filas de shopify_pedidos cuyos ids vienen en `ids`: raw.tags y/o tags. */
export function marcarFilasComprobante(filas, ids) {
  if (!ids?.size) return filas
  for (const f of filas || []) {
    if (!ids.has(String(f.shopify_order_id))) continue
    if (f.raw && typeof f.raw === 'object') f.raw = { ...f.raw, tags: conTagComprobante(f.raw.tags) }
    if ('tags' in f) f.tags = conTagComprobante(f.tags)
  }
  return filas
}

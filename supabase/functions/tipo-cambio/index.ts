// Edge Function "tipo-cambio": trae el tipo de cambio del día que publica SUNAT.
//  POST { accion: 'cola' }   → programada (pg_cron), con cabecera x-cron-secret. Si el día ya está, no consulta
//  POST { accion: 'traer' }  → desde Contabilidad › Tipo de cambio (ADMIN o CONTABILIDAD)
// Nunca pisa lo que Contabilidad escribió a mano: lo decide la base (_tc_sunat).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { leerSunat } from './leer.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const PAGINA = 'https://www.sunat.gob.pe/a/txt/tipoCambio.txt';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

async function traer() {
  let texto: string;
  try {
    const r = await fetch(PAGINA, { signal: AbortSignal.timeout(15_000), headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) return { error: `SUNAT no respondió (${r.status}). Intente más tarde o escríbalo a mano` };
    texto = (await r.text()).slice(0, 500);
  } catch { return { error: 'SUNAT no respondió. Intente más tarde o escríbalo a mano' }; }
  const dia = leerSunat(texto);
  if (!dia) return { error: 'SUNAT respondió algo que no es un tipo de cambio. Escríbalo a mano' };
  const { data, error } = await db.rpc('_tc_sunat', { p_fecha: dia.fecha, p_compra: dia.compra, p_venta: dia.venta });
  if (error) return { error: error.message };
  return { ...dia, resultado: data as 'NUEVO' | 'IGUAL' | 'CORREGIDO' | 'SE_RESPETA_MANUAL' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* vacío */ }
  try {
    if (body?.accion === 'cola') {
      const { data: ok } = await db.rpc('sunat_cron_ok', { p_clave: req.headers.get('x-cron-secret') ?? '' });
      if (!ok) return json({ error: 'No autorizado' }, 401);
      const { data: ya } = await db.from('tipos_cambio').select('fecha').eq('fecha', hoyLima()).maybeSingle();
      return json(ya ? { resultado: 'YA_ESTABA' } : await traer());
    }
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await db.auth.getUser(jwt);
    if (!auth?.user) return json({ error: 'Inicie sesión' }, 401);
    const { data: u } = await db.from('users').select('role, active').eq('id', auth.user.id).maybeSingle();
    if (!u?.active || !['ADMIN', 'CONTABILIDAD'].includes(u.role)) return json({ error: 'Solo Contabilidad registra el tipo de cambio' }, 403);
    if (body?.accion === 'traer') return json(await traer());
    return json({ error: 'Acción no válida' }, 400);
  } catch (e) {
    console.error('tipo-cambio', (e as Error).message);
    return json({ error: 'No se pudo consultar. Intente de nuevo' }, 500);
  }
});

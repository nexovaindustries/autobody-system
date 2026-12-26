// Edge Function "ruc": razón social, estado y condición de un RUC.
// SUNAT no ofrece un servicio público para programas: se usa apis.net.pe (Decolecta), que tiene plan gratuito.
//  · RUC_API_TOKEN clave del proveedor (viaja como Bearer; nunca se devuelve ni se escribe en los registros). Sin ella responde "no activada"
//  · RUC_API_URL   solo para usar otro proveedor: dirección https con {ruc} donde va el número
//  · RUC_LIMITE_DIA consultas por día (100 si no se indica). Lo consultado en los últimos 7 días no gasta cupo
// Al proveedor solo se le envía el RUC, que es un dato público. No acepta DNI.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ROLES = ['ADMIN', 'CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA'];
const URL_BASE = 'https://api.decolecta.com/v1/sunat/ruc?numero={ruc}';
const VIGENCIA_MS = 7 * 86_400_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function rucValido(r: string) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(r)) return false;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((a, f, i) => a + f * Number(r[i]), 0);
  return (11 - (suma % 11)) % 10 === Number(r[10]);
}
/** Cada proveedor nombra distinto los mismos datos. */
export function leerDatos(ruc: string, x: any) {
  const d = x?.data ?? x?.result ?? x ?? {};
  const t = (...ks: string[]) => { for (const k of ks) if (typeof d[k] === 'string' && d[k].trim()) return d[k].trim().replace(/\s+/g, ' ').slice(0, 300); return null; };
  const razon_social = t('razon_social', 'razonSocial', 'nombre_o_razon_social', 'nombre');
  return razon_social ? { ruc, razon_social, estado: t('estado'), condicion: t('condicion'), direccion: t('direccion_completa', 'direccion', 'domicilio_fiscal') } : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: quien, error: errQuien } = await admin.auth.getUser(jwt);
    if (errQuien || !quien?.user) return json({ error: 'No autorizado' }, 401);
    const { data: yo } = await admin.from('users').select('role, active').eq('id', quien.user.id).maybeSingle();
    if (!yo?.active || !ROLES.includes(yo.role)) return json({ error: 'Sin permiso' }, 403);

    const ruc = String((await req.json().catch(() => ({})))?.ruc ?? '').trim();
    if (!rucValido(ruc)) return json({ error: 'El RUC no es válido' });
    const { data: previo } = await admin.from('ruc_consultas').select('datos, consultado_en').eq('ruc', ruc).maybeSingle();
    if (previo && Date.now() - Date.parse(previo.consultado_en) < VIGENCIA_MS) return json({ datos: previo.datos });

    const url = Deno.env.get('RUC_API_URL') || URL_BASE, token = Deno.env.get('RUC_API_TOKEN') ?? '';
    if (!token || !url.startsWith('https://') || !url.includes('{ruc}')) return json({ error: 'La consulta automática todavía no está activada' });
    const { data: hayCupo, error: errCupo } = await admin.rpc('_ruc_reservar', { p_limite: Number(Deno.env.get('RUC_LIMITE_DIA')) || 100 });
    if (errCupo) throw errCupo;
    if (!hayCupo) return json({ error: 'Se llegó al límite de consultas de hoy' });

    const r = await fetch(url.replaceAll('{ruc}', ruc), { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (r.status === 404 || r.status === 422) return json({ error: 'El servicio no encontró ese RUC' });
    if (r.status === 402) return json({ error: 'Se terminaron las consultas del plan' });
    if (r.status === 429) return json({ error: 'El servicio llegó a su límite de consultas: intente más tarde' });
    if (!r.ok) { console.error('ruc: el proveedor respondió', r.status); return json({ error: 'El servicio de consulta no respondió bien' }); }
    const datos = leerDatos(ruc, await r.json().catch(() => null));
    if (!datos) return json({ error: 'El servicio no encontró ese RUC' });
    await admin.from('ruc_consultas').upsert({ ruc, datos, consultado_en: new Date().toISOString() });
    return json({ datos });
  } catch (e) {
    console.error('ruc:', (e as Error)?.name);
    return json({ error: 'No se pudo consultar ahora' });
  }
});

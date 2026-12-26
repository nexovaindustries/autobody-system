// Edge Function "sunat": envía comprobantes a SUNAT y guarda XML firmado + CDR.
//  POST { accion: 'enviar', id }  → desde la app (usuario con rol ADMIN/CONTABILIDAD/VENTAS/GERENCIA)
//  POST { accion: 'baja', id }    → envía o consulta la baja pedida con anular_comprobante
//  POST { accion: 'cola' }        → programada (pg_cron), con cabecera x-cron-secret
//  POST { accion: 'estado' }      → ¿está configurado el certificado? (sin datos sensibles)
// Secretos (Supabase → Edge Functions → Secrets): SUNAT_PFX_BASE64, SUNAT_PFX_CLAVE, SUNAT_SOL_USUARIO, SUNAT_SOL_CLAVE
// Opcional: SUNAT_ENDPOINT (por defecto producción).
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as S from './sunat.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PRODUCCION = 'https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService';
const MAX_INTENTOS = 20;

let certCache: S.Certificado | null = null;
function credenciales(): { cred: S.Credenciales; cert: S.Certificado } | null {
  const pfx = Deno.env.get('SUNAT_PFX_BASE64'), clave = Deno.env.get('SUNAT_PFX_CLAVE');
  const usuario = Deno.env.get('SUNAT_SOL_USUARIO'), sol = Deno.env.get('SUNAT_SOL_CLAVE');
  if (!pfx || clave === undefined || !usuario || !sol) return null;
  certCache ??= S.leerPfx(pfx, clave);
  return { cred: { pfxBase64: '', pfxClave: '', solUsuario: usuario, solClave: sol, endpoint: Deno.env.get('SUNAT_ENDPOINT') || PRODUCCION }, cert: certCache };
}

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function empresa(): Promise<S.Empresa> {
  const { data } = await db.from('settings').select('value').eq('key', 'empresa').maybeSingle();
  const v = (data?.value ?? {}) as Record<string, string>;
  if (!v.ruc || !v.razon_social) throw new Error('Faltan RUC y razón social en Configuración');
  return { ruc: v.ruc, razon_social: v.razon_social, nombre_comercial: v.nombre_comercial, direccion: v.direccion_fiscal || v.direccion,
    ubigeo: v.ubigeo, departamento: v.departamento, provincia: v.provincia, distrito: v.distrito };
}

async function cuentaDetraccion(): Promise<string> {
  const { data } = await db.from('settings').select('value').eq('key', 'sunat').maybeSingle();
  return ((data?.value as any)?.detraccion?.cuenta_bn ?? '').trim();
}

/** Toma el comprobante para enviarlo (evita envíos dobles) y lo procesa. */
async function procesar(id: string): Promise<Record<string, unknown>> {
  const conf = credenciales();
  if (!conf) {
    await db.from('invoices').update({ sunat_ultimo_error: 'Falta configurar el certificado digital y la clave SOL' }).eq('id', id).eq('sunat_estado', 'PENDIENTE');
    return { id, estado: 'PENDIENTE', descripcion: 'Falta configurar el certificado digital y la clave SOL' };
  }
  const hace10 = new Date(Date.now() - 10 * 60_000).toISOString();
  // Sin filtro .or(): PostgREST actualiza, pero no devuelve la fila si el .or() usa la columna que cambia
  const tomar = () => db.from('invoices').update({ sunat_estado: 'ENVIADO', sunat_enviado_at: new Date().toISOString() }).eq('id', id).eq('estado', 'REGISTRADO');
  let { data: inv, error: eTomar } = await tomar().eq('sunat_estado', 'PENDIENTE').select('*').maybeSingle();
  if (!inv && !eTomar) ({ data: inv, error: eTomar } = await tomar().eq('sunat_estado', 'ENVIADO').lt('sunat_enviado_at', hace10).select('*').maybeSingle());
  if (eTomar) throw new Error(eTomar.message);
  if (!inv) {
    const { data: actual } = await db.from('invoices').select('sunat_estado, sunat_descripcion').eq('id', id).maybeSingle();
    return { id, estado: actual?.sunat_estado ?? 'NO_EXISTE', descripcion: actual?.sunat_descripcion ?? 'No está en cola' };
  }
  try {
    const [emp, { data: items }, cuentaBn] = await Promise.all([
      empresa(),
      db.from('invoice_items').select('*').eq('invoice_id', id).order('item'),
      cuentaDetraccion(),
    ]);
    let referencia: S.Comprobante['referencia'];
    if (inv.tipo === '07' && inv.referencia_id) {
      const { data: ref } = await db.from('invoices').select('tipo, serie, numero').eq('id', inv.referencia_id).single();
      referencia = { tipo: ref!.tipo, serie: ref!.serie, numero: ref!.numero };
    }
    const lineas: S.LineaCpe[] = (items?.length ? items : [{ descripcion: 'SERVICIO', cantidad: 1, unidad: 'ZZ', valor_unitario: inv.base, base: inv.base, igv: inv.igv, total: inv.total }])
      .map((l: any) => ({ descripcion: l.descripcion, codigo: l.codigo ?? undefined, cantidad: Number(l.cantidad), unidad: l.unidad,
        valor_unitario: Number(l.valor_unitario), base: Number(l.base), igv: Number(l.igv), total: Number(l.total) }));
    const hora = inv.hora_emision || new Date(new Date(inv.created_at).getTime() - 5 * 3600e3).toISOString().slice(11, 19);
    const c: S.Comprobante = {
      tipo: inv.tipo, serie: inv.serie, numero: inv.numero, fecha: inv.fecha_emision, hora, moneda: inv.moneda,
      receptor: { tipo_doc: inv.receptor_tipo_doc || (inv.receptor_doc?.length === 11 ? '6' : inv.receptor_doc?.length === 8 ? '1' : '0'),
        numero: inv.receptor_doc || '00000000', nombre: inv.receptor_nombre, direccion: inv.receptor_direccion ?? undefined },
      base: Number(inv.base), igv: Number(inv.igv), total: Number(inv.total),
      forma_pago: inv.forma_pago, cuotas: (inv.cuotas ?? undefined)?.map((q: any) => ({ monto: Number(q.monto), vence: q.vence })),
      detraccion: inv.detraccion_monto && cuentaBn ? { codigo: inv.detraccion_codigo || '020', porcentaje: Number(inv.detraccion_porcentaje), monto_pen: Number(inv.detraccion_monto), cuenta: cuentaBn } : undefined,
      orden_compra: inv.orden_compra ?? undefined,
      lineas, referencia, nc_codigo: inv.nc_codigo ?? undefined, motivo: inv.motivo ?? undefined,
    };

    const r = await S.enviar(emp, c, conf.cred, conf.cert);
    const carpeta = `${String(inv.fecha_emision).slice(0, 4)}/${String(inv.fecha_emision).slice(5, 7)}`;
    const xmlPath = `${carpeta}/${r.nombre}.xml`;
    await db.storage.from('cpe').upload(xmlPath, new Blob([r.xml], { type: 'application/xml' }), { upsert: true });
    let cdrPath: string | null = inv.cdr_path;
    if (r.cdrZip) {
      cdrPath = `${carpeta}/R-${r.nombre}.zip`;
      await db.storage.from('cpe').upload(cdrPath, new Blob([r.cdrZip], { type: 'application/zip' }), { upsert: true });
    }
    const aceptado = r.estado === 'ACEPTADO';
    await db.from('invoices').update({
      sunat_estado: r.estado,
      sunat_intentos: (inv.sunat_intentos ?? 0) + 1,
      sunat_codigo: r.codigo,
      sunat_descripcion: r.descripcion,
      sunat_notas: r.notas.length ? r.notas : null,
      sunat_ultimo_error: aceptado ? null : `${r.codigo} - ${r.descripcion}`.slice(0, 1000),
      sunat_aceptado_at: aceptado ? new Date().toISOString() : null,
      hash: r.hash, xml_path: xmlPath, cdr_path: cdrPath,
    }).eq('id', id);
    return { id, estado: r.estado, codigo: r.codigo, descripcion: r.descripcion, notas: r.notas };
  } catch (e) {
    // Error nuestro (datos, configuración): vuelve a la cola con el detalle
    const msg = (e as Error).message;
    await db.from('invoices').update({ sunat_estado: 'PENDIENTE', sunat_intentos: (inv.sunat_intentos ?? 0) + 1, sunat_ultimo_error: msg.slice(0, 1000) }).eq('id', id);
    return { id, estado: 'PENDIENTE', descripcion: msg };
  }
}

async function cola(): Promise<Record<string, unknown>[]> {
  const hace10 = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data } = await db.from('invoices').select('id, sunat_estado, sunat_intentos, sunat_enviado_at')
    .eq('estado', 'REGISTRADO').or(`sunat_estado.eq.PENDIENTE,and(sunat_estado.eq.ENVIADO,sunat_enviado_at.lt.${hace10})`)
    .lt('sunat_intentos', MAX_INTENTOS).order('created_at').limit(25);
  const ahora = Date.now();
  const listos = (data ?? []).filter(i => {
    // Reintentos espaciados: 0, 5, 10, 20, 40… minutos (máximo 6 horas)
    if (!i.sunat_enviado_at || !i.sunat_intentos) return true;
    const espera = Math.min(360, 5 * 2 ** Math.max(0, i.sunat_intentos - 1)) * 60_000;
    return ahora - new Date(i.sunat_enviado_at).getTime() >= espera;
  });
  const out = [];
  for (const i of listos) out.push(await procesar(i.id));
  return out;
}

const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

/** Baja de un comprobante aceptado: la primera vez la envía; después consulta el ticket.
 *  El identificador se guarda antes de enviar, para que un reintento no cree una segunda baja. */
async function baja(id: string): Promise<Record<string, unknown>> {
  const conf = credenciales();
  if (!conf) return { id, baja: 'PENDIENTE', descripcion: 'Falta configurar el certificado digital y la clave SOL' };
  // Toma el turno: evita que la cola y la app la envíen a la vez
  const hace1 = new Date(Date.now() - 60_000).toISOString();
  const tomar = () => db.from('invoices').update({ baja_intento_at: new Date().toISOString() })
    .eq('id', id).eq('estado', 'REGISTRADO').in('baja_estado', ['PENDIENTE', 'ENVIADA']);
  let { data: inv, error: eTomar } = await tomar().is('baja_intento_at', null).select('*').maybeSingle();
  if (!inv && !eTomar) ({ data: inv, error: eTomar } = await tomar().lt('baja_intento_at', hace1).select('*').maybeSingle());
  if (eTomar) throw new Error(eTomar.message);
  if (!inv) {
    const { data: a } = await db.from('invoices').select('estado, baja_estado, baja_error').eq('id', id).maybeSingle();
    return { id, baja: a?.baja_estado ?? null, descripcion: a?.baja_error ?? (a?.estado === 'ANULADO' ? 'Anulado' : 'En trámite: consulte de nuevo en un minuto') };
  }
  const emp = await empresa();
  let ticket: string = inv.baja_ticket ?? '';
  if (inv.baja_estado === 'PENDIENTE') {
    let ref: S.Baja['referencia'];
    if (inv.tipo === '07' && inv.referencia_id) {
      const { data } = await db.from('invoices').select('tipo, serie, numero').eq('id', inv.referencia_id).single();
      ref = { tipo: data!.tipo, serie: data!.serie, numero: data!.numero };
    }
    const clase: 'RA' | 'RC' = inv.tipo === '03' || ref?.tipo === '03' ? 'RC' : 'RA';
    let ident: string = inv.baja_identificador ?? '';
    if (!ident) {
      const dia = hoyLima().replace(/-/g, '');
      const { data: n, error } = await db.rpc('siguiente_correlativo', { p_clave: `BAJA-${clase}-${dia}` });
      if (error || !n) throw new Error(error?.message ?? 'No se pudo numerar la baja');
      ident = `${clase}-${dia}-${n}`;
      const { error: e2 } = await db.from('invoices').update({ baja_identificador: ident }).eq('id', id);
      if (e2) throw new Error(e2.message);
    }
    const [, dia, correlativo] = ident.split('-');
    const r = await S.enviarBaja(emp, {
      clase, correlativo: Number(correlativo), fecha_envio: `${dia.slice(0, 4)}-${dia.slice(4, 6)}-${dia.slice(6)}`, fecha_documento: inv.fecha_emision,
      tipo: inv.tipo, serie: inv.serie, numero: inv.numero, motivo: inv.baja_motivo ?? 'ANULACION', moneda: inv.moneda,
      base: Number(inv.base), igv: Number(inv.igv), total: Number(inv.total),
      receptor: { tipo_doc: inv.receptor_tipo_doc || '0', numero: inv.receptor_doc || '00000000' }, referencia: ref,
    }, conf.cred, conf.cert);
    await db.storage.from('cpe').upload(`${hoyLima().slice(0, 4)}/bajas/${r.nombre}.xml`, new Blob([r.xml], { type: 'application/xml' }), { upsert: true });
    if (!r.ticket) {
      const detalle = `${r.codigo} - ${r.descripcion}`.slice(0, 1000);
      // Un rechazo es definitivo; lo demás (red, servicio caído) se reintenta
      await db.from('invoices').update({ baja_estado: r.rechazada ? 'RECHAZADA' : 'PENDIENTE', baja_error: detalle, baja_intentos: inv.baja_intentos + 1 }).eq('id', id);
      return { id, baja: r.rechazada ? 'RECHAZADA' : 'PENDIENTE', descripcion: detalle };
    }
    ticket = r.ticket;
    const { error } = await db.from('invoices').update({ baja_estado: 'ENVIADA', baja_ticket: ticket, baja_error: null, baja_intentos: 0 }).eq('id', id);
    if (error) throw new Error(`SUNAT recibió la baja (ticket ${ticket}) pero no se pudo guardar: ${error.message}`);
    await new Promise(ok => setTimeout(ok, 3000));
  }
  const c = await S.consultarTicket(emp.ruc, ticket, conf.cred);
  if (c.estado === 'EN_PROCESO') {
    await db.from('invoices').update({ baja_intentos: inv.baja_intentos + 1, baja_error: c.codigo === '98' ? null : `${c.codigo} - ${c.descripcion}`.slice(0, 1000) }).eq('id', id);
    return { id, baja: 'ENVIADA', descripcion: c.descripcion };
  }
  if (c.cdrZip) await db.storage.from('cpe').upload(`${hoyLima().slice(0, 4)}/bajas/R-${inv.baja_identificador ?? ticket}.zip`, new Blob([c.cdrZip], { type: 'application/zip' }), { upsert: true });
  const { error } = await db.rpc('comprobante_baja_resultado', { p_id: id, p_aceptada: c.estado === 'ACEPTADA', p_detalle: `${c.codigo} - ${c.descripcion}` });
  if (error) throw new Error(`SUNAT respondió ${c.estado}, pero no se pudo registrar: ${error.message}`);
  return { id, baja: c.estado, descripcion: c.descripcion };
}

async function colaBajas(): Promise<Record<string, unknown>[]> {
  const { data } = await db.from('invoices').select('id').eq('estado', 'REGISTRADO').in('baja_estado', ['PENDIENTE', 'ENVIADA'])
    .lt('baja_intentos', 200).order('baja_intento_at', { nullsFirst: true }).limit(10);
  const out = [];
  for (const i of data ?? []) {
    try { out.push(await baja(i.id)); } catch (e) { out.push({ id: i.id, error: (e as Error).message }); }
  }
  return out;
}

const ROLES = ['ADMIN', 'CONTABILIDAD', 'VENTAS', 'GERENCIA'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* vacío */ }

  try {
    if (body.accion === 'cola') {
      const secreto = req.headers.get('x-cron-secret') ?? '';
      const { data: ok } = await db.rpc('sunat_cron_ok', { p_clave: secreto });
      if (!ok) return json({ error: 'No autorizado' }, 401);
      return json({ procesados: await cola(), bajas: await colaBajas() });
    }

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await db.auth.getUser(jwt);
    if (!auth?.user) return json({ error: 'Inicie sesión' }, 401);
    const { data: u } = await db.from('users').select('role, active').eq('id', auth.user.id).maybeSingle();
    if (!u?.active || !ROLES.includes(u.role)) return json({ error: 'Sin permiso para enviar a SUNAT' }, 403);

    if (body.accion === 'estado') {
      const conf = credenciales();
      return json({ configurado: !!conf, endpoint: conf?.cred.endpoint === PRODUCCION ? 'PRODUCCION' : conf ? 'PRUEBAS' : null,
        certificado: conf ? { sujeto: conf.cert.sujeto, vence: conf.cert.vence } : null });
    }
    if (body.accion === 'probar_sol') {
      // Solo verifica el usuario y la clave SOL: no emite ni registra ningún comprobante
      const conf = credenciales();
      if (!conf) return json({ ok: false, descripcion: 'Falta configurar el certificado digital y la clave SOL' });
      const emp = await empresa();
      const u = conf.cred.solUsuario, limpio = S.usuarioSol(emp.ruc, u), c = conf.cred.solClave;
      // Diagnóstico sin datos sensibles: nunca devuelve el usuario ni la clave
      const usuario = { largo: limpio.length, venia_con_ruc: u.replace(/\s+/g, '').toUpperCase().startsWith(emp.ruc), tenia_espacios: /\s/.test(u),
        tenia_minusculas: u !== u.toUpperCase(), clave_con_espacios_al_borde: c !== c.trim() };
      return json({ ...(await S.probarCredenciales(emp.ruc, conf.cred)), usuario });
    }
    if (body.accion === 'enviar' && typeof body.id === 'string') {
      // Reintento manual de un comprobante observado: vuelve a la cola
      await db.from('invoices').update({ sunat_estado: 'PENDIENTE' }).eq('id', body.id).eq('sunat_estado', 'OBSERVADO');
      return json(await procesar(body.id));
    }
    if (body.accion === 'baja' && typeof body.id === 'string') {
      if (!['ADMIN', 'CONTABILIDAD'].includes(u.role)) return json({ error: 'Solo Contabilidad da de baja comprobantes' }, 403);
      return json(await baja(body.id));
    }
    return json({ error: 'Acción no válida' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

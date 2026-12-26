import { create } from 'zustand';
import { toast } from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/lib/queryClient';
import * as almacen from './almacen';
import { enLinea, esSinRed, usuarioActual, SIN_INTERNET } from './red';

export type TipoOp = 'INGRESO' | 'PROFORMA' | 'ETAPA';
export interface Archivo { nombre: string; tipo: string; blob: Blob; meta?: Record<string, unknown> }
/** `vista`: el documento tal como se imprime mientras no tiene número definitivo. */
interface Contenido { titulo: string; payload: any; vista?: any }
interface Registro {
  id: string; usuario: string; tipo: TipoOp; creado: number; provisional: string;
  estado: 'PENDIENTE' | 'CONFLICTO' | 'ERROR'; error?: string; intentos: number;
  contenido: almacen.Cifrado;
  archivos: { nombre: string; tipo: string; cifrado: almacen.Cifrado; meta?: Record<string, unknown>; subido?: boolean }[];
  resultado?: any;           // ya registrado en la base: solo faltan fotos
  sinConexion?: boolean;     // se hizo sin internet: se respeta su hora y su número provisional
}
export interface Pendiente extends Omit<Registro, 'contenido' | 'archivos'> { titulo: string; payload: any; vista?: any; faltan: number }

/** `resueltos`: identificador local → lo que quedó registrado en la base (para lo que dependía de ese registro). */
export const useCola = create<{ pendientes: Pendiente[]; deOtros: number; enviando: boolean; resueltos: Record<string, any> }>(() => ({ pendientes: [], deOtros: 0, enviando: false, resueltos: {} }));

export async function refrescarCola() {
  try {
    const filas = await almacen.todos<Registro>('cola');
    const mias = filas.filter(f => f.usuario === usuarioActual()).sort((a, b) => a.creado - b.creado);
    const pendientes = await Promise.all(mias.map(async ({ contenido, archivos, ...r }) => ({
      ...r, ...(await almacen.descifrarJson<Contenido>(contenido)), faltan: archivos.filter(a => !a.subido).length })));
    useCola.setState({ pendientes, deOtros: filas.length - mias.length });
  } catch { /* sin almacén local */ }
}

export interface Envio<T = any> { enviado: boolean; id: string; provisional: string; creado: number; resultado?: T; fotosPendientes?: number }

/** Guarda la operación en el equipo y la envía. Si no hay internet queda pendiente y se envía sola después.
 *  El identificador es el mismo en todos los intentos: la base la registra una sola vez.
 *  Lanza Error si el sistema la rechaza (falta un dato, sin permiso, conflicto): entonces no queda pendiente. */
export async function enviar<T = any>(tipo: TipoOp, titulo: string, payload: any, archivos: Archivo[] = [], vista?: (provisional: string) => any): Promise<Envio<T>> {
  const usuario = usuarioActual();
  if (!usuario) throw new Error('La sesión no está lista. Vuelve a abrir la aplicación');
  if (!enLinea() && !(await almacen.hayDisco())) throw new Error('Este navegador no permite guardar registros en el equipo. Hace falta internet para registrar');
  const id = crypto.randomUUID();
  const creado = Date.now();
  const provisional = `PROV-${id.slice(0, 6).toUpperCase()}`;
  const reg: Registro = {
    id, usuario, tipo, creado, provisional, estado: 'PENDIENTE', intentos: 0, sinConexion: !enLinea(),
    contenido: await almacen.cifrarJson({ titulo, payload, vista: vista?.(provisional) } satisfies Contenido),
    archivos: await Promise.all(archivos.map(async a => ({ nombre: a.nombre, tipo: a.tipo, meta: a.meta, cifrado: await almacen.cifrar(await a.blob.arrayBuffer()) }))),
  };
  try { await almacen.guardar('cola', id, reg); } catch {
    throw new Error('Este equipo no tiene espacio para guardar el registro. Libera espacio y vuelve a intentarlo');
  }
  void navigator.storage?.persist?.().catch(() => false);
  if (enLinea()) {
    // Con señal muy mala no se deja esperando: pasa a pendiente y sigue enviándose por detrás
    const fin = await Promise.race([sincronizar(id), new Promise<null>(r => setTimeout(() => r(null), 45_000))]);
    const mio = fin?.get(id);
    if (mio?.error) { await almacen.borrar('cola', id); await refrescarCola(); throw new Error(mio.error.replace(/^CONFLICTO: /, '')); }
    if (mio?.resultado) return { enviado: true, id, provisional, creado, resultado: mio.resultado, fotosPendientes: mio.faltan };
    const r = await almacen.leer<Registro>('cola', id);
    if (r) { r.sinConexion = true; await almacen.guardar('cola', id, r); }
  }
  await refrescarCola();
  return { enviado: false, id, provisional, creado };
}

type Resultado = { resultado?: any; faltan?: number; error?: string };
let enCurso: Promise<Map<string, Resultado>> | null = null;

/** Envía en orden todo lo pendiente del usuario. Una sola pestaña a la vez. */
export function sincronizar(directo?: string): Promise<Map<string, Resultado>> {
  if (enCurso) return directo ? enCurso.then(m => m.has(directo) ? m : sincronizar(directo)) : enCurso;
  const tarea = async () => {
    const hechos = new Map<string, Resultado>();
    const detenidos = new Set<string>();
    const usuario = usuarioActual();
    if (!usuario) return hechos;
    useCola.setState({ enviando: true });
    try {
      const filas = (await almacen.todos<Registro>('cola')).filter(f => f.usuario === usuario).sort((a, b) => a.creado - b.creado);
      for (const f of filas) {
        if (f.estado !== 'PENDIENTE') { detenidos.add(f.id); continue; }
        // Una proforma espera a que su ingreso (también hecho sin internet) quede registrado
        if (f.tipo === 'PROFORMA' && detenidos.size) {
          const { payload } = await almacen.descifrarJson<Contenido>(f.contenido);
          if (detenidos.has(payload.checkin_op) && !payload.forzar) { detenidos.add(f.id); continue; }
        }
        const r = await procesar(f);
        if (r === 'SIN_RED') break;      // se respeta el orden: se sigue cuando vuelva
        hechos.set(f.id, r);
        if (r.error) detenidos.add(f.id);
      }
    } finally { useCola.setState({ enviando: false }); await refrescarCola(); }
    if (hechos.size) void queryClient.invalidateQueries();
    return hechos;
  };
  enCurso = (navigator.locks ? navigator.locks.request('autobody-cola', tarea) as unknown as Promise<Map<string, Resultado>> : tarea()).finally(() => { enCurso = null; });
  return enCurso;
}

const reintentable = (error: any, estado?: number) =>
  esSinRed(error) || estado === 0 || estado === 401 || estado === 408 || estado === 429 || (estado ?? 0) >= 500 || /jwt expired/i.test(String(error?.message));
const yaExiste = (e: any) => e?.statusCode === '409' || e?.status === 409 || e?.code === '23505' || /already exists|duplicate/i.test(String(e?.message));

async function procesar(f: Registro): Promise<Resultado | 'SIN_RED'> {
  // Otra pestaña pudo haberlo enviado mientras se esperaba el turno
  const actual = await almacen.leer<Registro>('cola', f.id);
  if (!actual) return { error: undefined };
  f = actual;
  const marcar = async (estado: Registro['estado'], error: string): Promise<Resultado> => {
    f.estado = estado; f.error = error; await almacen.guardar('cola', f.id, f); return { error };
  };
  const { payload } = await almacen.descifrarJson<Contenido>(f.contenido);
  // La sesión puede ser de otra persona si cambió de cuenta: nunca se envía a nombre de otro
  const { data: ses } = await supabase.auth.getSession();
  if (ses.session?.user?.id !== f.usuario) return 'SIN_RED';

  if (!f.resultado) {
    if (f.tipo === 'INGRESO') {
      for (const a of f.archivos.filter(x => !x.subido)) {
        const { error } = await supabase.storage.from('firmas').upload(`${f.id}/${a.nombre}.png`, new Blob([await almacen.descifrar(a.cifrado)], { type: a.tipo }), { contentType: a.tipo });
        if (error && !yaExiste(error)) {
          if (reintentable(error, Number((error as any).statusCode ?? (error as any).status) || undefined)) return 'SIN_RED';
          return marcar('ERROR', `No se pudo guardar la firma: ${error.message}`);
        }
        a.subido = true;
      }
      for (const a of f.archivos) payload[`firma_${a.nombre}_path`] = `${f.id}/${a.nombre}.png`;
    }
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 25_000);
    const { data, error, status } = await supabase.rpc('sincronizar', {
      p_id: f.id, p_tipo: f.tipo, p: payload,
      p_creado: f.sinConexion ? new Date(f.creado).toISOString() : null, p_provisional: f.provisional,
    }).abortSignal(corte.signal);
    clearTimeout(reloj);
    if (error) {
      f.intentos++;
      if (corte.signal.aborted || reintentable(error, status)) { await almacen.guardar('cola', f.id, f); return 'SIN_RED'; }
      const m = String(error.message || 'Error');
      return marcar(m.startsWith('CONFLICTO') ? 'CONFLICTO' : 'ERROR', m);
    }
    f.resultado = data; f.error = undefined;
    await almacen.guardar('cola', f.id, f);
    useCola.setState(s => ({ resueltos: { ...s.resueltos, [f.id]: data } }));
    if (f.sinConexion) {
      toast.success(f.tipo === 'INGRESO' ? `El ingreso ${f.provisional} quedó registrado con la O.T. ${data.numero_ot}`
        : f.tipo === 'PROFORMA' ? `La proforma ${f.provisional} quedó registrada como ${data.numero_ot ? `N° ${String(data.numero_ot).padStart(6, '0')}` : data.numero}`
          : 'Etapa enviada', { duration: 8000 });
    }
  }

  if (f.tipo === 'PROFORMA') {
    for (const a of f.archivos.filter(x => !x.subido)) {
      const path = `${f.resultado.id}/${a.nombre}.${a.tipo === 'image/jpeg' ? 'jpg' : 'webp'}`;
      const blob = new Blob([await almacen.descifrar(a.cifrado)], { type: a.tipo });
      const { error: e1 } = await supabase.storage.from('proforma-fotos').upload(path, blob, { contentType: a.tipo, cacheControl: '31536000', upsert: false });
      const e2 = e1 && !yaExiste(e1) ? e1 : (await supabase.from('quotation_photos').insert({
        id: a.nombre, cotizacionId: f.resultado.id, path, bytes: blob.size, createdById: f.usuario, ...a.meta })).error;
      if (e2 && !yaExiste(e2)) {
        // La proforma ya está registrada; la foto se reintenta. Si el sistema la rechaza, se avisa.
        const st = Number((e2 as any).statusCode ?? (e2 as any).status) || undefined;
        if (!reintentable(e2, st)) { await marcar('ERROR', `Una foto no se pudo subir: ${e2.message}`); }
        else await almacen.guardar('cola', f.id, f);
        return { resultado: f.resultado, faltan: f.archivos.filter(x => !x.subido).length };
      }
      a.subido = true;
      await almacen.guardar('cola', f.id, f);
    }
  }
  await almacen.borrar('cola', f.id);
  return { resultado: f.resultado, faltan: 0 };
}

/** Decisión de la persona sobre un registro detenido. `forzar`: aplicarlo aunque otro haya cambiado lo mismo. */
export async function reintentar(id: string, forzar = false) {
  const f = await almacen.leer<Registro>('cola', id);
  if (!f) return;
  if (forzar) {
    const c = await almacen.descifrarJson<Contenido>(f.contenido);
    f.contenido = await almacen.cifrarJson({ ...c, payload: { ...c.payload, forzar: true } });
  }
  f.estado = 'PENDIENTE'; f.error = undefined;
  await almacen.guardar('cola', id, f);
  await refrescarCola();
  if (enLinea()) await sincronizar(); else throw new Error(SIN_INTERNET);
}
/** Archivos de un registro pendiente (firmas o fotos), como enlaces locales para verlos o imprimirlos. */
export async function archivosLocales(id: string): Promise<{ nombre: string; url: string; meta?: Record<string, unknown> }[]> {
  const f = await almacen.leer<Registro>('cola', id);
  return Promise.all((f?.archivos ?? []).map(async a => ({ nombre: a.nombre, meta: a.meta, url: URL.createObjectURL(new Blob([await almacen.descifrar(a.cifrado)], { type: a.tipo })) })));
}
export async function descartar(id: string) { await almacen.borrar('cola', id); await refrescarCola(); }

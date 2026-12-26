import { create } from 'zustand';
import * as almacen from './almacen';

/** Estado de la conexión: lo deciden las respuestas reales (hay wifi sin internet), no solo el navegador. */
export const useRed = create<{ enLinea: boolean }>(() => ({ enLinea: typeof navigator === 'undefined' ? true : navigator.onLine }));
export const enLinea = () => useRed.getState().enLinea;
export const marcarRed = (v: boolean) => { if (enLinea() !== v) useRed.setState({ enLinea: v }); };

export const SIN_INTERNET = 'Sin internet: esta acción necesita conexión';
/** El pedido no llegó o no se supo la respuesta (distinto de un rechazo del sistema). */
export const esSinRed = (e: any) => /sin internet|failed to fetch|networkerror|load failed|network request failed|abort|timed? ?out/i.test(String(e?.message ?? e ?? ''));

/** Datos leídos que se guardan para consultarlos sin internet. Nada de contabilidad, caja, planilla ni compras. */
const TABLAS = new Set(['settings', 'pagadores', 'users', 'customers', 'vehicles', 'vehicle_checkins', 'orders', 'order_stages', 'quotations', 'quotation_items', 'quotation_photos']);
export const CADUCA_LECTURA = 72 * 3600 * 1000;
const MAX_LECTURA = 3_000_000, MAX_ENTRADAS = 150, ESPERA = 12_000;

let usuario: string | null = null;
export const fijarUsuario = (id: string | null) => { usuario = id; };
export const usuarioActual = () => usuario;

const subDe = (h: Headers) => {
  try { return JSON.parse(atob((h.get('authorization') ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub as string; } catch { return null; }
};
interface Lectura { t: number; estado: number; rango: string | null; tipo: string; cuerpo: almacen.Cifrado }

/** fetch de Supabase: guarda (cifradas) las lecturas permitidas y las devuelve si no hay conexión. */
export const fetchConRespaldo: typeof fetch = async (entrada, init) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  const metodo = (init?.method ?? (entrada instanceof Request ? entrada.method : 'GET')).toUpperCase();
  const h = new Headers(init?.headers ?? (entrada instanceof Request ? entrada.headers : undefined));
  const tabla = metodo === 'GET' ? /\/rest\/v1\/([a-z_]+)(\?|$)/.exec(url)?.[1] : undefined;
  const guardable = !!tabla && TABLAS.has(tabla);
  const clave = `${usuario}|${h.get('accept') ?? ''}|${url}`;
  const corte = guardable ? new AbortController() : null;
  const reloj = corte && setTimeout(() => corte.abort(), ESPERA);
  try {
    if (corte) init?.signal?.addEventListener('abort', () => corte.abort());
    const r = await fetch(entrada, corte ? { ...init, signal: corte.signal } : init);
    marcarRed(true);
    if (guardable && r.ok && usuario && subDe(h) === usuario) void guardarLectura(clave, r.clone());
    return r;
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    marcarRed(false);
    if (guardable && usuario) {
      const l = await almacen.leer<Lectura>('lecturas', clave).catch(() => undefined);
      if (l && Date.now() - l.t < CADUCA_LECTURA) {
        const cab: Record<string, string> = { 'content-type': l.tipo };
        if (l.rango) cab['content-range'] = l.rango;
        return new Response(await almacen.descifrar(l.cuerpo), { status: l.estado, headers: cab });
      }
    }
    throw new TypeError(SIN_INTERNET);
  } finally { if (reloj) clearTimeout(reloj); }
};

let escrituras = 0;
async function guardarLectura(clave: string, r: Response) {
  try {
    const cuerpo = await r.arrayBuffer();
    if (cuerpo.byteLength > MAX_LECTURA) return;
    const l: Lectura = { t: Date.now(), estado: r.status, rango: r.headers.get('content-range'), tipo: r.headers.get('content-type') ?? 'application/json', cuerpo: await almacen.cifrar(cuerpo) };
    if (!clave.startsWith(`${usuario}|`)) return;      // cerró sesión mientras tanto
    await almacen.guardar('lecturas', clave, l);
    if (++escrituras % 25 === 1) await podar();
  } catch { /* sin espacio o bloqueado: se sigue sin copia */ }
}
/** Borra lo vencido y lo más antiguo. */
async function podar() {
  const filas = await almacen.edades('lecturas');
  filas.sort((a, b) => b.t - a.t);
  for (const f of filas.filter((x, i) => i >= MAX_ENTRADAS || Date.now() - x.t > CADUCA_LECTURA)) await almacen.borrar('lecturas', f.clave);
}

/** Al cerrar sesión se borra todo lo consultado. Lo pendiente de enviar se conserva (cifrado) hasta que se envíe. */
export async function borrarLecturas() {
  await Promise.all([almacen.vaciar('lecturas'), almacen.vaciar('paquete')]).catch(() => { /* sin almacén */ });
}

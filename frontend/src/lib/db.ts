import { supabase } from './supabase';
import { leerPaquete, Paquete } from './offline/paquete';

/** Mensaje legible de un error de Supabase/Postgres. */
export const mensajeError = (e: any): string =>
  String(e?.message || e?.error_description || e || 'Error').replace(/^.*?ERROR:\s*/, '').replace(/^P0001:\s*/, '').replace(/^\w*Error:\s*/, '');

/** Llama a una función de la base (RPC) y lanza un Error con mensaje legible si falla. */
export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) throw new Error(mensajeError(error));
  return data as T;
}

/** Consulta simple que lanza Error legible. */
export async function q<T = any>(promesa: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await promesa;
  if (error) throw new Error(mensajeError(error));
  return data as T;
}

/** Los que incluye paquete_sin_internet(): si ahí no están, es que el taller no los configuró. */
const AJUSTES_EN_PAQUETE = ['tarifario', 'severidades', 'tiempos', 'baremo_hh', 'empresa'];

export async function leerSetting<T = any>(key: string, porDefecto: T): Promise<T> {
  const { data, error } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
  if (!error) return (data?.value as T) ?? porDefecto;
  const p = await leerPaquete();
  if (p && AJUSTES_EN_PAQUETE.includes(key)) return (p.ajustes[key] as T) ?? porDefecto;
  // No se devuelven los valores por defecto como si fueran los del taller
  throw new Error(mensajeError(error));
}

/** Lee de la base; si no hay conexión ni copia de esa consulta, usa el paquete guardado en el equipo. */
export async function leerOPaquete<T>(consulta: PromiseLike<{ data: any; error: any }>, delPaquete: (p: Paquete) => T): Promise<T> {
  const { data, error } = await consulta;
  if (!error) return data as T;
  const p = await leerPaquete();
  if (!p) throw new Error(mensajeError(error));
  return delPaquete(p);
}

export async function guardarSetting(key: string, value: unknown) {
  const { error } = await supabase.from('settings').upsert({ key, value, updatedAt: new Date().toISOString() });
  if (error) throw new Error(mensajeError(error));
}

export const hoyLima = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

export const dinero = (n: number | string | null | undefined, moneda?: string | null) =>
  `${moneda === 'USD' ? 'US$' : 'S/.'} ${Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Una fecha sin hora (AAAA-MM-DD) se muestra tal cual: con new Date() se leería como medianoche UTC y en Lima saldría el día anterior.
export const fecha = (d?: string | null) => {
  if (!d) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (m) return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
  return new Date(d).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Lima' });
};
export const fechaHora = (d?: string | null) =>
  d ? new Date(d).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

export const TIPOS_CLIENTE = [
  { id: 'SEGURO', label: 'Seguro' },
  { id: 'RENTING', label: 'Renting' },
  { id: 'MINERIA', label: 'Minería' },
  { id: 'PARTICULAR', label: 'Particular' },
] as const;

export const SEVERIDADES = [
  { id: 'LEVE', label: 'Leve' },
  { id: 'MEDIO', label: 'Medio' },
  { id: 'FUERTE', label: 'Fuerte' },
] as const;

export interface Tarifa { moneda: 'PEN' | 'USD'; pano: number; hora: number }
export type Tarifario = Record<'SEGURO' | 'RENTING' | 'MINERIA' | 'PARTICULAR', Tarifa> & { tope_panos_liviano: number; descuento_corporativo_pct?: number };
export const TARIFARIO_DEFECTO: Tarifario = {
  SEGURO: { moneda: 'USD', pano: 65, hora: 15 },
  RENTING: { moneda: 'PEN', pano: 300, hora: 50 },
  MINERIA: { moneda: 'PEN', pano: 300, hora: 50 },
  PARTICULAR: { moneda: 'PEN', pano: 350, hora: 50 },   // S/ 350 por paño + IGV
  tope_panos_liviano: 8,
  descuento_corporativo_pct: 5,
};

/** Metas mensuales del dashboard gerencial (en soles). */
export interface Metas { ventas_mes: number; ebitda_pct: number; costo_variable_pct: number; costo_fijo_mes: number; facturas_mes: number }
// Punto de partida: promedio mensual real de 2025 (ventas 213,937 · costo variable 54.8% · costo fijo 77,148 · 114 facturas)
export const METAS_DEFECTO: Metas = { ventas_mes: 225000, ebitda_pct: 12, costo_variable_pct: 55, costo_fijo_mes: 77000, facturas_mes: 115 };
export type Severidades = Record<'LEVE' | 'MEDIO' | 'FUERTE', { fotos: number; dias_evaluacion: number }>;
export const SEVERIDADES_DEFECTO: Severidades = {
  LEVE: { fotos: 20, dias_evaluacion: 1 }, MEDIO: { fotos: 35, dias_evaluacion: 1 }, FUERTE: { fotos: 70, dias_evaluacion: 2 },
};
export interface Tiempos { LIMA: number; IMPORTACION: number; IMPORTACION_MIN: number; IMPORTACION_MAX: number; MECANICO: number }
export const TIEMPOS_DEFECTO: Tiempos = { LIMA: 10, IMPORTACION: 75, IMPORTACION_MIN: 30, IMPORTACION_MAX: 120, MECANICO: 5 };

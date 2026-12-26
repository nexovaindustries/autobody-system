import { supabase } from '@/lib/supabase';
import * as almacen from './almacen';
import { usuarioActual, CADUCA_LECTURA } from './red';

/** Lo mínimo para trabajar sin internet, según el rol (lo decide la base: paquete_sin_internet). */
export interface Paquete {
  plantillas: any[]; etapas: Record<string, any[]>; tecnicos: any[];
  ingresos: any[]; pagadores: any[]; ajustes: Record<string, any>;
  vehiculos: { placa: string; marca: string; modelo: string; anio: number | null; color: string | null; kilometraje: number | null; tipo: string | null;
    cliente: { nombre: string; dni_ruc: string | null; telefono: string | null; email: string | null } | null }[];
}
export async function descargarPaquete() {
  const u = usuarioActual();
  const { data, error } = await supabase.rpc('paquete_sin_internet');
  if (error || !u) return;
  const datos = await almacen.cifrarJson(data);
  if (usuarioActual() === u) await almacen.guardar('paquete', u, { t: Date.now(), datos });
}
export async function leerPaquete(): Promise<Paquete | null> {
  try {
    const f = await almacen.leer<{ t: number; datos: almacen.Cifrado }>('paquete', usuarioActual() ?? '');
    return f && Date.now() - f.t < CADUCA_LECTURA ? await almacen.descifrarJson<Paquete>(f.datos) : null;
  } catch { return null; }
}

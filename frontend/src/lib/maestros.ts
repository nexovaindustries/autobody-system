import { supabase } from '@/lib/supabase';
import { leerPaquete } from '@/lib/offline/paquete';

export interface DatosPlaca {
  vehiculo: { placa: string; marca: string; modelo: string; anio: number | null; color: string | null; kilometraje: number | null; tipo: string | null } | null;
  cliente: { nombre: string; dni_ruc: string | null; telefono: string | null; email: string | null; direccion: string | null } | null;
  anteriores: number;
}

const normalPlaca = (p: string) => p.toUpperCase().replace(/\s/g, '');

/** Busca la placa en los vehículos (incluye los del sistema anterior) y su dueño. */
export async function buscarPorPlaca(placa: string): Promise<DatosPlaca | null> {
  const p = normalPlaca(placa);
  if (p.replace(/-/g, '').length < 5) return null;
  const variantes = Array.from(new Set([p, p.replace(/-/g, ''), p.length === 6 && !p.includes('-') ? `${p.slice(0, 3)}-${p.slice(3)}` : p]));
  const { data: v, error } = await supabase.from('vehicles')
    .select('placa, marca, modelo, anio, color, kilometraje, tipo, cliente:customers(nombre, dni_ruc, telefono, email, direccion)')
    .in('placa', variantes).order('updatedAt', { ascending: false }).limit(1).maybeSingle();
  if (error) {
    // Sin internet: vehículos con movimiento reciente guardados en el equipo
    const g = (await leerPaquete())?.vehiculos.find(x => normalPlaca(x.placa).replace(/-/g, '') === p.replace(/-/g, ''));
    return g ? { vehiculo: g as DatosPlaca['vehiculo'], cliente: g.cliente ? { ...g.cliente, direccion: null } : null, anteriores: 0 } : null;
  }
  const { count } = await supabase.from('presupuestos_anteriores').select('numero', { count: 'exact', head: true }).in('placa', variantes);
  if (!v && !count) return null;
  const c: any = (v as any)?.cliente;
  return {
    vehiculo: v ? { placa: v.placa, marca: v.marca, modelo: v.modelo, anio: v.anio, color: v.color, kilometraje: v.kilometraje, tipo: v.tipo } : null,
    cliente: c ? { nombre: c.nombre, dni_ruc: c.dni_ruc, telefono: c.telefono, email: c.email, direccion: c.direccion } : null,
    anteriores: count ?? 0,
  };
}

/** Busca un cliente por DNI/RUC (incluye los del sistema anterior). */
export async function buscarCliente(doc: string) {
  const d = doc.replace(/\D/g, '');
  if (d.length !== 8 && d.length !== 11) return null;
  const { data, error } = await supabase.from('customers').select('nombre, dni_ruc, telefono, email, direccion').eq('dni_ruc', d).limit(1).maybeSingle();
  if (error) {
    const c = (await leerPaquete())?.vehiculos.find(x => x.cliente?.dni_ruc === d)?.cliente;
    return c ? { ...c, direccion: null } : null;
  }
  return data;
}

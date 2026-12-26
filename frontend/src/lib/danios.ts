import { INTERVENTION_LABELS, InterventionType } from '@autobody/shared';
import { ZONE_BY_ID } from '@/components/vehicle/vehicleZonesConfig';
import { NivelDanio } from './baremo';

/** Estado de cada pieza al ingresar (columna "danios" del ingreso). */
export type TipoDanio = 'PREEXISTENTE' | 'SINIESTRO' | 'SIN_DANIO';
export interface Danio {
  zonaId: string; subcomponenteId: string; zona: string; pieza: string; tipo: TipoDanio;
  nota?: string;                    // preexistente: arañón, abolladura…
  trabajos?: InterventionType[];    // siniestro: lo que se hará
  nivel?: NivelDanio;
}
export const TIPOS_DANIO: { id: TipoDanio; label: string; corto: string; activo: string; color: string }[] = [
  { id: 'PREEXISTENTE', label: 'Daño preexistente', corto: 'Preexistente', activo: 'bg-amber-500 border-amber-500 text-white', color: 'text-amber-700' },
  { id: 'SINIESTRO', label: 'Daño del siniestro', corto: 'Siniestro', activo: 'bg-red-600 border-red-600 text-white', color: 'text-red-700' },
  { id: 'SIN_DANIO', label: 'Sin daños', corto: 'Sin daños', activo: 'bg-green-600 border-green-600 text-white', color: 'text-green-700' },
];
/** Vehículo completo sin daños. */
export const TODO = '*';

/** Los ingresos de antes de este cambio, o un dato dañado, se leen como "sin marcar". */
export const leerDanios = (v: unknown): Danio[] => Array.isArray(v) ? v.filter(d => d && d.zonaId && TIPOS_DANIO.some(t => t.id === d.tipo)) : [];
export const nombreDanio = (d: Danio) => d.zonaId === TODO ? 'Vehículo completo' : `${d.pieza} — ${d.zona}`;
export const detalleDanio = (d: Danio) => d.tipo === 'PREEXISTENTE' ? d.nota ?? ''
  : d.tipo === 'SINIESTRO' ? (d.trabajos ?? []).map(t => INTERVENTION_LABELS[t]).join(' + ') : '';

/** Piezas del siniestro que se pueden llevar a la proforma (con al menos un trabajo). */
export const paraProforma = (v: unknown) => leerDanios(v).filter(d => d.tipo === 'SINIESTRO' && d.trabajos?.length
  && ZONE_BY_ID[d.zonaId]?.subcomponents.some(s => s.id === d.subcomponenteId));

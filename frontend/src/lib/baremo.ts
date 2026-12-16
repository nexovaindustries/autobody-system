import type { InterventionType } from '@autobody/shared';
import { CATEGORIA_POR_PIEZA, PANOS_POR_PIEZA } from '@/components/vehicle/vehicleZonesConfig';

/**
 * Baremo de horas hombre (HH) por tipo de pieza y tipo de trabajo.
 *
 * Mismo método que los baremos de carrocería y pintura (CESVIMAP / Audatex):
 * cada pieza tiene un tiempo por operación, y la mano de obra es HH × valor hora.
 * Los números de DEFAULT_HORAS son valores REFERENCIALES de partida: el taller los
 * ajusta desde la pantalla "Baremo HH" (se guardan en la tabla settings).
 */

export type CategoriaPieza =
  | 'techo'
  | 'capo_maletero'
  | 'puerta'
  | 'aleta_delantera'
  | 'aleta_trasera'
  | 'parachoques'
  | 'refuerzo'
  | 'pieza_pequena'
  | 'optica'
  | 'vidrio'
  | 'interior'
  | 'mecanismo'
  | 'tornilleria'
  | 'electrico'
  | 'estructura'
  | 'seguridad_pasiva'
  | 'enfriamiento'
  | 'suspension'
  | 'tolva'
  | 'cabina_pesado'
  | 'carroceria_bus'
  | 'fibra'
  | 'estructura_pesado'
  | 'vidrio_pesado'
  | 'suspension_pesado'
  | 'sistema_aire';

export const CATEGORIAS: { id: CategoriaPieza; label: string; ejemplo: string }[] = [
  { id: 'techo', label: 'Techo', ejemplo: 'Panel exterior del techo' },
  { id: 'capo_maletero', label: 'Capó / Maletero', ejemplo: 'Panel del capó o de la tapa de maletero' },
  { id: 'puerta', label: 'Puerta', ejemplo: 'Panel exterior de puerta' },
  { id: 'aleta_delantera', label: 'Aleta delantera (empernada)', ejemplo: 'Guardafango delantero' },
  { id: 'aleta_trasera', label: 'Aleta trasera (soldada)', ejemplo: 'Costado trasero' },
  { id: 'parachoques', label: 'Parachoques', ejemplo: 'Cuerpo del bumper delantero o trasero' },
  { id: 'refuerzo', label: 'Refuerzo / soporte estructural', ejemplo: 'Refuerzo interno, alma del bumper' },
  { id: 'pieza_pequena', label: 'Pieza pequeña exterior', ejemplo: 'Molduras, spoiler, rejillas, carcasa de espejo' },
  { id: 'optica', label: 'Óptica', ejemplo: 'Faros: conjunto, lente, carcasa' },
  { id: 'vidrio', label: 'Vidrio / Luna', ejemplo: 'Luna de puerta, luna de espejo' },
  { id: 'interior', label: 'Interior / Sellado', ejemplo: 'Tapizados, aislantes, burletes' },
  { id: 'mecanismo', label: 'Mecanismo / Accesorio', ejemplo: 'Bisagras, manijas, cerraduras, limitadores' },
  { id: 'tornilleria', label: 'Tornillería y consumibles', ejemplo: 'Pernos, tornillos, clips, grapas, fusibles, uretano' },
  { id: 'electrico', label: 'Eléctrico / Electrónico', ejemplo: 'Cableado, relés, sensores, motores, módulos, escaneo' },
  { id: 'estructura', label: 'Estructura', ejemplo: 'Largueros, parantes, zócalos, piso, soporte de radiador' },
  { id: 'seguridad_pasiva', label: 'Seguridad pasiva', ejemplo: 'Airbags, cinturones y pretensores' },
  { id: 'enfriamiento', label: 'Enfriamiento / A/C', ejemplo: 'Radiador, condensador, electroventilador, carga de gas' },
  { id: 'suspension', label: 'Ruedas y suspensión', ejemplo: 'Aros, llantas, amortiguadores, brazos, alineamiento' },
  { id: 'tolva', label: 'Tolva (camioneta)', ejemplo: 'Paredes y piso de la caja de carga' },
  { id: 'cabina_pesado', label: 'Cabina de tracto (pesado)', ejemplo: 'Techo, paneles y puertas de cabina, tanques' },
  { id: 'carroceria_bus', label: 'Carrocería de bus', ejemplo: 'Forros laterales, tapas de bodega, puertas, parachoques' },
  { id: 'fibra', label: 'Piezas de fibra (pesado)', ejemplo: 'Capó de tracto, máscaras de bus, deflectores, carenados' },
  { id: 'estructura_pesado', label: 'Estructura pesada', ejemplo: 'Chasis, largueros, parantes y cerchas de bus' },
  { id: 'vidrio_pesado', label: 'Vidrio pesado', ejemplo: 'Parabrisas y ventanas de bus / tracto' },
  { id: 'suspension_pesado', label: 'Ruedas y suspensión pesada', ejemplo: 'Aros, neumáticos, muelles, bolsas de aire, ejes' },
  { id: 'sistema_aire', label: 'Sistema de aire', ejemplo: 'Tanques, válvulas, cañerías, cámaras de freno, puertas neumáticas' },
];

export const TIPOS_TRABAJO: InterventionType[] = [
  'REEMPLAZO',
  'PLANCHADO',
  'MASILLA_Y_PINTURA',
  'PINTURA_SOLAMENTE',
  'REPARACION',
  'REVISION_DIAGNOSTICO',
  'LIMPIEZA_DETAILING',
];

export type MatrizHoras = Record<CategoriaPieza, Record<InterventionType, number>>;

const fila = (r: number, pl: number, mp: number, p: number, rep: number, rev: number, lim: number) => ({
  REEMPLAZO: r,
  PLANCHADO: pl,
  MASILLA_Y_PINTURA: mp,
  PINTURA_SOLAMENTE: p,
  REPARACION: rep,
  REVISION_DIAGNOSTICO: rev,
  LIMPIEZA_DETAILING: lim,
});

//                                   Reemp. Planch. Mas+Pint Pint.  Repar. Revis. Limp.
export const DEFAULT_HORAS: MatrizHoras = {
  techo:           fila(8.0, 3.5, 7.0, 4.5, 3.0, 0.5, 0.5),
  capo_maletero:   fila(1.2, 3.0, 5.5, 4.0, 2.5, 0.5, 0.4),
  puerta:          fila(2.0, 2.5, 5.0, 3.5, 2.0, 0.5, 0.4),
  aleta_delantera: fila(1.5, 2.0, 4.5, 3.0, 1.8, 0.4, 0.3),
  aleta_trasera:   fila(6.0, 2.5, 5.0, 3.5, 2.0, 0.4, 0.3),
  parachoques:     fila(1.0, 1.5, 4.0, 3.0, 1.5, 0.3, 0.3),
  refuerzo:        fila(1.0, 1.5, 2.0, 1.5, 1.2, 0.3, 0.2),
  pieza_pequena:   fila(0.4, 0.5, 1.5, 1.0, 0.5, 0.2, 0.2),
  optica:          fila(0.8, 0.3, 0.5, 0.5, 1.0, 0.3, 0.3),
  vidrio:          fila(1.5, 0.3, 0.3, 0.3, 0.5, 0.2, 0.2),
  interior:        fila(1.0, 0.5, 0.5, 0.5, 0.8, 0.3, 0.5),
  mecanismo:       fila(0.6, 0.5, 0.8, 0.5, 0.8, 0.3, 0.1),
  tornilleria:     fila(0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1),
  electrico:       fila(0.8, 0.3, 0.3, 0.3, 1.0, 0.5, 0.1),
  estructura:      fila(6.0, 4.0, 6.0, 4.0, 4.0, 1.0, 0.5),
  seguridad_pasiva:fila(1.5, 0.3, 0.3, 0.3, 1.0, 0.5, 0.2),
  enfriamiento:    fila(1.5, 1.0, 1.0, 1.0, 1.5, 0.5, 0.3),
  suspension:      fila(1.0, 1.0, 1.0, 0.8, 1.2, 0.5, 0.3),
  tolva:           fila(3.0, 3.0, 6.0, 4.5, 2.5, 0.5, 0.5),
  cabina_pesado:   fila(4.0, 4.0, 7.0, 5.0, 3.5, 0.8, 0.6),
  carroceria_bus:  fila(3.0, 3.5, 6.0, 4.5, 3.0, 0.8, 0.6),
  fibra:           fila(2.0, 1.0, 6.0, 4.0, 4.0, 0.5, 0.4),
  estructura_pesado: fila(10.0, 8.0, 8.0, 5.0, 7.0, 1.5, 1.0),
  vidrio_pesado:   fila(3.0, 0.5, 0.5, 0.5, 1.0, 0.3, 0.3),
  suspension_pesado: fila(1.5, 1.5, 1.5, 1.0, 2.0, 0.8, 0.4),
  sistema_aire:    fila(1.5, 0.5, 0.5, 0.5, 1.5, 0.8, 0.2),
};

// ─── Nivel de daño ───
export type NivelDanio = 'LEVE' | 'MODERADO' | 'FUERTE' | 'PERDIDA';
export const NIVELES_DANIO: { id: NivelDanio; label: string }[] = [
  { id: 'LEVE', label: 'Leve' },
  { id: 'MODERADO', label: 'Moderado' },
  { id: 'FUERTE', label: 'Fuerte' },
  { id: 'PERDIDA', label: 'Pérdida' },
];
export const NIVEL_LABEL: Record<NivelDanio, string> = { LEVE: 'Leve', MODERADO: 'Moderado', FUERTE: 'Fuerte', PERDIDA: 'Pérdida' };

// El daño cambia las horas de los trabajos de reparación (planchado, masilla, reparación).
// "Pérdida" significa que la pieza no se repara: el ítem pasa a Reemplazo.
export const TRABAJOS_POR_DANIO: InterventionType[] = ['PLANCHADO', 'MASILLA_Y_PINTURA', 'REPARACION'];
export const DEFAULT_FACTORES: Record<Exclude<NivelDanio, 'PERDIDA'>, number> = { LEVE: 0.5, MODERADO: 1, FUERTE: 1.6 };

export const DEFAULT_VALOR_HORA = 40; // S/ por hora hombre, referencial

export interface Baremo {
  valorHora: number;
  horas: MatrizHoras;
  factores: Record<Exclude<NivelDanio, 'PERDIDA'>, number>;
}

export const DEFAULT_BAREMO: Baremo = { valorHora: DEFAULT_VALOR_HORA, horas: DEFAULT_HORAS, factores: DEFAULT_FACTORES };

/** Completa lo guardado en BD con los valores por defecto (por si falta alguna celda). */
export function mergeBaremo(saved: Partial<Baremo> | null | undefined): Baremo {
  const horas = {} as MatrizHoras;
  for (const c of CATEGORIAS) {
    horas[c.id] = { ...DEFAULT_HORAS[c.id], ...(saved?.horas?.[c.id] ?? {}) };
  }
  const vh = Number(saved?.valorHora);
  const factores = { ...DEFAULT_FACTORES };
  for (const k of Object.keys(factores) as (keyof typeof factores)[]) {
    const f = Number(saved?.factores?.[k]);
    if (f > 0) factores[k] = f;
  }
  return { valorHora: vh > 0 ? vh : DEFAULT_VALOR_HORA, horas, factores };
}

/** Clasifica un subcomponente (por su id en vehicleZonesConfig) en una categoría del baremo. */
export function categoriaDe(subcomponenteId: string): CategoriaPieza {
  const id = subcomponenteId;
  const declarada = CATEGORIA_POR_PIEZA[id] as CategoriaPieza | undefined;
  if (declarada && DEFAULT_HORAS[declarada]) return declarada;
  if (id === 'panel-techo') return 'techo';
  if (id === 'panel-capo' || id === 'panel-maletero') return 'capo_maletero';
  if (/^panel-ext-p/.test(id)) return 'puerta';
  if (/^panel-aleta-d/.test(id)) return 'aleta_delantera';
  if (/^panel-aleta-t/.test(id)) return 'aleta_trasera';
  if (/^cuerpo-bumper/.test(id)) return 'parachoques';
  if (/^(refuerzo-|soporte-bumper)/.test(id)) return 'refuerzo';
  if (/^(moldura|spoiler|pasaruedas|emblema|marco-|grille|rejilla|carcasa-espejo|riel-techo)/.test(id)) return 'pieza_pequena';
  if (/^(conjunto-faro|lente-faro|carcasa-faro)/.test(id)) return 'optica';
  if (/^(vidrio|luna-espejo)/.test(id)) return 'vidrio';
  if (/^(tapiz|aislante|burletes)/.test(id)) return 'interior';
  return 'mecanismo';
}

export function horasPara(baremo: Baremo, subcomponenteId: string, tipo: InterventionType, nivel?: NivelDanio | null): number {
  const base = baremo.horas[categoriaDe(subcomponenteId)]?.[tipo] ?? 0;
  if (!nivel || nivel === 'PERDIDA' || !TRABAJOS_POR_DANIO.includes(tipo)) return base;
  return Math.round(base * (baremo.factores[nivel] ?? 1) * 10) / 10;
}

export const redondear2 = (n: number) => Math.round(n * 100) / 100;

// ─── Paños de pintura por tipo de pieza (AB-OP-F-02: se cobra por paño, en pasos de 0.25) ───
export const DEFAULT_PANOS: Record<CategoriaPieza, number> = {
  techo: 2, capo_maletero: 2, puerta: 1, aleta_delantera: 1, aleta_trasera: 1, parachoques: 2,
  refuerzo: 0.5, pieza_pequena: 0.25, optica: 0, vidrio: 0, interior: 0, mecanismo: 0, tornilleria: 0,
  electrico: 0, estructura: 1, seguridad_pasiva: 0, enfriamiento: 0, suspension: 0, tolva: 2,
  cabina_pesado: 3, carroceria_bus: 3, fibra: 2, estructura_pesado: 2, vidrio_pesado: 0, suspension_pesado: 0, sistema_aire: 0,
};

/** Piezas cuya mano de obra va en "Mecánica y eléctrica" (no en planchado). */
export const CATS_MECANICA = new Set<CategoriaPieza>(['electrico', 'enfriamiento', 'suspension', 'suspension_pesado', 'sistema_aire', 'seguridad_pasiva']);

/** Redondea hacia arriba al cuarto de paño (mínimo 0.25). */
export const cuartoPano = (n: number) => (n <= 0 ? 0 : Math.max(0.25, Math.ceil(n * 4) / 4));

export function panosPara(subcomponenteId: string, nivel?: NivelDanio | null): number {
  const base = PANOS_POR_PIEZA[subcomponenteId] ?? DEFAULT_PANOS[categoriaDe(subcomponenteId)] ?? 0;
  if (!base) return 0;
  return cuartoPano(nivel === 'LEVE' ? base * 0.5 : base);
}

export const OPCIONES_PANOS = Array.from({ length: 32 }, (_, i) => (i + 1) / 4); // 0.25 … 8.00

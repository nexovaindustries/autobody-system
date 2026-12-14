import type { InterventionType } from '@autobody/shared';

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
  | 'mecanismo';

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
  { id: 'mecanismo', label: 'Mecanismo / Accesorio', ejemplo: 'Bisagras, manijas, cerraduras, sensores, motores' },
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
};

export const DEFAULT_VALOR_HORA = 40; // S/ por hora hombre, referencial

export interface Baremo {
  valorHora: number;
  horas: MatrizHoras;
}

export const DEFAULT_BAREMO: Baremo = { valorHora: DEFAULT_VALOR_HORA, horas: DEFAULT_HORAS };

/** Completa lo guardado en BD con los valores por defecto (por si falta alguna celda). */
export function mergeBaremo(saved: Partial<Baremo> | null | undefined): Baremo {
  const horas = {} as MatrizHoras;
  for (const c of CATEGORIAS) {
    horas[c.id] = { ...DEFAULT_HORAS[c.id], ...(saved?.horas?.[c.id] ?? {}) };
  }
  const vh = Number(saved?.valorHora);
  return { valorHora: vh > 0 ? vh : DEFAULT_VALOR_HORA, horas };
}

/** Clasifica un subcomponente (por su id en vehicleZonesConfig) en una categoría del baremo. */
export function categoriaDe(subcomponenteId: string): CategoriaPieza {
  const id = subcomponenteId;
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

export function horasPara(baremo: Baremo, subcomponenteId: string, tipo: InterventionType): number {
  return baremo.horas[categoriaDe(subcomponenteId)]?.[tipo] ?? 0;
}

export const redondear2 = (n: number) => Math.round(n * 100) / 100;

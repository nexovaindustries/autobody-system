import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Trash2, Lock, FileText, Camera, ImagePlus, X, Layers, Plus, AlertTriangle, Maximize2, Minimize2 } from 'lucide-react';
import { InterventionType, INTERVENTION_LABELS } from '@autobody/shared';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import VehicleDiagram from '../vehicle/VehicleDiagram';
import HeavyVehicleDiagram from '../vehicle/HeavyVehicleDiagram';
import ZonePanel from '../vehicle/ZonePanel';
import { ZONE_BY_ID, ZONES_BY_VIEW, TIPOS_VEHICULO, TipoVehiculo, zonasDeLista } from '../vehicle/vehicleZonesConfig';
import { buscarPorPlaca } from '@/lib/maestros';
import { leerContactos, guardarContactos, Contacto } from '@/lib/contacto';
import ContactosEditor from '@/components/ui/ContactosEditor';
import { useAuthStore } from '@/stores/authStore';
import SelectorCliente from '@/components/ui/SelectorCliente';
import { ResumenDanios } from '@/components/vehicle/DaniosIngreso';
import { leerDanios, paraProforma } from '@/lib/danios';
import { Baremo, DEFAULT_BAREMO, horasPara, redondear2, NivelDanio, categoriaDe, CATS_MECANICA, panosPara, OPCIONES_PANOS } from '@/lib/baremo';
import { comprimirImagen, formatoKB } from '@/lib/imagenes';
import { simboloMoneda } from '@/lib/moneda';
import {
  rpc, leerSetting, leerOPaquete, SEVERIDADES, Tarifario, TARIFARIO_DEFECTO, Severidades, SEVERIDADES_DEFECTO, Tiempos, TIEMPOS_DEFECTO,
} from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { enviar, useCola } from '@/lib/offline/cola';
import { useRed } from '@/lib/offline/red';
import clsx from 'clsx';

type Seccion = 'REPUESTO' | 'PLANCHADO' | 'PINTURA' | 'MECANICA';
type TipoCliente = 'SEGURO' | 'RENTING' | 'MINERIA' | 'PARTICULAR';

interface Linea {
  key: string;
  adicional?: boolean;            // trabajo agregado a un mantenimiento jalado (se conserva al corregir)
  ref?: string;                   // línea jalada de otra proforma: solo se le cambia el precio (y el kilometraje si lo lleva escrito)
  km?: string; kmTexto?: string;  // kilometraje del detalle: número y tal como está escrito
  seccion: Seccion;
  origen?: string;                // zonaId|subcomponenteId de la pieza que la generó
  zonaId?: string; zonaLabel?: string; subcomponenteId?: string; subcomponenteLabel?: string;
  tipoIntervencion?: InterventionType; nivelDanio?: NivelDanio;
  descripcion: string;
  cantidad?: number | string; medida?: string;
  costo_unitario?: number | string; costo_alternativo?: number | string; usa_alternativo?: boolean;
  horasHombre?: number | string; panos?: number | string; costoManoObra?: number | string;
}

/** Proforma de mantenimiento que se jala a otra placa (función plantilla_mantenimiento de la base). */
export interface PlantillaMantenimiento {
  origen_proforma_id?: string; origen_anterior?: string;
  numero: string; moneda: 'PEN' | 'USD'; placa?: string | null; vehiculo?: string | null; base?: number | null;
  lineas: (Omit<Linea, 'key' | 'ref'> & { ref: string })[];
}
/** Campo del precio de una línea: el mismo que usa totalLinea. */
const campoPrecio = (l: Linea): 'costo_unitario' | 'costo_alternativo' | 'costoManoObra' =>
  l.seccion === 'REPUESTO' ? (l.usa_alternativo ? 'costo_alternativo' : 'costo_unitario')
    : l.seccion === 'PINTURA' || n(l.horasHombre) > 0 ? 'costo_unitario' : 'costoManoObra';

/** Trabajos que llevan pintura (y por eso paños). */
const CON_PINTURA = new Set<InterventionType>(['REEMPLAZO', 'MASILLA_Y_PINTURA', 'PINTURA_SOLAMENTE']);
interface Pieza { zonaId: string; subcomponenteId: string; tipos: InterventionType[]; nivel: NivelDanio; panos?: number }

/** Orden en que se arman las líneas de una pieza con varios trabajos. */
const ORDEN_TRABAJOS: InterventionType[] = ['REEMPLAZO', 'PLANCHADO', 'REPARACION', 'MASILLA_Y_PINTURA', 'PINTURA_SOLAMENTE', 'REVISION_DIAGNOSTICO', 'LIMPIEZA_DETAILING'];
const ordenar = (t: InterventionType[]) => [...t].sort((a, b) => ORDEN_TRABAJOS.indexOf(a) - ORDEN_TRABAJOS.indexOf(b));
const llevaPintura = (pz: { tipos: InterventionType[] }) => pz.tipos.some(t => CON_PINTURA.has(t));

const PANOS_RAPIDOS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];
/** Tipo de pintura: el tricapa cuesta 25% más por paño que el sólido y el metálico. */
type TipoPintura = 'SOLIDO' | 'METALICO' | 'TRICAPA';
const RECARGO_PINTURA: Record<TipoPintura, number> = { SOLIDO: 1, METALICO: 1, TRICAPA: 1.25 };
const NOMBRE_PINTURA: Record<TipoPintura, string> = { SOLIDO: 'Sólido', METALICO: 'Metálico', TRICAPA: 'Tricapa (+25%)' };
/** Días de trabajo: 6 horas-hombre = 1 día (cada paño cuenta 3 horas). */
const HH_POR_DIA = 6;
const HORAS_POR_PANO = 3;
const fmtPanos = (p: number) => ({ 0.25: '¼', 0.5: '½', 0.75: '¾', 1.5: '1½', 2.5: '2½' } as Record<number, string>)[p] ?? String(p);
interface FotoLocal { id: string; blob: Blob; url: string; tipo: 'image/webp' | 'image/jpeg'; width: number; height: number; originalBytes: number; zonaId: string }

const SECCIONES: { id: Seccion; titulo: string }[] = [
  { id: 'REPUESTO', titulo: 'Repuestos' },
  { id: 'PLANCHADO', titulo: 'Mano de obra planchado' },
  { id: 'PINTURA', titulo: 'Mano de obra pintura' },
  { id: 'MECANICA', titulo: 'Mano de obra mecánica y eléctrica' },
];
const MEDIDAS = ['Pza.', 'Jgo', 'Und', 'Mt.', 'Lt.', 'Gl.', 'Kit'];
const IGV = 0.18;
const n = (v: unknown) => Number(v) || 0;
const nuevaKey = () => Math.random().toString(36).slice(2, 10);

/** Total de una línea (misma regla que la función crear_proforma de la base). */
export const totalLinea = (l: Linea) => {
  switch (l.seccion) {
    case 'REPUESTO': return redondear2((n(l.cantidad) || 1) * (l.usa_alternativo ? n(l.costo_alternativo) : n(l.costo_unitario)));
    case 'PINTURA': return redondear2(n(l.panos) * n(l.costo_unitario));
    default: return n(l.horasHombre) > 0 && n(l.costo_unitario) > 0 ? redondear2(n(l.horasHombre) * n(l.costo_unitario)) : redondear2(n(l.costoManoObra));
  }
};

const cantidadLinea = (l: Linea) =>
  l.seccion === 'REPUESTO' ? `${n(l.cantidad) || 1} ${l.medida ?? 'Pza.'}` : l.seccion === 'PINTURA' ? `${n(l.panos)} paño(s)` : n(l.horasHombre) > 0 ? `${n(l.horasHombre)} h` : '';

/** Líneas y piezas de una proforma guardada, para volver a editarla. */
function desdeGuardada(q: any): { lineas: Linea[]; piezas: Pieza[] } {
  const num = (v: any) => (v == null ? '' : Number(v));
  const lineas = [...(q.items ?? [])].sort((a: any, b: any) => (a.orden ?? 0) - (b.orden ?? 0)).map((i: any): Linea => ({
    key: i.id, seccion: i.seccion ?? 'PLANCHADO', descripcion: i.descripcion ?? '', adicional: !!i.adicional || undefined,
    origen: i.zonaId && i.subcomponenteId ? `${i.zonaId}|${i.subcomponenteId}` : undefined,
    zonaId: i.zonaId ?? undefined, zonaLabel: i.zonaLabel ?? undefined, subcomponenteId: i.subcomponenteId ?? undefined, subcomponenteLabel: i.subcomponenteLabel ?? undefined,
    tipoIntervencion: i.tipoIntervencion ?? undefined, nivelDanio: i.nivelDanio ?? undefined,
    cantidad: num(i.cantidad), medida: i.medida ?? undefined, costo_unitario: num(i.costo_unitario), costo_alternativo: num(i.costo_alternativo), usa_alternativo: !!i.usa_alternativo,
    horasHombre: num(i.horasHombre), panos: num(i.panos), costoManoObra: num(i.costoManoObra),
  }));
  const piezas: Pieza[] = [];
  for (const l of lineas) {
    if (!l.origen || !l.tipoIntervencion || !ZONE_BY_ID[l.zonaId!]?.subcomponents.some(s => s.id === l.subcomponenteId)) continue;
    let p = piezas.find(x => `${x.zonaId}|${x.subcomponenteId}` === l.origen);
    if (!p) piezas.push(p = { zonaId: l.zonaId!, subcomponenteId: l.subcomponenteId!, tipos: [], nivel: l.nivelDanio ?? 'MODERADO' });
    if (!p.tipos.includes(l.tipoIntervencion)) p.tipos.push(l.tipoIntervencion);
    if (l.seccion === 'PINTURA') p.panos = n(l.panos);
  }
  return { lineas, piezas };
}
/** Días que salen de las horas y paños de unas líneas (6 HH = 1 día, planchado + pintura + mecánica). */
const diasSugeridos = (ls: Linea[]) => {
  const hh = (s: Seccion) => ls.filter(l => l.seccion === s).reduce((a, l) => a + (s === 'PINTURA' ? n(l.panos) * HORAS_POR_PANO : n(l.horasHombre)), 0);
  return Math.max(1, (['PLANCHADO', 'PINTURA', 'MECANICA'] as Seccion[]).reduce((a, s) => a + Math.ceil(hh(s) / HH_POR_DIA), 0));
};

export default function QuotationForm({ onSuccess, checkinInicial, plantilla, editar: ed }: {
  onSuccess?: (data: unknown) => void; checkinInicial?: string | null; plantilla?: PlantillaMantenimiento | null;
  /** Proforma ya creada que se va a corregir (la que devuelve GET /quotations/:id) */
  editar?: any;
}) {
  const [guardada] = useState(() => ed ? desdeGuardada(ed) : null);
  const queryClient = useQueryClient();

  // ─── Configuración ───
  const { data: cfg, isError: sinCfg } = useQuery({
    queryKey: ['cfg-proforma'],
    queryFn: async () => ({
      baremo: (await api.get('/settings/baremo')).data.data as Baremo,
      tarifario: await leerSetting<Tarifario>('tarifario', TARIFARIO_DEFECTO),
      severidades: await leerSetting<Severidades>('severidades', SEVERIDADES_DEFECTO),
      tiempos: await leerSetting<Tiempos>('tiempos', TIEMPOS_DEFECTO),
    }),
    staleTime: 5 * 60 * 1000,
  });
  const baremo = cfg?.baremo ?? DEFAULT_BAREMO;
  const tarifario = cfg?.tarifario ?? TARIFARIO_DEFECTO;
  const severidades = cfg?.severidades ?? SEVERIDADES_DEFECTO;
  const tiempos = cfg?.tiempos ?? TIEMPOS_DEFECTO;

  const { data: pagadores = [] } = useQuery({
    queryKey: ['pagadores'],
    queryFn: () => leerOPaquete<any[]>(supabase.from('pagadores').select('id, nombre, tipo, moneda, tarifa_pano, tarifa_hora').eq('activo', true).order('nombre'), p => p.pagadores),
  });
  const { data: ingresosBase = [] } = useQuery({
    queryKey: ['ingresos-sin-proforma'],
    queryFn: () => leerOPaquete<any[]>(supabase.from('vehicle_checkins')
      .select('id, numero_ot, fecha, tipo_cliente, aseguradora, empresa_flota, severidad, contacto, kilometraje, danios, cliente:customers(nombre, dni_ruc, telefono, email), vehiculo:vehicles(placa, marca, modelo, anio, color, tipo)')
      .is('cotizacion_id', null).neq('indicador', 'ANULADO').order('fecha', { ascending: false }).limit(60), p => p.ingresos),
  });
  // Ingresos registrados sin internet en este equipo: se pueden usar antes de que tengan O.T.
  const red = useRed(s => s.enLinea);
  const pendientes = useCola(s => s.pendientes), resueltos = useCola(s => s.resueltos);
  const ingresos = useMemo(() => {
    const usados = new Set(pendientes.filter(p => p.tipo === 'PROFORMA').flatMap(p => [p.payload.checkin_op, p.payload.checkin_id]).filter(Boolean));
    return [...pendientes.filter(p => p.tipo === 'INGRESO' && !usados.has(p.id)).map(p => ({ ...p.vista, id: `op:${p.id}`, numero_ot: null, provisional: p.provisional })),
      ...ingresosBase.filter((i: any) => !usados.has(i.id))];
  }, [ingresosBase, pendientes]);

  // ─── Cabecera ───
  const [checkinId, setCheckinId] = useState<string>('');
  const [numeroOt, setNumeroOt] = useState<number | null>(ed?.numero_ot ?? null);
  const [cliente, setCliente] = useState({ nombre: ed?.cliente?.nombre ?? '', dni_ruc: ed?.cliente?.dni_ruc ?? '', telefono: ed?.cliente?.telefono?.replace(/^-$/, '') ?? '', email: ed?.cliente?.email ?? '' });
  const [vehiculo, setVehiculo] = useState({ placa: ed?.vehiculo?.placa ?? '', marca: ed?.vehiculo?.marca ?? '', modelo: ed?.vehiculo?.modelo ?? '', anio: String(ed?.vehiculo?.anio ?? ''),
    color: ed?.vehiculo?.color ?? '', kilometraje: String(ed?.vehiculo?.kilometraje ?? '') });
  const [tipoVehiculo, setTipoVehiculo] = useState<TipoVehiculo>(ed?.vehiculo?.tipo || 'LIVIANO');
  const [tipoCliente, setTipoCliente] = useState<TipoCliente>(ed?.tipo_cliente || 'PARTICULAR');
  const [aseguradora, setAseguradora] = useState<string>(ed?.aseguradora ?? 'Particular');
  const [empresaFlota, setEmpresaFlota] = useState<string>(ed?.empresa_flota ?? '');
  const [contactos, setContactos] = useState<Contacto[]>(() => leerContactos(ed?.contacto));
  const [siniestro, setSiniestro] = useState<string>(ed?.numeroSiniestro ?? '');
  const [severidad, setSeveridad] = useState<'LEVE' | 'MEDIO' | 'FUERTE'>(ed?.severidad || 'LEVE');
  const [moneda, setMoneda] = useState<'PEN' | 'USD'>(ed?.moneda ?? plantilla?.moneda ?? 'PEN');
  const [tipoCambio, setTipoCambio] = useState(ed?.tipoCambio ? String(Number(ed.tipoCambio)) : '');
  const [tarifaPano, setTarifaPano] = useState<number | string>(ed ? n(ed.tarifa_pano) : TARIFARIO_DEFECTO.PARTICULAR.pano);
  const [tipoPintura, setTipoPintura] = useState<TipoPintura>(ed?.tipo_pintura ?? 'SOLIDO');
  // Tarifa por paño que va en cada línea: la base por el recargo del tipo de pintura
  const panoCon = (base: number | string, tp: TipoPintura = tipoPintura) => redondear2(n(base) * RECARGO_PINTURA[tp]);
  const tarifaPanoEf = panoCon(tarifaPano);
  const [tarifaHora, setTarifaHora] = useState<number | string>(ed ? n(ed.tarifa_hora) : TARIFARIO_DEFECTO.PARTICULAR.hora);
  const [origenRep, setOrigenRep] = useState<'NINGUNO' | 'LIMA' | 'IMPORTACION'>(ed?.origen_repuestos ?? 'NINGUNO');
  const [diasRep, setDiasRep] = useState<number | string>(ed?.dias_repuestos ?? 0);
  const [diasMec, setDiasMec] = useState<number | string>(ed?.dias_mecanico || TIEMPOS_DEFECTO.MECANICO);
  // Si los días eran los sugeridos, se siguen recalculando con las líneas
  const [diasTrabajo, setDiasTrabajo] = useState<number | string>(guardada && ed.dias_trabajo != null && n(ed.dias_trabajo) !== diasSugeridos(guardada.lineas) ? ed.dias_trabajo : '');
  const [notas, setNotas] = useState<string>(ed?.notas ?? '');
  const [motivo, setMotivo] = useState('');
  const [validez, setValidez] = useState<number>(ed?.validezDias ?? 15);
  const [descCorp, setDescCorp] = useState(n(ed?.descuento_pct) > 0);
  const [mantenimiento, setMantenimiento] = useState(!!plantilla || ed?.tipo_servicio === 'MANTENIMIENTO');

  // ─── Piezas del diagrama → líneas ───
  const [activeZone, setActiveZone] = useState<string | null>(null);
  const [ampliado, setAmpliado] = useState(false);
  useEffect(() => {
    if (!ampliado) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAmpliado(false); };
    window.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [ampliado]);
  const [piezas, setPiezas] = useState<Pieza[]>(guardada?.piezas ?? []);
  const lineasPlantilla = useMemo<Linea[]>(() => (plantilla?.lineas ?? []).map(l => {
    const x: Linea = { ...l, key: l.ref };
    return n(x[campoPrecio(x)]) ? x : { ...x, [campoPrecio(x)]: '' };
  }), [plantilla]);
  const sumaPlantilla = redondear2(lineasPlantilla.reduce((a, l) => a + totalLinea(l), 0));
  const [lineas, setLineas] = useState<Linea[]>(guardada?.lineas ?? lineasPlantilla);

  // Autoguardado: recupera la proforma a medio hacer (las fotos no, por su tamaño)
  // Al corregir, las tarifas son las de la proforma y no las del tarifario de hoy
  const recuperada = useRef(!!ed);
  const borrador = useBorrador(`proforma-${ed ? `corregir-${ed.id}-${ed.editado_at ?? ''}` : plantilla ? `jalada-${plantilla.origen_proforma_id ?? plantilla.origen_anterior}` : checkinInicial ?? 'nueva'}`,
    { checkinId, numeroOt, cliente, vehiculo, tipoVehiculo, tipoCliente, aseguradora, empresaFlota, contactos, siniestro, severidad, moneda, tipoCambio, tarifaPano, tipoPintura,
      tarifaHora, origenRep, diasRep, diasMec, diasTrabajo, notas, validez, descCorp, mantenimiento, piezas, lineas },
    v => {
      recuperada.current = true;
      setCheckinId(v.checkinId); setNumeroOt(v.numeroOt); setCliente(v.cliente); setVehiculo(v.vehiculo); setTipoVehiculo(v.tipoVehiculo); setTipoCliente(v.tipoCliente);
      setAseguradora(v.aseguradora); setEmpresaFlota(v.empresaFlota); setContactos(v.contactos); setSiniestro(v.siniestro); setSeveridad(v.severidad); setMoneda(v.moneda);
      setTipoCambio(v.tipoCambio); setTarifaPano(v.tarifaPano); setTipoPintura(v.tipoPintura); setTarifaHora(v.tarifaHora); setOrigenRep(v.origenRep); setDiasRep(v.diasRep);
      setDiasMec(v.diasMec); setDiasTrabajo(v.diasTrabajo); setNotas(v.notas); setValidez(v.validez); setDescCorp(v.descCorp); setMantenimiento(!!v.mantenimiento); setPiezas(v.piezas); setLineas(v.lineas);
    },
    // Con solo lo que se precarga no hay nada que recuperar
    ed ? false : (plantilla ? JSON.stringify(lineas) === JSON.stringify(lineasPlantilla) : !lineas.length) && !notas && (checkinInicial ? checkinId === checkinInicial : !cliente.nombre && !vehiculo.placa));

  // Tarifas y moneda según el tipo de cliente
  // Tarifa del tipo de cliente; si la aseguradora / flota tiene precios propios (Configuración), mandan esos
  const aplicarTarifa = (t: TipoCliente, pagador?: string) => {
    const base = tarifario[t] ?? TARIFARIO_DEFECTO[t];
    const pg: any = pagador ? (pagadores as any[]).find(p => p.nombre === pagador) : null;
    const tf = { moneda: pg?.moneda || base.moneda, pano: pg?.tarifa_pano != null ? Number(pg.tarifa_pano) : base.pano, hora: pg?.tarifa_hora != null ? Number(pg.tarifa_hora) : base.hora };
    // Lo jalado manda en la moneda; la tarifa solo sirve para los adicionales
    if (plantilla && tf.moneda !== plantilla.moneda) return;
    setMoneda(tf.moneda); setTarifaPano(tf.pano); setTarifaHora(tf.hora);
    setLineas(prev => prev.map(l => l.ref ? l :
      l.seccion === 'PINTURA' ? { ...l, costo_unitario: panoCon(tf.pano) }
        : (l.seccion === 'PLANCHADO' || l.seccion === 'MECANICA') && n(l.horasHombre) > 0 ? { ...l, costo_unitario: tf.hora } : l));
  };
  useEffect(() => { if (cfg && !recuperada.current) aplicarTarifa(tipoCliente); }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarTipoCliente = (t: TipoCliente, paga: string) => {
    setTipoCliente(t);
    setAseguradora(paga);
    aplicarTarifa(t, paga);
  };

  // El ingreso elegido se envió mientras se hacía la proforma: ya tiene O.T.
  useEffect(() => {
    const r = checkinId.startsWith('op:') ? resueltos[checkinId.slice(3)] : null;
    if (r) { setCheckinId(r.id); setNumeroOt(r.numero_ot); }
  }, [checkinId, resueltos]);

  // Precarga desde un ingreso (check-in)
  const usarIngreso = (id: string) => {
    setCheckinId(id);
    const ck: any = ingresos.find((x: any) => x.id === id);
    if (!ck) { setNumeroOt(null); return; }
    setNumeroOt(ck.numero_ot);
    setCliente({ nombre: ck.cliente?.nombre ?? '', dni_ruc: ck.cliente?.dni_ruc ?? '', telefono: ck.cliente?.telefono ?? '', email: ck.cliente?.email ?? '' });
    setVehiculo({ placa: ck.vehiculo?.placa ?? '', marca: ck.vehiculo?.marca ?? '', modelo: ck.vehiculo?.modelo ?? '',
      anio: ck.vehiculo?.anio ? String(ck.vehiculo.anio) : '', color: ck.vehiculo?.color ?? '', kilometraje: ck.kilometraje ? String(ck.kilometraje) : '' });
    setTipoVehiculo((ck.vehiculo?.tipo as TipoVehiculo) || 'LIVIANO');
    if (ck.tipo_cliente) { setTipoCliente(ck.tipo_cliente); aplicarTarifa(ck.tipo_cliente, ck.aseguradora); }
    setAseguradora(ck.aseguradora || (ck.tipo_cliente === 'PARTICULAR' ? 'Particular' : ''));
    setEmpresaFlota(ck.empresa_flota ?? ''); setContactos(leerContactos(ck.contacto));
    if (ck.severidad) setSeveridad(ck.severidad);
    // Lo marcado en recepción como daño del siniestro entra con sus trabajos; lo preexistente no se cotiza
    const nuevas: Pieza[] = paraProforma(ck.danios).filter(d => !piezas.some(p => p.zonaId === d.zonaId && p.subcomponenteId === d.subcomponenteId))
      .map(d => ({ zonaId: d.zonaId, subcomponenteId: d.subcomponenteId, nivel: d.nivel ?? 'MODERADO',
        tipos: d.nivel === 'PERDIDA' && !d.trabajos!.includes('REEMPLAZO') ? ['REEMPLAZO', ...d.trabajos!] : d.trabajos! }));
    if (nuevas.length) {
      setPiezas(prev => [...prev, ...nuevas]);
      setLineas(prev => [...prev, ...nuevas.flatMap(p => generarLineas(p, []))]);
      if (ck.tipo_cliente) aplicarTarifa(ck.tipo_cliente, ck.aseguradora);
      toast.success(`${nuevas.length} pieza(s) del siniestro traídas de recepción`);
    }
  };
  const danios = useMemo(() => leerDanios(ingresos.find((x: any) => x.id === checkinId)?.danios), [ingresos, checkinId]);
  useEffect(() => { if (checkinInicial && ingresos.length && (cfg || sinCfg) && !recuperada.current && checkinId !== checkinInicial) usarIngreso(checkinInicial); }, [checkinInicial, ingresos.length, !!cfg, sinCfg]); // eslint-disable-line react-hooks/exhaustive-deps

  const generarLineas = (pz: Pieza, previas: Linea[]): Linea[] => {
    const zona = ZONE_BY_ID[pz.zonaId];
    const sub = zona.subcomponents.find(s => s.id === pz.subcomponenteId)!;
    const nombre = `${sub.label} — ${zona.label}`;
    const base = { origen: `${pz.zonaId}|${pz.subcomponenteId}`, zonaId: pz.zonaId, zonaLabel: zona.label, subcomponenteId: sub.id,
      subcomponenteLabel: sub.label, nivelDanio: pz.nivel };
    const mecanica = CATS_MECANICA.has(categoriaDe(sub.id));
    const secMO: Seccion = mecanica ? 'MECANICA' : 'PLANCHADO';
    const horas = (tipo: InterventionType) => horasPara(baremo, sub.id, tipo, pz.nivel);
    const panos = pz.panos ?? panosPara(sub.id, pz.nivel === 'PERDIDA' ? 'FUERTE' : pz.nivel);
    const repuestoPrevio = previas.find(l => l.origen === base.origen && l.seccion === 'REPUESTO');
    const out: Linea[] = [];
    const mo = (tipo: InterventionType, descripcion: string, h: number): Linea => ({ key: nuevaKey(), ...base, tipoIntervencion: tipo, seccion: secMO, descripcion, horasHombre: h, costo_unitario: tarifaHora });
    // La pintura va una sola vez por pieza aunque se marquen varios trabajos que la incluyan
    let pintada = false;
    const pint = (tipo: InterventionType) => {
      if (pintada || panos <= 0) return;
      pintada = true;
      out.push({ key: nuevaKey(), ...base, tipoIntervencion: tipo, seccion: 'PINTURA', descripcion: `Pintar ${nombre}`, panos, costo_unitario: tarifaPanoEf });
    };
    for (const tipo of ordenar(pz.tipos)) {
      switch (tipo) {
        case 'REEMPLAZO':
          out.push({ key: nuevaKey(), ...base, tipoIntervencion: tipo, seccion: 'REPUESTO', descripcion: nombre, cantidad: repuestoPrevio?.cantidad ?? 1,
            medida: repuestoPrevio?.medida ?? 'Pza.', costo_unitario: repuestoPrevio?.costo_unitario ?? '',
            costo_alternativo: repuestoPrevio?.costo_alternativo ?? '', usa_alternativo: repuestoPrevio?.usa_alternativo ?? false });
          out.push(mo(tipo, `Desmontaje y cambio de ${nombre}`, horas('REEMPLAZO')));
          pint(tipo);
          break;
        case 'PLANCHADO': out.push(mo(tipo, `Planchar ${nombre}`, horas('PLANCHADO'))); break;
        case 'MASILLA_Y_PINTURA':
          out.push(mo(tipo, `Masillar y preparar ${nombre}`, Math.max(0.5, redondear2(horas('MASILLA_Y_PINTURA') - horas('PINTURA_SOLAMENTE')))));
          pint(tipo);
          break;
        case 'PINTURA_SOLAMENTE':
          if (panos > 0) pint(tipo);
          else if (!pz.tipos.includes('MASILLA_Y_PINTURA') && !pz.tipos.includes('REEMPLAZO')) out.push(mo(tipo, `Pintar ${nombre}`, horas('PINTURA_SOLAMENTE')));
          break;
        case 'REPARACION': out.push(mo(tipo, `Reparar ${nombre}`, horas('REPARACION'))); break;
        default: out.push({ ...mo(tipo, `${tipo === 'LIMPIEZA_DETAILING' ? 'Limpieza de' : 'Revisión / diagnóstico de'} ${nombre}`, horas(tipo)), seccion: 'MECANICA' });
      }
    }
    return out;
  };

  // Marcar / desmarcar la pieza entera
  const togglePieza = (zonaId: string, subcomponenteId: string, tipo: InterventionType, nivel: NivelDanio = 'MODERADO') => {
    const origen = `${zonaId}|${subcomponenteId}`;
    const existe = piezas.find(p => p.zonaId === zonaId && p.subcomponenteId === subcomponenteId);
    if (existe) {
      setPiezas(prev => prev.filter(p => p !== existe));
      setLineas(prev => prev.filter(l => l.origen !== origen));
      return;
    }
    const pz: Pieza = { zonaId, subcomponenteId, tipos: [nivel === 'PERDIDA' ? 'REEMPLAZO' : tipo], nivel };
    setPiezas(prev => [...prev, pz]);
    setLineas(prev => [...prev.filter(l => l.origen !== origen), ...generarLineas(pz, prev)]);
  };

  // Sumar o quitar un trabajo a una pieza ya marcada (puede llevar varios)
  const toggleTrabajo = (zonaId: string, subcomponenteId: string, tipo: InterventionType) => {
    const origen = `${zonaId}|${subcomponenteId}`;
    const existe = piezas.find(p => p.zonaId === zonaId && p.subcomponenteId === subcomponenteId);
    if (!existe) return togglePieza(zonaId, subcomponenteId, tipo);
    const tipos = existe.tipos.includes(tipo) ? existe.tipos.filter(t => t !== tipo) : [...existe.tipos, tipo];
    if (!tipos.length) return togglePieza(zonaId, subcomponenteId, tipo);
    const pz: Pieza = { ...existe, tipos };
    setPiezas(prev => prev.map(p => p === existe ? pz : p));
    setLineas(prev => [...prev.filter(l => l.origen !== origen), ...generarLineas(pz, prev)]);
  };

  const cambiarNivelPieza = (origen: string, nivel: NivelDanio) => {
    const pz = piezas.find(p => `${p.zonaId}|${p.subcomponenteId}` === origen);
    if (!pz) return;
    const nueva: Pieza = { ...pz, nivel, tipos: nivel === 'PERDIDA' && !pz.tipos.includes('REEMPLAZO') ? ['REEMPLAZO', ...pz.tipos] : pz.tipos };
    setPiezas(prev => prev.map(p => p === pz ? nueva : p));
    setLineas(prev => [...prev.filter(l => l.origen !== origen), ...generarLineas(nueva, prev)]);
  };

  // Paños elegidos a mano para una pieza (menos o más que el paño entero)
  const cambiarPanosPieza = (origen: string, panos: number) => {
    const pz = piezas.find(p => `${p.zonaId}|${p.subcomponenteId}` === origen);
    if (!pz) return;
    const nueva: Pieza = { ...pz, panos };
    setPiezas(prev => prev.map(p => p === pz ? nueva : p));
    setLineas(prev => {
      const pint = prev.find(l => l.origen === origen && l.seccion === 'PINTURA');
      if (pint && panos > 0) return prev.map(l => l === pint ? { ...l, panos } : l);
      return [...prev.filter(l => l.origen !== origen), ...generarLineas(nueva, prev)];
    });
  };
  const panosDe = (origen: string) => {
    const l = lineas.find(x => x.origen === origen && x.seccion === 'PINTURA');
    return l ? n(l.panos) : 0;
  };
  const SelectorPanos = ({ origen, compacto = false }: { origen: string; compacto?: boolean }) => {
    const actual = panosDe(origen);
    if (compacto) return (
      <select className="bg-transparent text-xs font-semibold text-pink-700 min-h-[34px]" value={String(actual)} title="Paños de pintura"
        onChange={e => cambiarPanosPieza(origen, Number(e.target.value))}>
        <option value="0">Sin pintura</option>
        {OPCIONES_PANOS.map(o => <option key={o} value={o}>{fmtPanos(o)} paño{o === 1 ? '' : 's'}</option>)}
      </select>
    );
    return (
      <div className="mt-2">
        <p className="text-[9px] text-slate-500 font-bold uppercase tracking-wider mb-1.5">Paños de pintura (menos de un paño si es parcial):</p>
        <div className="flex flex-wrap gap-1 items-center">
          {PANOS_RAPIDOS.map(o => (
            <button key={o} type="button" onClick={() => cambiarPanosPieza(origen, o)}
              className={clsx('min-w-[38px] min-h-[30px] px-2 rounded border text-[11px] font-bold', actual === o ? 'bg-pink-500 border-pink-500 text-white' : 'bg-pink-500/5 border-pink-500/20 text-pink-700')}>
              {fmtPanos(o)}
            </button>
          ))}
          <select className="min-h-[30px] rounded border border-surface-700 text-[11px] px-1" value={PANOS_RAPIDOS.includes(actual) ? '' : String(actual)}
            onChange={e => e.target.value && cambiarPanosPieza(origen, Number(e.target.value))} aria-label="Otros paños">
            <option value="">Otro…</option>
            {OPCIONES_PANOS.map(o => <option key={o} value={o}>{o.toFixed(2)}</option>)}
          </select>
        </div>
      </div>
    );
  };

  const editarLinea = (key: string, cambios: Partial<Linea>) => setLineas(prev => prev.map(l => l.key === key ? { ...l, ...cambios } : l));
  const quitarLinea = (key: string) => setLineas(prev => prev.filter(l => l.key !== key));
  const agregarLinea = (seccion: Seccion) => setLineas(prev => [...prev, {
    key: nuevaKey(), seccion, descripcion: '',
    ...(seccion === 'REPUESTO' ? { cantidad: 1, medida: 'Pza.', costo_unitario: '' } : {}),
    ...(seccion === 'PINTURA' ? { panos: 1, costo_unitario: tarifaPanoEf } : {}),
    ...(seccion === 'PLANCHADO' || seccion === 'MECANICA' ? { horasHombre: 1, costo_unitario: tarifaHora } : {}),
  }]);

  // ─── Totales y tiempos ───
  const porSeccion = (s: Seccion) => lineas.filter(l => l.seccion === s);
  const subSeccion = (s: Seccion) => redondear2(porSeccion(s).reduce((a, l) => a + totalLinea(l), 0));
  const valorBruto = redondear2(SECCIONES.reduce((a, s) => a + subSeccion(s.id), 0));
  const pctCorp = n(ed?.descuento_pct) || Number(tarifario.descuento_corporativo_pct ?? 5);
  const descuento = descCorp ? redondear2(valorBruto * pctCorp / 100) : 0;
  const valorVenta = redondear2(valorBruto - descuento);
  const igv = redondear2(valorVenta * IGV);
  const total = redondear2(valorVenta + igv);
  const totalPanos = porSeccion('PINTURA').reduce((a, l) => a + n(l.panos), 0);
  const totalHoras = lineas.reduce((a, l) => a + n(l.horasHombre), 0);
  const tope = tarifario.tope_panos_liviano ?? 8;
  const hayMecanica = porSeccion('MECANICA').length > 0;
  // Tiempo de cada área, en días de 6 HH: planchado y mecánica por sus horas, pintura por sus paños (3 h c/u)
  const hhArea = (s: Seccion) => porSeccion(s).reduce((a, l) => a + n(l.horasHombre), 0);
  const hhPlanchado = hhArea('PLANCHADO'), hhMecanica = hhArea('MECANICA'), hhPintura = totalPanos * HORAS_POR_PANO;
  const diasDe = (hh: number) => (hh > 0 ? Math.ceil(hh / HH_POR_DIA) : 0);
  const diasPlanchado = diasDe(hhPlanchado), diasPintura = diasDe(hhPintura), diasMecanica = diasDe(hhMecanica);
  // Las áreas trabajan una tras otra (planchado → pintura), así que el total es la suma
  const diasTrabajoSugerido = Math.max(1, diasPlanchado + diasPintura + diasMecanica);
  const diasTrabajoEf = diasTrabajo === '' ? diasTrabajoSugerido : n(diasTrabajo);
  const fechaEntrega = useMemo(() => {
    const d = ed ? new Date(ed.createdAt) : new Date(); d.setDate(d.getDate() + n(diasRep) + diasTrabajoEf + (hayMecanica ? n(diasMec) : 0));
    return d.toLocaleDateString('es-PE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }, [diasRep, diasTrabajoEf, hayMecanica, diasMec]);
  const simbolo = simboloMoneda(moneda);

  const cambiarOrigenRep = (o: typeof origenRep) => {
    setOrigenRep(o);
    setDiasRep(o === 'LIMA' ? tiempos.LIMA : o === 'IMPORTACION' ? tiempos.IMPORTACION : 0);
  };

  // ─── Fotos (límite según severidad) ───
  const fotosGuardadas: any[] = (ed?.fotos ?? []).filter((f: any) => f.url);
  const maxFotos = Math.max(0, (severidades[severidad]?.fotos ?? 20) - fotosGuardadas.length);
  const [fotos, setFotos] = useState<FotoLocal[]>([]);
  const [procesando, setProcesando] = useState(0);
  const inputCamara = useRef<HTMLInputElement>(null);
  const inputGaleria = useRef<HTMLInputElement>(null);
  const agregarFotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const espacio = maxFotos - fotos.length;
    if (espacio <= 0) { toast.error(`Máximo ${maxFotos} fotos para severidad ${severidad.toLowerCase()}`); return; }
    const lista = Array.from(files).filter(f => f.type.startsWith('image/')).slice(0, espacio);
    setProcesando(x => x + lista.length);
    for (const file of lista) {
      try {
        const c = await comprimirImagen(file);
        setFotos(prev => [...prev, { id: nuevaKey(), blob: c.blob, url: URL.createObjectURL(c.blob), tipo: c.tipo, width: c.width, height: c.height, originalBytes: file.size, zonaId: activeZone ?? '' }]);
      } catch { toast.error(`No se pudo procesar ${file.name}`); }
      finally { setProcesando(x => x - 1); }
    }
  };

  // ─── Guardar ───
  // Proforma tal como se imprime mientras no tiene número definitivo (la registrada la calcula la base)
  const vistaProvisional = (p: any, provisional: string) => ({
    ...p, numero: provisional, numero_ot: p.numero_ot ?? null, formato: 3, createdAt: new Date().toISOString(),
    fecha_entrega_estimada: new Date(Date.now() - 5 * 3600_000 + ((p.dias_repuestos || 0) + p.dias_trabajo + (p.dias_mecanico || 0)) * 86_400_000).toISOString().slice(0, 10),
    subtotal: valorVenta, descuento, igv, total, vehiculo: { ...p.vehiculo, kilometraje: p.vehiculo.kilometraje || null },
    items: p.items.map((i: any, k: number) => ({ ...i, id: lineas[k].key, orden: k, subtotal: totalLinea(lineas[k]) })),
  });
  const mutation = useMutation({
    mutationFn: async ({ fotos: adjuntas, ...p }: any) => {
      if (ed) {
        const resultado: any = await rpc('editar_proforma', { p_id: ed.id, p: { ...p, editado_at: ed.editado_at ?? null }, p_motivo: motivo || null });
        // La corrección ya quedó guardada: una foto que falle se avisa, no la deshace
        let fallidas = 0;
        for (const x of adjuntas) {
          const id = crypto.randomUUID();
          const path = `${ed.id}/${id}.${x.tipo === 'image/webp' ? 'webp' : 'jpg'}`;
          const { error: e1 } = await supabase.storage.from('proforma-fotos').upload(path, x.blob, { contentType: x.tipo, cacheControl: '31536000', upsert: false });
          const { error: e2 } = e1 ? { error: e1 } : await supabase.from('quotation_photos').insert({ id, cotizacionId: ed.id, path, zonaId: x.zonaId, zonaLabel: x.zonaLabel, width: x.width, height: x.height, bytes: x.blob.size, createdById: useAuthStore.getState().user?.id });
          if (e2) fallidas++;
        }
        return { corregida: true, enviado: true, resultado, fallidas } as any;
      }
      const op = String(p.checkin_id ?? '').startsWith('op:') ? { checkin_op: p.checkin_id.slice(3), checkin_id: undefined } : {};
      const payload = { ...p, ...op };
      const r = await enviar('PROFORMA', `${p.vehiculo.placa} · ${p.cliente.nombre}`, payload,
        adjuntas.map((x: any) => ({ nombre: crypto.randomUUID(), tipo: x.tipo, blob: x.blob, meta: { zonaId: x.zonaId, zonaLabel: x.zonaLabel, width: x.width, height: x.height } })),
        prov => vistaProvisional(payload, prov));
      return r;
    },
    onSuccess: (r) => {
      borrador.limpiar();
      if (r.corregida) {
        toast.success(`Proforma ${r.resultado.numero} corregida`);
        r.resultado.avisos?.forEach((a: string) => toast(a, { icon: '⚠️', duration: 9000 }));
        if (r.fallidas) toast.error(`${r.fallidas} foto(s) no se pudieron subir: vuelve a agregarlas`, { duration: 9000 });
        for (const k of ['quotations', 'orders', 'ingresos', 'ingreso-orden']) queryClient.invalidateQueries({ queryKey: [k] });
        onSuccess?.(r.resultado);
        return;
      }
      if (!r.enviado) {
        toast.success(`Proforma guardada en este equipo como ${r.provisional}. Se enviará al volver internet`, { duration: 7000 });
        onSuccess?.({ pendiente: r.id });
        return;
      }
      toast.success(`Proforma ${r.resultado.numero} creada`);
      if (r.fotosPendientes) toast(`${r.fotosPendientes} foto(s) se terminarán de subir en segundo plano`, { icon: '📷' });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['ingresos-sin-proforma'] });
      onSuccess?.(r.resultado);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || err?.message || 'Error al crear la proforma'),
  });

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lineas.length) return toast.error('Agrega al menos una línea a la proforma');
    if (!cliente.nombre) return toast.error('Falta el nombre del cliente');
    if (!vehiculo.placa || !vehiculo.marca || !vehiculo.modelo) return toast.error('Placa, marca y modelo son obligatorios');
    if (tipoCliente !== 'PARTICULAR' && !aseguradora) return toast.error('Elige la aseguradora / empresa que paga');
    if (lineas.some(l => !l.descripcion.trim())) return toast.error('Hay líneas sin detalle');
    if (lineas.some(l => l.kmTexto && !n(l.km))) return toast.error('Falta el kilometraje del mantenimiento');
    if (sinCfg && !red) return toast.error('Este equipo no tiene guardadas las tarifas del taller. Conéctate un momento a internet y vuelve a guardar: lo escrito no se pierde');
    if (ed && !red) return toast.error('Para corregir una proforma ya registrada necesitas internet. Lo escrito no se pierde');
    if (ed?.aprobada && motivo.trim().length < 5) return toast.error('La proforma ya está aprobada: escribe el motivo de la corrección');
    if (procesando > 0) return toast.error('Espera a que terminen de procesarse las fotos');
    mutation.mutate({
      checkin_id: checkinId || undefined, numero_ot: numeroOt ?? undefined,
      cliente, vehiculo: { ...vehiculo, tipo: tipoVehiculo },
      tipo_cliente: tipoCliente, aseguradora: aseguradora || 'Particular', empresa_flota: empresaFlota || undefined,
      contacto: guardarContactos(contactos), numeroSiniestro: siniestro || undefined, severidad,
      moneda, tipoCambio: n(tipoCambio) > 0 ? n(tipoCambio) : undefined,
      tarifa_pano: n(tarifaPano), tipo_pintura: tipoPintura, descuento_pct: descCorp ? pctCorp : 0, tarifa_hora: n(tarifaHora), valorHora: n(tarifaHora),
      origen_repuestos: origenRep, dias_repuestos: n(diasRep), dias_mecanico: hayMecanica ? n(diasMec) : 0, dias_trabajo: diasTrabajoEf,
      notas: notas || undefined, validezDias: validez,
      tipo_servicio: mantenimiento ? 'MANTENIMIENTO' : undefined,
      origen_proforma_id: plantilla?.origen_proforma_id, origen_anterior: plantilla?.origen_anterior,
      items: lineas.map(l => ({ adicional: l.adicional, ref: l.ref, km: l.ref ? l.km : undefined,
        seccion: l.seccion, descripcion: l.descripcion.trim(), zonaId: l.zonaId, zonaLabel: l.zonaLabel,
        subcomponenteId: l.subcomponenteId, subcomponenteLabel: l.subcomponenteLabel, tipoIntervencion: l.tipoIntervencion, nivelDanio: l.nivelDanio,
        cantidad: l.seccion === 'REPUESTO' ? n(l.cantidad) || 1 : undefined, medida: l.medida,
        costo_unitario: n(l.costo_unitario), costo_alternativo: n(l.costo_alternativo) || undefined, usa_alternativo: !!l.usa_alternativo,
        horasHombre: n(l.horasHombre), panos: l.seccion === 'PINTURA' ? n(l.panos) : undefined, costoManoObra: n(l.costoManoObra),
      })),
      fotos: fotos.map(f => ({ blob: f.blob, tipo: f.tipo, width: f.width, height: f.height, zonaId: f.zonaId || null,
        zonaLabel: f.zonaId ? ZONE_BY_ID[f.zonaId]?.label ?? null : 'Vista general' })),
    });
  };

  const selected = piezas.map(p => ({ zonaId: p.zonaId, subcomponenteId: p.subcomponenteId, tipoIntervencion: ordenar(p.tipos)[0], tipos: ordenar(p.tipos) }));
  const selectedZoneIds = [...new Set(piezas.map(p => p.zonaId))];
  const zonasLista = tipoVehiculo === 'LIVIANO' ? ZONES_BY_VIEW.extra : zonasDeLista(tipoVehiculo);
  const gruposLista = [...new Set(zonasLista.map(z => (z as any).grupo || 'Otras zonas'))];
  const inputCls = 'bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs min-h-[40px] w-full';

  return (
    <form onSubmit={guardar} className="flex flex-col gap-5">
      <AvisoBorrador b={{ recuperado: borrador.recuperado, descartar: () => {
        borrador.descartar();
        recuperada.current = false;
        if (ed) recuperada.current = true;
        else if (checkinInicial) usarIngreso(checkinInicial); else aplicarTarifa('PARTICULAR');
      } }} />
      {plantilla && (
        <div className="rounded-lg border border-brand-500/30 bg-brand-500/10 px-4 py-3 text-sm text-slate-700">
          <p className="font-semibold text-brand-700">Mantenimiento jalado de la proforma {plantilla.numero}{plantilla.placa && <> · <span className="font-mono">{plantilla.placa}</span></>}{plantilla.vehiculo && ` ${plantilla.vehiculo}`}</p>
          <p>Escribe la placa nueva. De las {plantilla.lineas.length} líneas jaladas solo cambia el precio (y el kilometraje, en las que lo llevan); lo demás se agrega como adicional. La proforma original no se toca.</p>
          {plantilla.base != null && Math.abs(sumaPlantilla - n(plantilla.base)) > 0.05 && (
            <p className="flex items-start gap-2 mt-2 text-amber-800"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> Revisa los precios: las líneas suman {simboloMoneda(plantilla.moneda)} {sumaPlantilla.toFixed(2)}, pero la original se cobró en {simboloMoneda(plantilla.moneda)} {n(plantilla.base).toFixed(2)} (sin IGV).</p>
          )}
        </div>
      )}
      {/* 1. Ingreso / cliente / vehículo */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-3 text-sm uppercase tracking-wider">1 · Ingreso, cliente y vehículo</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
          <label className="block md:col-span-1">
            <span className="label">Ingreso (O.T.)</span>
            <select className="select" value={checkinId} disabled={!!ed} onChange={e => usarIngreso(e.target.value)}>
              <option value="">{ed ? (ed.numero_ot ? `O.T. ${ed.numero_ot}` : 'Sin O.T. todavía') : 'Sin ingreso previo (O.T. al aprobar)'}</option>
              {ingresos.map((ck: any) => (
                <option key={ck.id} value={ck.id}>{ck.numero_ot ? `O.T. ${ck.numero_ot}` : `${ck.provisional} (sin enviar)`} · {ck.vehiculo?.placa} · {ck.cliente?.nombre}</option>
              ))}
            </select>
          </label>
          <SelectorCliente tipo={tipoCliente} aseguradora={aseguradora} pagadores={pagadores} onChange={(t, p) => cambiarTipoCliente(t as TipoCliente, p)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block sm:col-span-2"><span className="label">Cliente / propietario *</span>
            <input className="input" value={cliente.nombre} onChange={e => setCliente(p => ({ ...p, nombre: e.target.value }))} /></label>
          <label className="block"><span className="label">DNI / RUC</span>
            <input className="input" inputMode="numeric" maxLength={11} value={cliente.dni_ruc} onChange={e => setCliente(p => ({ ...p, dni_ruc: e.target.value.replace(/\D/g, '') }))} /></label>
          <label className="block"><span className="label">Celular</span>
            <input className="input" inputMode="tel" value={cliente.telefono} onChange={e => setCliente(p => ({ ...p, telefono: e.target.value }))} /></label>
          <label className="block"><span className="label">Flota (si aplica)</span>
            <input className="input" value={empresaFlota} onChange={e => setEmpresaFlota(e.target.value)} placeholder="MB Renting, ALD…" /></label>
          <label className="block"><span className="label">N° siniestro</span>
            <input className="input" value={siniestro} onChange={e => setSiniestro(e.target.value)} /></label>
          <ContactosEditor className="sm:col-span-2 lg:col-span-4" value={contactos} onChange={setContactos} />
          <label className="block"><span className="label">Severidad</span>
            <select className="select" value={severidad} onChange={e => setSeveridad(e.target.value as any)}>
              {SEVERIDADES.map(s => <option key={s.id} value={s.id}>{s.label} · hasta {severidades[s.id]?.fotos} fotos</option>)}
            </select></label>
          <label className="block"><span className="label">Servicio</span>
            <select className="select" value={mantenimiento ? 'M' : ''} disabled={!!plantilla} onChange={e => setMantenimiento(e.target.value === 'M')}>
              <option value="">Siniestro / reparación</option><option value="M">Mantenimiento</option>
            </select></label>
        </div>
        <div className="mt-3">
          <span className="label">Tipo de vehículo *</span>
          <div className="grid grid-cols-3 sm:grid-cols-5 rounded-lg border border-surface-700 overflow-hidden max-w-2xl">
            {TIPOS_VEHICULO.map(t => (
              <button key={t.id} type="button" onClick={() => { setTipoVehiculo(t.id); setActiveZone(null); }}
                className={clsx('min-h-[44px] text-xs sm:text-sm font-semibold', tipoVehiculo === t.id ? 'bg-brand-500 text-white' : 'bg-white text-slate-600')}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-3">
          <label className="block"><span className="label">Placa *</span>
            <input className="input font-mono uppercase" value={vehiculo.placa} onChange={e => setVehiculo(p => ({ ...p, placa: e.target.value.toUpperCase() }))}
              onBlur={async () => {
                if (checkinId) return;
                const r = await buscarPorPlaca(vehiculo.placa);
                if (!r) return;
                if (r.vehiculo) {
                  setVehiculo(p => ({ ...p, marca: p.marca || r.vehiculo!.marca, modelo: p.modelo || r.vehiculo!.modelo, anio: p.anio || (r.vehiculo!.anio ? String(r.vehiculo!.anio) : ''),
                    color: p.color || (r.vehiculo!.color ?? ''), kilometraje: p.kilometraje || (r.vehiculo!.kilometraje ? String(r.vehiculo!.kilometraje) : '') }));
                  if (r.vehiculo.tipo) setTipoVehiculo(r.vehiculo.tipo as TipoVehiculo);
                }
                if (r.cliente) setCliente(p => p.nombre ? p : { nombre: r.cliente!.nombre, dni_ruc: r.cliente!.dni_ruc ?? '', telefono: r.cliente!.telefono ?? '', email: r.cliente!.email ?? '' });
                if (r.anteriores) toast(`${r.anteriores} proforma(s) de esta placa en el sistema anterior (Proformas → Sistema anterior)`, { icon: '🗂️' });
              }} /></label>
          <label className="block"><span className="label">Marca *</span>
            <input className="input" value={vehiculo.marca} onChange={e => setVehiculo(p => ({ ...p, marca: e.target.value }))} /></label>
          <label className="block"><span className="label">Modelo *</span>
            <input className="input" value={vehiculo.modelo} onChange={e => setVehiculo(p => ({ ...p, modelo: e.target.value }))} /></label>
          <label className="block"><span className="label">Año</span>
            <input className="input" inputMode="numeric" value={vehiculo.anio} onChange={e => setVehiculo(p => ({ ...p, anio: e.target.value }))} /></label>
          <label className="block"><span className="label">Color</span>
            <input className="input" value={vehiculo.color} onChange={e => setVehiculo(p => ({ ...p, color: e.target.value }))} /></label>
          <label className="block"><span className="label">Kilometraje</span>
            <input className="input" inputMode="numeric" value={vehiculo.kilometraje} onChange={e => setVehiculo(p => ({ ...p, kilometraje: e.target.value }))} /></label>
        </div>
        {numeroOt && <p className="text-xs text-brand-700 mt-2 font-semibold">Presupuesto N° {String(numeroOt).padStart(6, '0')} (O.T. del ingreso)</p>}
      </div>

      {danios.length > 0 && !plantilla && (
        <div className="card p-4">
          <h3 className="font-semibold text-slate-800 text-sm uppercase tracking-wider">Marcado en recepción</h3>
          <ResumenDanios danios={danios} />
          {danios.some(d => d.tipo === 'PREEXISTENTE') && <p className="text-xs text-amber-700 mt-2">Los daños preexistentes no se cotizan. Si el cliente los quiere reparar, márcalos abajo en el diagrama.</p>}
        </div>
      )}

      {/* 2. Diagrama de daños (lo jalado ya trae sus líneas) */}
      {!plantilla && <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-3 text-sm uppercase tracking-wider flex items-center gap-2">
          2 · Daños (cada pieza genera sus líneas)
          {piezas.length > 0 && <span className="ml-auto badge bg-brand-500/20 text-brand-700 border border-brand-500/30">{piezas.length} pieza(s)</span>}
          <button type="button" onClick={() => setAmpliado(true)} className={clsx('btn-secondary text-xs gap-1 normal-case tracking-normal', piezas.length === 0 && 'ml-auto')}>
            <Maximize2 size={14} /> Ampliar
          </button>
        </h3>
        <div className={ampliado
          ? 'fixed inset-0 z-50 bg-surface-950 overflow-auto p-3 sm:p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)] gap-5 content-start'
          : 'grid grid-cols-1 md:grid-cols-2 gap-5'}>
          {ampliado && (
            <div className="lg:col-span-2 flex items-center gap-3 sticky top-0 z-10 bg-surface-950/95 py-2">
              <p className="font-semibold text-sm text-slate-800 flex-1">Daños · {TIPOS_VEHICULO.find(t => t.id === tipoVehiculo)?.label}{piezas.length > 0 && ` · ${piezas.length} pieza(s)`}</p>
              <button type="button" onClick={() => setAmpliado(false)} className="btn-primary text-xs gap-1"><Minimize2 size={14} /> Cerrar</button>
            </div>
          )}
          <div className="flex flex-col gap-4">
            <div className={ampliado ? '[&_svg]:!max-w-none [&_svg]:!w-full [&_svg]:!max-h-[68vh]' : undefined}>
            {tipoVehiculo === 'LIVIANO'
              ? <VehicleDiagram selectedZones={selectedZoneIds} onZoneClick={z => setActiveZone(p => p === z ? null : z)} activeZone={activeZone ?? undefined} selectedSubcomponents={selected} />
              : <HeavyVehicleDiagram key={tipoVehiculo} tipo={tipoVehiculo} selectedZones={selectedZoneIds} onZoneClick={z => setActiveZone(p => p === z ? null : z)} activeZone={activeZone} selectedSubcomponents={selected} />}
            </div>
            {gruposLista.map(grupo => (
              <div key={grupo}>
                <p className="label flex items-center gap-1.5"><Layers size={12} /> {tipoVehiculo === 'LIVIANO' ? 'Otras zonas' : grupo}</p>
                <div className="flex flex-wrap gap-2">
                  {zonasLista.filter(z => ((z as any).grupo || 'Otras zonas') === grupo).map(z => {
                    const c = piezas.filter(p => p.zonaId === z.id).length;
                    return (
                      <button key={z.id} type="button" onClick={() => setActiveZone(p => p === z.id ? null : z.id)}
                        className={clsx('px-3 py-2 rounded-lg border text-xs font-semibold min-h-[40px]',
                          activeZone === z.id ? 'bg-brand-500 border-brand-500 text-white' : c ? 'bg-brand-50 border-brand-300 text-brand-700' : 'bg-white border-surface-700 text-slate-600')}>
                        {z.label}{c > 0 && ` (${c})`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <ZonePanel zoneId={activeZone} selectedSubcomponents={selected} onToggleSubcomponent={togglePieza} onToggleTrabajo={toggleTrabajo} onClose={() => setActiveZone(null)}
            renderExtra={(zonaId, subId) => {
              const pz = piezas.find(p => p.zonaId === zonaId && p.subcomponenteId === subId);
              return pz && llevaPintura(pz) ? SelectorPanos({ origen: `${zonaId}|${subId}` }) : null;
            }} />
        </div>
        {piezas.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {piezas.map(p => {
              const origen = `${p.zonaId}|${p.subcomponenteId}`;
              const sub = ZONE_BY_ID[p.zonaId]?.subcomponents.find(s => s.id === p.subcomponenteId);
              return (
                <span key={origen} className="inline-flex items-center gap-1 bg-surface-800 border border-surface-700 rounded-lg pl-2 text-xs">
                  {sub?.label}
                  <select className="bg-transparent text-xs font-semibold text-brand-700 min-h-[34px]" value={p.nivel} onChange={e => cambiarNivelPieza(origen, e.target.value as NivelDanio)}>
                    <option value="LEVE">Leve</option><option value="MODERADO">Moderado</option><option value="FUERTE">Fuerte</option><option value="PERDIDA">Pérdida</option>
                  </select>
                  <span className="text-[10px] font-semibold text-slate-500">{ordenar(p.tipos).map(t => INTERVENTION_LABELS[t]).join(' + ')}</span>
                  {llevaPintura(p) && SelectorPanos({ origen, compacto: true })}
                  <button type="button" className="px-2 text-red-500 min-h-[34px]" onClick={() => togglePieza(p.zonaId, p.subcomponenteId, p.tipos[0])} aria-label="Quitar pieza"><X size={14} /></button>
                </span>
              );
            })}
          </div>
        )}
      </div>}

      {/* 3. Secciones AB-OP-F-02 */}
      <div className="card p-4">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <h3 className="font-semibold text-slate-800 text-sm uppercase tracking-wider mr-auto">{plantilla ? 2 : 3} · Presupuesto</h3>
          <label className="block"><span className="label">Moneda</span>
            <select className="select w-28" value={moneda} disabled={!!plantilla} onChange={e => setMoneda(e.target.value as any)}><option value="PEN">S/.</option><option value="USD">US$</option></select></label>
          <label className="block"><span className="label">Tarifa paño ({simbolo})</span>
            <input type="number" step="any" className="input w-24" value={tarifaPano} onChange={e => { setTarifaPano(e.target.value); setLineas(prev => prev.map(l => l.ref ? l : l.seccion === 'PINTURA' ? { ...l, costo_unitario: panoCon(e.target.value) } : l)); }} /></label>
          <label className="block"><span className="label">Pintura</span>
            <select className="select w-40" value={tipoPintura} onChange={e => {
              const tp = e.target.value as TipoPintura;
              setTipoPintura(tp);
              setLineas(prev => prev.map(l => l.ref ? l : l.seccion === 'PINTURA' ? { ...l, costo_unitario: panoCon(tarifaPano, tp) } : l));
            }}>
              {(Object.keys(NOMBRE_PINTURA) as TipoPintura[]).map(t => <option key={t} value={t}>{NOMBRE_PINTURA[t]}</option>)}
            </select>
            {tipoPintura === 'TRICAPA' && <span className="block text-[11px] text-pink-700 mt-0.5">{simbolo} {tarifaPanoEf.toFixed(2)} por paño</span>}
          </label>
          <label className="block"><span className="label">Tarifa hora ({simbolo})</span>
            <input type="number" step="any" className="input w-24" value={tarifaHora} onChange={e => { setTarifaHora(e.target.value); setLineas(prev => prev.map(l => !l.ref && (l.seccion === 'PLANCHADO' || l.seccion === 'MECANICA') && n(l.horasHombre) > 0 ? { ...l, costo_unitario: e.target.value } : l)); }} /></label>
          {moneda === 'USD' && (
            <label className="block"><span className="label">T.C. ref.</span>
              <input type="number" step="any" className="input w-24" value={tipoCambio} onChange={e => setTipoCambio(e.target.value)} placeholder="3.750" /></label>
          )}
        </div>

        {SECCIONES.map(sec => (
          <div key={sec.id} className="mb-5">
            <div className="flex items-center justify-between bg-surface-800 rounded-t-lg px-3 py-2 border border-surface-700">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">{sec.titulo}</p>
              <button type="button" onClick={() => agregarLinea(sec.id)} className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]"><Plus size={14} /> {plantilla ? 'Agregar adicional' : 'Agregar línea'}</button>
            </div>
            <div className="border border-t-0 border-surface-700 rounded-b-lg overflow-x-auto">
              {porSeccion(sec.id).length === 0 && <p className="text-xs text-slate-400 p-3">Sin líneas</p>}
              {porSeccion(sec.id).map(l => l.ref ? (
                <div key={l.key} className="grid grid-cols-12 gap-2 items-center px-3 py-2 border-b border-surface-750 last:border-b-0 min-w-[320px]">
                  <span className="col-span-7 sm:col-span-6 text-xs text-slate-700">{l.kmTexto ? <>
                    {l.descripcion.slice(0, l.descripcion.indexOf(l.kmTexto))}
                    <input className="bg-surface-800 border border-surface-700 rounded px-2 text-xs min-h-[36px] w-20 text-right mx-1" inputMode="numeric" maxLength={7} value={l.km ?? ''}
                      onChange={e => editarLinea(l.key, { km: e.target.value.replace(/\D/g, '') })} aria-label={`Kilometraje de ${l.descripcion}`} />
                    {l.descripcion.slice(l.descripcion.indexOf(l.kmTexto) + l.kmTexto.length)}
                  </> : l.descripcion}
                    <span className="sm:hidden block text-[11px] text-slate-500">{cantidadLinea(l)}</span></span>
                  <span className="hidden sm:block col-span-2 text-right text-xs text-slate-500">{cantidadLinea(l)}</span>
                  <input className={clsx(inputCls, 'col-span-3 sm:col-span-2 text-right')} type="number" step="any" min={0} value={l[campoPrecio(l)] ?? ''} placeholder="0.00"
                    onChange={e => editarLinea(l.key, { [campoPrecio(l)]: e.target.value })} aria-label={`Precio de ${l.descripcion}`} />
                  <span className="col-span-2 sm:col-span-1 text-right font-mono text-xs font-semibold text-slate-800">{totalLinea(l).toFixed(2)}</span>
                  <Lock size={13} className="hidden sm:block col-span-1 justify-self-end mr-2 text-slate-400" aria-label="Línea jalada" />
                </div>
              ) : (
                <div key={l.key} className="grid grid-cols-12 gap-2 items-center px-3 py-2 border-b border-surface-750 last:border-b-0 min-w-[640px]">
                  {sec.id === 'REPUESTO' && (
                    <>
                      <input className={clsx(inputCls, 'col-span-1 text-right')} type="number" step="any" value={l.cantidad ?? ''} onChange={e => editarLinea(l.key, { cantidad: e.target.value })} title="Cantidad" />
                      <select className={clsx(inputCls, 'col-span-1')} value={l.medida ?? 'Pza.'} onChange={e => editarLinea(l.key, { medida: e.target.value })}>{MEDIDAS.map(m => <option key={m}>{m}</option>)}</select>
                      <input className={clsx(inputCls, 'col-span-4')} value={l.descripcion} onChange={e => editarLinea(l.key, { descripcion: e.target.value })} placeholder="Detalle del repuesto" />
                      <input className={clsx(inputCls, 'col-span-2 text-right')} type="number" step="any" value={l.costo_unitario ?? ''} onChange={e => editarLinea(l.key, { costo_unitario: e.target.value })} placeholder="Costo unit." />
                      <div className="col-span-2 flex items-center gap-1">
                        <input className={clsx(inputCls, 'text-right')} type="number" step="any" value={l.costo_alternativo ?? ''} onChange={e => editarLinea(l.key, { costo_alternativo: e.target.value })} placeholder="Alternativo" />
                        <input type="checkbox" className="w-5 h-5" checked={!!l.usa_alternativo} onChange={e => editarLinea(l.key, { usa_alternativo: e.target.checked })} title="Usar alternativo" />
                      </div>
                    </>
                  )}
                  {sec.id === 'PINTURA' && (
                    <>
                      <input className={clsx(inputCls, 'col-span-6')} value={l.descripcion} onChange={e => editarLinea(l.key, { descripcion: e.target.value })} placeholder="Detalle" />
                      <select className={clsx(inputCls, 'col-span-2')} value={String(n(l.panos) || 1)} onChange={e => editarLinea(l.key, { panos: Number(e.target.value) })} title="Paños">
                        {OPCIONES_PANOS.map(o => <option key={o} value={o}>{o.toFixed(2)} paño{o === 1 ? '' : 's'}</option>)}
                      </select>
                      <input className={clsx(inputCls, 'col-span-2 text-right')} type="number" step="any" value={l.costo_unitario ?? ''} onChange={e => editarLinea(l.key, { costo_unitario: e.target.value })} title="Costo por paño" />
                    </>
                  )}
                  {(sec.id === 'PLANCHADO' || sec.id === 'MECANICA') && (
                    <>
                      <input className={clsx(inputCls, 'col-span-6')} value={l.descripcion} onChange={e => editarLinea(l.key, { descripcion: e.target.value })} placeholder="Detalle" />
                      <input className={clsx(inputCls, 'col-span-2 text-right')} type="number" step="any" value={l.horasHombre ?? ''} onChange={e => editarLinea(l.key, { horasHombre: e.target.value, costo_unitario: l.costo_unitario || tarifaHora })} title="Horas" placeholder="Horas" />
                      {n(l.horasHombre) > 0
                        ? <span className="col-span-2 text-[11px] text-slate-500 text-right">× {simbolo} {n(l.costo_unitario)}/h</span>
                        : <input className={clsx(inputCls, 'col-span-2 text-right')} type="number" step="any" value={l.costoManoObra ?? ''} onChange={e => editarLinea(l.key, { costoManoObra: e.target.value })} placeholder="Monto" title="Monto fijo" />}
                    </>
                  )}
                  <span className="col-span-1 text-right font-mono text-xs font-semibold text-slate-800">{totalLinea(l).toFixed(2)}</span>
                  <button type="button" onClick={() => quitarLinea(l.key)} className="col-span-1 justify-self-end text-red-500 p-2" aria-label="Quitar línea"><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
            <p className="text-right text-xs text-slate-600 mt-1">Sub total: <b className="font-mono">{simbolo} {subSeccion(sec.id).toFixed(2)}</b></p>
          </div>
        ))}

        {tipoVehiculo === 'LIVIANO' && totalPanos > tope && (
          <p className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 mb-3">
            <AlertTriangle size={14} /> {totalPanos.toFixed(2)} paños: supera el tope de {tope} (carro completo).
          </p>
        )}
        <div className="flex justify-end">
          <div className="w-72 space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-500"><span>Paños / horas</span><span className="font-mono">{totalPanos.toFixed(2)} · {totalHoras.toFixed(1)} h</span></div>
            <label className="flex items-center justify-between gap-2 text-slate-600 cursor-pointer min-h-[36px]">
              <span className="flex items-center gap-2"><input type="checkbox" className="w-4 h-4" checked={descCorp} onChange={e => setDescCorp(e.target.checked)} /> Descuento corporativo {pctCorp}%</span>
            </label>
            {descCorp && <>
              <div className="flex justify-between text-slate-500"><span>Sub total</span><span className="font-mono">{simbolo} {valorBruto.toFixed(2)}</span></div>
              <div className="flex justify-between text-green-700"><span>Descuento {pctCorp}%</span><span className="font-mono">− {simbolo} {descuento.toFixed(2)}</span></div>
            </>}
            <div className="flex justify-between text-slate-500"><span>Valor venta</span><span className="font-mono">{simbolo} {valorVenta.toFixed(2)}</span></div>
            <div className="flex justify-between text-slate-500"><span>IGV 18%</span><span className="font-mono">{simbolo} {igv.toFixed(2)}</span></div>
            <div className="flex justify-between font-bold text-lg border-t border-surface-700 pt-1.5"><span>Precio venta</span><span className="font-mono text-brand-600">{simbolo} {total.toFixed(2)}</span></div>
          </div>
        </div>
      </div>

      {/* 4. Tiempos */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-3 text-sm uppercase tracking-wider">{plantilla ? 3 : 4} · Tiempos y entrega</h3>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <label className="block"><span className="label">Repuestos</span>
            <select className="select" value={origenRep} onChange={e => cambiarOrigenRep(e.target.value as any)}>
              <option value="NINGUNO">Sin espera</option><option value="LIMA">De Lima</option><option value="IMPORTACION">Importación</option>
            </select></label>
          <label className="block"><span className="label">Días repuestos</span>
            <input type="number" className="input" value={diasRep} onChange={e => setDiasRep(e.target.value)} min={0}
              max={origenRep === 'IMPORTACION' ? tiempos.IMPORTACION_MAX : undefined} /></label>
          <label className="block"><span className="label">Días de trabajo</span>
            <input type="number" className="input" value={diasTrabajo} onChange={e => setDiasTrabajo(e.target.value)} placeholder={`${diasTrabajoSugerido} sugerido`} />
            <span className="block text-[11px] text-slate-500 mt-0.5">6 HH = 1 día · paño = 3 h</span></label>
          <label className="block"><span className="label">Días en mecánico</span>
            <input type="number" className="input" value={diasMec} onChange={e => setDiasMec(e.target.value)} disabled={!hayMecanica} /></label>
          <div className="col-span-2 lg:col-span-5 grid grid-cols-3 gap-2">
            {([['Planchado', hhPlanchado, diasPlanchado, 'h'], ['Pintura', hhPintura, diasPintura, `h · ${totalPanos.toFixed(2)} paños`], ['Mecánica', hhMecanica, diasMecanica, 'h']] as const).map(([area, hh, d, u]) => (
              <div key={area} className="rounded-lg border border-surface-700 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Tiempo de {area.toLowerCase()}</p>
                <p className="font-bold text-slate-800">{d} día{d === 1 ? '' : 's'}</p>
                <p className="text-[11px] text-slate-500">{Number(hh).toFixed(1)} {u}</p>
              </div>
            ))}
          </div>
          <div className="text-sm"><span className="label">Entrega aprox.</span><p className="font-semibold text-brand-700 min-h-[44px] flex items-center">{fechaEntrega}</p></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-3">
          <label className="block"><span className="label">Validez (días)</span>
            <input type="number" className="input" value={validez} onChange={e => setValidez(Number(e.target.value))} /></label>
          <label className="block sm:col-span-3"><span className="label">Notas</span>
            <textarea className="input resize-none" rows={2} value={notas} onChange={e => setNotas(e.target.value)} /></label>
        </div>
      </div>

      {/* 5. Fotos */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-1 text-sm uppercase tracking-wider">{plantilla ? 4 : 5} · Fotos <span className="badge bg-surface-700 text-slate-600 ml-2">{fotosGuardadas.length + fotos.length}/{maxFotos + fotosGuardadas.length}</span></h3>
        <p className="text-xs text-slate-500 mb-3">Límite según severidad ({severidad.toLowerCase()}). Se reducen en la tablet antes de subir.
          {fotos.length > 0 && <> Total {formatoKB(fotos.reduce((a, f) => a + f.blob.size, 0))}.</>}</p>
        <div className="flex flex-wrap gap-2 mb-3">
          <button type="button" className="btn-primary gap-2" onClick={() => inputCamara.current?.click()} disabled={fotos.length >= maxFotos}><Camera size={18} /> Tomar foto</button>
          <button type="button" className="btn-secondary gap-2" onClick={() => inputGaleria.current?.click()} disabled={fotos.length >= maxFotos}><ImagePlus size={18} /> Galería</button>
          <input ref={inputCamara} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { agregarFotos(e.target.files); e.target.value = ''; }} />
          <input ref={inputGaleria} type="file" accept="image/*" multiple className="hidden" onChange={e => { agregarFotos(e.target.files); e.target.value = ''; }} />
          {procesando > 0 && <span className="text-xs text-slate-500 self-center">Procesando {procesando}…</span>}
        </div>
        {fotosGuardadas.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 mb-2">
            {fotosGuardadas.map((f: any) => <img key={f.id} src={f.url} alt={f.zonaLabel ?? ''} className="w-full aspect-[4/3] object-cover rounded-lg border border-surface-700" />)}
          </div>
        )}
        {fotos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {fotos.map(f => (
              <div key={f.id} className="relative rounded-lg overflow-hidden border border-surface-700">
                <img src={f.url} alt="" className="w-full aspect-[4/3] object-cover" />
                <button type="button" onClick={() => setFotos(p => p.filter(x => x.id !== f.id))} className="absolute top-1 right-1 w-8 h-8 rounded-full bg-white/90 text-red-600 flex items-center justify-center" aria-label="Quitar foto"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      {ed && (
        <label className="card p-4 block"><span className="label">Motivo de la corrección{ed.aprobada ? ' *' : ' (opcional)'}</span>
          <input className="input" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Error de digitación, el cliente agregó un trabajo…" />
          <span className="block text-xs text-slate-500 mt-1">Queda guardado cómo estaba antes, quién la cambió y cuándo.{ed.aprobada && ' El cambio se verá también en su orden de trabajo.'}</span></label>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-500 text-center sm:text-left">{lineas.length} línea(s) · Precio venta {simbolo} {total.toFixed(2)}</p>
        <button type="submit" disabled={mutation.isPending || !lineas.length} className="btn-primary gap-2 px-6 w-full sm:w-auto">
          <FileText size={16} /> {mutation.isPending ? 'Guardando…' : ed ? 'Guardar corrección' : 'Generar presupuesto'}
        </button>
      </div>
    </form>
  );
}

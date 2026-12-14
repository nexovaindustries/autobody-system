import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Trash2, FileText, ChevronDown, ChevronUp, Camera, ImagePlus, X, Layers } from 'lucide-react';
import { ASEGURADORAS, InterventionType, INTERVENTION_LABELS } from '@autobody/shared';
import { api } from '@/lib/api';
import VehicleDiagram from '../vehicle/VehicleDiagram';
import HeavyVehicleDiagram from '../vehicle/HeavyVehicleDiagram';
import ZonePanel from '../vehicle/ZonePanel';
import { ZONE_BY_ID, ZONES_BY_VIEW, TIPOS_VEHICULO, TipoVehiculo, zonasDeLista } from '../vehicle/vehicleZonesConfig';
import { Baremo, DEFAULT_BAREMO, horasPara, redondear2, NivelDanio, NIVELES_DANIO } from '@/lib/baremo';
import { comprimirImagen, formatoKB, MAX_FOTOS } from '@/lib/imagenes';
import { Moneda, simboloMoneda } from '@/lib/moneda';
import clsx from 'clsx';

interface QuotationItem {
  zonaId: string;
  zonaLabel: string;
  subcomponenteId: string;
  subcomponenteLabel: string;
  tipoIntervencion: InterventionType;
  nivelDanio: NivelDanio;
  descripcion: string;
  horasHombre: number | string;
  costoManoObra: number | string;
  costoMateriales: number | string;
}

interface SelectedSubcomponent {
  zonaId: string;
  subcomponenteId: string;
  tipoIntervencion: InterventionType;
}

interface FotoLocal {
  id: string;
  blob: Blob;
  url: string;
  tipo: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  originalBytes: number;
  zonaId: string; // '' = vista general
}

const IGV = 0.18;

export default function QuotationForm({ onSuccess }: { onSuccess?: (data: unknown) => void }) {
  const queryClient = useQueryClient();
  const [activeZone, setActiveZone] = useState<string | null>(null);
  const [selectedSubcomponents, setSelectedSubcomponents] = useState<SelectedSubcomponent[]>([]);
  const [items, setItems] = useState<QuotationItem[]>([]);
  const [showItemTable, setShowItemTable] = useState(true);

  const [cliente, setCliente] = useState({ nombre: '', dni_ruc: '', telefono: '', email: '' });
  const [vehiculo, setVehiculo] = useState({ placa: '', marca: '', modelo: '', anio: '', color: '', kilometraje: '' });
  const [tipoVehiculo, setTipoVehiculo] = useState<TipoVehiculo>('LIVIANO');
  const zonasLista = tipoVehiculo === 'LIVIANO' ? ZONES_BY_VIEW.extra : zonasDeLista(tipoVehiculo);
  const gruposLista = [...new Set(zonasLista.map(z => (z as any).grupo || 'Otras zonas'))];
  const zonasParaFotos = Object.values(ZONE_BY_ID).filter(z => (z.vehiculo ?? 'LIVIANO') === tipoVehiculo);
  const cambiarTipoVehiculo = (t: TipoVehiculo) => {
    if (t === tipoVehiculo) return;
    if (items.length > 0 && !window.confirm('Ya hay piezas marcadas. ¿Cambiar el tipo de vehículo? Las piezas marcadas se mantienen.')) return;
    setTipoVehiculo(t);
    setActiveZone(null);
  };
  const [meta, setMeta] = useState({
    aseguradora: 'Particular',
    numeroSiniestro: '',
    tiempoEstimadoDias: 5,
    notas: '',
    validezDias: 15,
  });

  // ─── Baremo de horas hombre (editable por el administrador en "Baremo HH") ───
  const { data: baremoRes } = useQuery<{ success: boolean; data: Baremo }>({
    queryKey: ['baremo'],
    queryFn: () => api.get('/settings/baremo').then(r => r.data),
    staleTime: 5 * 60 * 1000,
  });
  const baremo = baremoRes?.data ?? DEFAULT_BAREMO;

  // ─── Moneda: el valor hora del baremo está en soles; en dólares se convierte con el tipo de cambio ───
  const [moneda, setMoneda] = useState<Moneda>('PEN');
  const [tipoCambio, setTipoCambio] = useState<string>('');
  const simbolo = simboloMoneda(moneda);

  const [valorHora, setValorHora] = useState<number | string>(DEFAULT_BAREMO.valorHora);
  const [valorHoraTocado, setValorHoraTocado] = useState(false);
  useEffect(() => {
    if (baremoRes?.data && !valorHoraTocado && moneda === 'PEN') setValorHora(baremoRes.data.valorHora);
  }, [baremoRes, valorHoraTocado, moneda]);

  const manoObra = (horas: number | string, vh: number | string = valorHora) =>
    redondear2((Number(horas) || 0) * (Number(vh) || 0));
  const totalHoras = redondear2(items.reduce((acc, i) => acc + (Number(i.horasHombre) || 0), 0));

  const cambiarValorHora = (v: string) => {
    setValorHora(v);
    setValorHoraTocado(true);
    setItems(prev => prev.map(i => ({ ...i, costoManoObra: manoObra(i.horasHombre, v) })));
  };

  // Cambio de moneda: convierte valor hora y materiales con el tipo de cambio
  const cambiarMoneda = (nueva: Moneda) => {
    if (nueva === moneda) return;
    const tc = Number(tipoCambio);
    if (!(tc > 0)) {
      toast.error('Primero ingresa el tipo de cambio (soles por dólar)');
      return;
    }
    const convertir = (n: number | string) => {
      const v = Number(n) || 0;
      return redondear2(nueva === 'USD' ? v / tc : v * tc);
    };
    const nuevoVH = convertir(valorHora);
    setMoneda(nueva);
    setValorHora(nuevoVH);
    setItems(prev => prev.map(i => ({
      ...i,
      costoManoObra: manoObra(i.horasHombre, nuevoVH),
      costoMateriales: i.costoMateriales === '' ? '' : convertir(i.costoMateriales),
    })));
  };

  const subtotal = items.reduce((acc, i) => acc + (Number(i.costoManoObra) || 0) + (Number(i.costoMateriales) || 0), 0);
  const igv = subtotal * IGV;
  const total = subtotal + igv;

  // ─── Fotos ───
  const [fotos, setFotos] = useState<FotoLocal[]>([]);
  const [procesando, setProcesando] = useState(0);
  const inputCamara = useRef<HTMLInputElement>(null);
  const inputGaleria = useRef<HTMLInputElement>(null);
  useEffect(() => () => fotos.forEach(f => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const agregarFotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const lista = Array.from(files).filter(f => f.type.startsWith('image/'));
    const espacio = MAX_FOTOS - fotos.length;
    if (espacio <= 0) { toast.error(`Máximo ${MAX_FOTOS} fotos por proforma`); return; }
    if (lista.length > espacio) toast(`Solo se agregan ${espacio} foto(s): máximo ${MAX_FOTOS} por proforma`);
    const aProcesar = lista.slice(0, espacio);
    setProcesando(n => n + aProcesar.length);
    for (const file of aProcesar) {
      try {
        const c = await comprimirImagen(file);
        setFotos(prev => [...prev, {
          id: crypto.randomUUID(),
          blob: c.blob,
          url: URL.createObjectURL(c.blob),
          tipo: c.tipo,
          width: c.width,
          height: c.height,
          originalBytes: file.size,
          zonaId: activeZone ?? '',
        }]);
      } catch {
        toast.error(`No se pudo procesar ${file.name}`);
      } finally {
        setProcesando(n => n - 1);
      }
    }
  };

  const quitarFoto = (id: string) => setFotos(prev => {
    const f = prev.find(x => x.id === id);
    if (f) URL.revokeObjectURL(f.url);
    return prev.filter(x => x.id !== id);
  });

  const pesoFotos = fotos.reduce((a, f) => a + f.blob.size, 0);
  const pesoOriginal = fotos.reduce((a, f) => a + f.originalBytes, 0);

  const mutation = useMutation({
    mutationFn: (data: unknown) => api.post('/quotations', data).then(r => r.data),
    onSuccess: (data) => {
      toast.success(`Proforma ${data.data.numero} creada exitosamente`);
      if (data.data.fotosFallidas > 0) {
        toast.error(`${data.data.fotosFallidas} foto(s) no se pudieron subir`);
      }
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      onSuccess?.(data.data);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || err?.message || 'Error al crear la proforma'),
  });

  const handleZoneClick = (zoneId: string) => {
    setActiveZone(prev => prev === zoneId ? null : zoneId);
  };

  const handleToggleSubcomponent = (zonaId: string, subcomponenteId: string, tipo: InterventionType, nivel: NivelDanio = 'MODERADO') => {
    const existing = selectedSubcomponents.find(
      s => s.zonaId === zonaId && s.subcomponenteId === subcomponenteId
    );

    if (existing) {
      if (existing.tipoIntervencion !== tipo) {
        // Otro tipo de trabajo sobre la misma pieza: se actualiza en lugar de quitarla
        setSelectedSubcomponents(prev => prev.map(
          s => s.zonaId === zonaId && s.subcomponenteId === subcomponenteId
            ? { ...s, tipoIntervencion: tipo }
            : s
        ));
        setItems(prev => prev.map(i => {
          if (!(i.zonaId === zonaId && i.subcomponenteId === subcomponenteId)) return i;
          const horas = horasPara(baremo, subcomponenteId, tipo, i.nivelDanio);
          return { ...i, tipoIntervencion: tipo, horasHombre: horas, costoManoObra: manoObra(horas) };
        }));
      } else {
        setSelectedSubcomponents(prev => prev.filter(
          s => !(s.zonaId === zonaId && s.subcomponenteId === subcomponenteId)
        ));
        setItems(prev => prev.filter(
          i => !(i.zonaId === zonaId && i.subcomponenteId === subcomponenteId)
        ));
      }
    } else {
      const zone = ZONE_BY_ID[zonaId];
      const sub = zone.subcomponents.find(s => s.id === subcomponenteId)!;
      const tipoFinal: InterventionType = nivel === 'PERDIDA' ? 'REEMPLAZO' : tipo;
      const horas = horasPara(baremo, subcomponenteId, tipoFinal, nivel);
      setSelectedSubcomponents(prev => [...prev, { zonaId, subcomponenteId, tipoIntervencion: tipoFinal }]);
      setItems(prev => [...prev, {
        zonaId,
        zonaLabel: zone.label,
        subcomponenteId,
        subcomponenteLabel: sub.label,
        tipoIntervencion: tipoFinal,
        nivelDanio: nivel,
        descripcion: '',
        horasHombre: horas,
        costoManoObra: manoObra(horas),
        costoMateriales: '',
      }]);
    }
  };

  const updateItem = (idx: number, field: keyof QuotationItem, value: string | number) => {
    const item = items[idx];
    let tipoNuevo: InterventionType | null = null;

    setItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      if (field === 'tipoIntervencion') {
        const tipo = value as InterventionType;
        tipoNuevo = tipo;
        const horas = horasPara(baremo, it.subcomponenteId, tipo, it.nivelDanio);
        return { ...it, tipoIntervencion: tipo, horasHombre: horas, costoManoObra: manoObra(horas) };
      }
      if (field === 'nivelDanio') {
        const nivel = value as NivelDanio;
        // Pérdida total: la pieza no se repara, se reemplaza
        const tipo: InterventionType = nivel === 'PERDIDA' ? 'REEMPLAZO' : it.tipoIntervencion;
        if (tipo !== it.tipoIntervencion) tipoNuevo = tipo;
        const horas = horasPara(baremo, it.subcomponenteId, tipo, nivel);
        return { ...it, nivelDanio: nivel, tipoIntervencion: tipo, horasHombre: horas, costoManoObra: manoObra(horas) };
      }
      if (field === 'horasHombre') {
        return { ...it, horasHombre: value, costoManoObra: manoObra(value) };
      }
      return { ...it, [field]: value };
    }));

    // mantener el diagrama/panel en sincronía con el tipo de trabajo
    const tipoCalculado = field === 'tipoIntervencion'
      ? (value as InterventionType)
      : field === 'nivelDanio' && value === 'PERDIDA' ? 'REEMPLAZO' as InterventionType : tipoNuevo;
    if (tipoCalculado && item) {
      setSelectedSubcomponents(prev => prev.map(s =>
        s.zonaId === item.zonaId && s.subcomponenteId === item.subcomponenteId
          ? { ...s, tipoIntervencion: tipoCalculado }
          : s
      ));
    }
  };

  const removeItem = (idx: number) => {
    const item = items[idx];
    setItems(prev => prev.filter((_, i) => i !== idx));
    setSelectedSubcomponents(prev => prev.filter(
      s => !(s.zonaId === item.zonaId && s.subcomponenteId === item.subcomponenteId)
    ));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) { toast.error('Agrega al menos un ítem a la proforma'); return; }
    if (!cliente.nombre || !cliente.telefono) { toast.error('Nombre y teléfono del cliente son obligatorios'); return; }
    if (!vehiculo.placa || !vehiculo.marca || !vehiculo.modelo) { toast.error('Placa, marca y modelo son obligatorios'); return; }
    if (moneda === 'USD' && !(Number(tipoCambio) > 0)) { toast.error('Ingresa el tipo de cambio para cotizar en dólares'); return; }
    if (procesando > 0) { toast.error('Espera a que terminen de procesarse las fotos'); return; }

    mutation.mutate({
      cliente: {
        nombre: cliente.nombre,
        dni_ruc: cliente.dni_ruc || undefined,
        telefono: cliente.telefono,
        email: cliente.email || undefined,
      },
      vehiculo: {
        placa: vehiculo.placa,
        marca: vehiculo.marca,
        modelo: vehiculo.modelo,
        anio: vehiculo.anio ? Number(vehiculo.anio) : undefined,
        color: vehiculo.color || undefined,
        kilometraje: vehiculo.kilometraje ? Number(vehiculo.kilometraje) : undefined,
        tipo: tipoVehiculo,
      },
      aseguradora: meta.aseguradora,
      numeroSiniestro: meta.numeroSiniestro || undefined,
      items: items.map(i => ({
        zonaId: i.zonaId,
        zonaLabel: i.zonaLabel,
        subcomponenteId: i.subcomponenteId,
        subcomponenteLabel: i.subcomponenteLabel,
        tipoIntervencion: i.tipoIntervencion,
        nivelDanio: i.nivelDanio,
        descripcion: i.descripcion || undefined,
        horasHombre: Number(i.horasHombre) || 0,
        costoManoObra: Number(i.costoManoObra) || 0,
        costoMateriales: Number(i.costoMateriales) || 0,
      })),
      tiempoEstimadoDias: meta.tiempoEstimadoDias,
      notas: meta.notas || undefined,
      validezDias: meta.validezDias,
      valorHora: Number(valorHora) || 0,
      moneda,
      tipoCambio: Number(tipoCambio) > 0 ? Number(tipoCambio) : undefined,
      fotos: fotos.map(f => ({
        blob: f.blob,
        tipo: f.tipo,
        width: f.width,
        height: f.height,
        zonaId: f.zonaId || null,
        zonaLabel: f.zonaId ? ZONE_BY_ID[f.zonaId]?.label ?? null : 'Vista general',
      })),
    });
  };

  const selectedZoneIds = [...new Set(selectedSubcomponents.map(s => s.zonaId))];
  const cuentaPorZona = (zonaId: string) => selectedSubcomponents.filter(s => s.zonaId === zonaId).length;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {/* Client + Vehicle */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4">
          <h3 className="font-semibold text-slate-800 mb-4 text-sm uppercase tracking-wider flex items-center gap-2">
            <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">1</span>
            Datos del Cliente
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="label">Nombre completo / Razón social *</label>
              <input className="input" value={cliente.nombre} onChange={e => setCliente(p => ({ ...p, nombre: e.target.value }))} placeholder="Juan García López" required />
            </div>
            <div>
              <label className="label">DNI / RUC</label>
              <input className="input" inputMode="numeric" value={cliente.dni_ruc} onChange={e => setCliente(p => ({ ...p, dni_ruc: e.target.value.replace(/[^0-9]/g, '') }))} placeholder="12345678" maxLength={11} />
            </div>
            <div>
              <label className="label">Teléfono *</label>
              <input className="input" inputMode="tel" value={cliente.telefono} onChange={e => setCliente(p => ({ ...p, telefono: e.target.value }))} placeholder="987 654 321" required />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Email</label>
              <input className="input" type="email" value={cliente.email} onChange={e => setCliente(p => ({ ...p, email: e.target.value }))} placeholder="correo@ejemplo.com" />
            </div>
          </div>
        </div>

        <div className="card p-4">
          <h3 className="font-semibold text-slate-800 mb-4 text-sm uppercase tracking-wider flex items-center gap-2">
            <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">2</span>
            Datos del Vehículo
          </h3>
          <div className="mb-3">
            <span className="label">Tipo de vehículo *</span>
            <div className="grid grid-cols-3 rounded-lg border border-surface-700 overflow-hidden">
              {TIPOS_VEHICULO.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => cambiarTipoVehiculo(t.id)}
                  className={clsx('min-h-[44px] text-xs sm:text-sm font-semibold px-2', tipoVehiculo === t.id ? 'bg-brand-500 text-white' : 'bg-white text-slate-600')}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Placa *</label>
              <input className="input font-mono uppercase" value={vehiculo.placa} onChange={e => setVehiculo(p => ({ ...p, placa: e.target.value.toUpperCase() }))} placeholder="ABC-123" required />
            </div>
            <div>
              <label className="label">Color</label>
              <input className="input" value={vehiculo.color} onChange={e => setVehiculo(p => ({ ...p, color: e.target.value }))} placeholder="Blanco Perla" />
            </div>
            <div>
              <label className="label">Marca *</label>
              <input className="input" value={vehiculo.marca} onChange={e => setVehiculo(p => ({ ...p, marca: e.target.value }))} placeholder={tipoVehiculo === 'LIVIANO' ? 'Toyota' : 'Volvo / Scania'} required />
            </div>
            <div>
              <label className="label">Modelo *</label>
              <input className="input" value={vehiculo.modelo} onChange={e => setVehiculo(p => ({ ...p, modelo: e.target.value }))} placeholder={tipoVehiculo === 'BUS' ? 'K410 / O500' : tipoVehiculo === 'TRACTO' ? 'FH 460 / Actros' : 'Corolla / Hilux'} required />
            </div>
            <div>
              <label className="label">Año</label>
              <input className="input" type="number" inputMode="numeric" value={vehiculo.anio} onChange={e => setVehiculo(p => ({ ...p, anio: e.target.value }))} placeholder="2020" min="1950" max="2030" />
            </div>
            <div>
              <label className="label">Kilometraje</label>
              <input className="input" type="number" inputMode="numeric" value={vehiculo.kilometraje} onChange={e => setVehiculo(p => ({ ...p, kilometraje: e.target.value }))} placeholder="45000" />
            </div>
            <div>
              <label className="label">Aseguradora *</label>
              <select className="select" value={meta.aseguradora} onChange={e => setMeta(p => ({ ...p, aseguradora: e.target.value }))}>
                {ASEGURADORAS.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div>
              <label className="label">N° Siniestro / Expediente</label>
              <input className="input" value={meta.numeroSiniestro} onChange={e => setMeta(p => ({ ...p, numeroSiniestro: e.target.value }))} placeholder="SIN-2025-XXXX" />
            </div>
          </div>
        </div>
      </div>

      {/* Vehicle Selector */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-4 text-sm uppercase tracking-wider flex items-center gap-2">
          <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">3</span>
          Selector de Zonas y Daños
          {selectedSubcomponents.length > 0 && (
            <span className="ml-auto badge bg-brand-500/20 text-brand-700 border border-brand-500/30">
              {selectedSubcomponents.length} pieza{selectedSubcomponents.length !== 1 ? 's' : ''} seleccionada{selectedSubcomponents.length !== 1 ? 's' : ''}
            </span>
          )}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="flex flex-col gap-4">
            {tipoVehiculo === 'LIVIANO' && (
              <VehicleDiagram
                selectedZones={selectedZoneIds}
                onZoneClick={handleZoneClick}
                activeZone={activeZone ?? undefined}
                selectedSubcomponents={selectedSubcomponents}
              />
            )}
            {tipoVehiculo !== 'LIVIANO' && (
              <HeavyVehicleDiagram
                key={tipoVehiculo}
                tipo={tipoVehiculo}
                selectedZones={selectedZoneIds}
                onZoneClick={handleZoneClick}
                activeZone={activeZone}
                selectedSubcomponents={selectedSubcomponents}
              />
            )}
            {/* Zonas de lista (sin dibujo): las "otras zonas" del liviano o todas las del pesado */}
            {gruposLista.map(grupo => (
            <div key={grupo}>
              <p className="label flex items-center gap-1.5"><Layers size={12} /> {tipoVehiculo === 'LIVIANO' ? 'Otras zonas' : grupo}</p>
              <div className="flex flex-wrap gap-2">
                {zonasLista.filter(z => ((z as any).grupo || 'Otras zonas') === grupo).map(z => {
                  const n = cuentaPorZona(z.id);
                  return (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => handleZoneClick(z.id)}
                      className={clsx(
                        'px-3 py-2 rounded-lg border text-xs font-semibold min-h-[40px] transition-colors text-left',
                        activeZone === z.id
                          ? 'bg-brand-500 border-brand-500 text-white'
                          : n > 0
                            ? 'bg-brand-50 border-brand-300 text-brand-700'
                            : 'bg-white border-surface-700 text-slate-600 hover:border-brand-300'
                      )}
                    >
                      {z.label}{n > 0 && <span className="ml-1.5 opacity-80">({n})</span>}
                    </button>
                  );
                })}
              </div>
            </div>
            ))}
          </div>
          <ZonePanel
            zoneId={activeZone}
            selectedSubcomponents={selectedSubcomponents}
            onToggleSubcomponent={handleToggleSubcomponent}
            onClose={() => setActiveZone(null)}
          />
        </div>
      </div>

      {/* Items Table */}
      {items.length > 0 && (
        <div className="card">
          <button
            type="button"
            onClick={() => setShowItemTable(p => !p)}
            className="w-full flex items-center justify-between p-4 text-left hover:bg-surface-800 rounded-xl transition-colors"
          >
            <h3 className="font-semibold text-slate-800 text-sm uppercase tracking-wider flex items-center gap-2">
              <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">4</span>
              Tabla de Ítems y Precios
              <span className="badge bg-surface-700 text-slate-600">{items.length} ítem{items.length !== 1 ? 's' : ''}</span>
            </h3>
            {showItemTable ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
          </button>

          {showItemTable && (
            <div className="px-4 pb-3 flex flex-wrap items-end gap-x-6 gap-y-3 text-xs text-slate-500">
              <div>
                <span className="label">Moneda</span>
                <div className="flex rounded-lg border border-surface-700 overflow-hidden">
                  {(['PEN', 'USD'] as Moneda[]).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => cambiarMoneda(m)}
                      className={clsx('px-4 min-h-[40px] text-xs font-bold', moneda === m ? 'bg-brand-500 text-white' : 'bg-white text-slate-600')}
                    >
                      {m === 'PEN' ? 'Soles (S/.)' : 'Dólares (US$)'}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex flex-col">
                <span className="label">Tipo de cambio (S/. por US$)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-24 min-h-[40px] text-slate-800"
                  value={tipoCambio}
                  onChange={e => setTipoCambio(e.target.value)}
                  placeholder="3.750"
                />
              </label>
              <label className="flex flex-col">
                <span className="label">Valor hora hombre ({simbolo})</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-24 min-h-[40px] text-slate-800"
                  value={valorHora}
                  onChange={e => cambiarValorHora(e.target.value)}
                />
              </label>
              <span className="max-w-sm">Las horas salen del baremo según la pieza, el trabajo y el nivel de daño; puedes corregirlas en cada fila.</span>
            </div>
          )}

          {showItemTable && (
            <div className="border-t border-surface-700 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-surface-700">
                    <th className="text-left px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Zona / Pieza</th>
                    <th className="text-left px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Daño</th>
                    <th className="text-left px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Trabajo</th>
                    <th className="text-left px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Descripción</th>
                    <th className="text-right px-3 py-3 text-xs text-slate-500 uppercase font-semibold" title="Horas hombre">HH</th>
                    <th className="text-right px-3 py-3 text-xs text-slate-500 uppercase font-semibold">M. Obra</th>
                    <th className="text-right px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Materiales</th>
                    <th className="text-right px-3 py-3 text-xs text-slate-500 uppercase font-semibold">Subtotal</th>
                    <th className="px-2 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr key={`${item.zonaId}-${item.subcomponenteId}`} className="table-row">
                      <td className="px-3 py-2 min-w-[180px]">
                        <p className="text-slate-800 text-xs font-semibold">{item.subcomponenteLabel}</p>
                        <p className="text-slate-500 text-[11px]">{item.zonaLabel}</p>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className={clsx(
                            'border rounded px-2 py-1.5 text-xs font-semibold min-h-[40px]',
                            item.nivelDanio === 'LEVE' && 'bg-green-50 border-green-300 text-green-700',
                            item.nivelDanio === 'MODERADO' && 'bg-amber-50 border-amber-300 text-amber-700',
                            item.nivelDanio === 'FUERTE' && 'bg-orange-50 border-orange-300 text-orange-700',
                            item.nivelDanio === 'PERDIDA' && 'bg-red-50 border-red-300 text-red-700',
                          )}
                          value={item.nivelDanio}
                          onChange={e => updateItem(idx, 'nivelDanio', e.target.value)}
                        >
                          {NIVELES_DANIO.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-slate-700 min-h-[40px]"
                          value={item.tipoIntervencion}
                          onChange={e => updateItem(idx, 'tipoIntervencion', e.target.value)}
                        >
                          {Object.entries(INTERVENTION_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-slate-700 w-full min-w-[120px] min-h-[40px]"
                          value={item.descripcion}
                          onChange={e => updateItem(idx, 'descripcion', e.target.value)}
                          placeholder="Detalle adicional..."
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number" min="0" step="any" inputMode="decimal"
                          className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-16 min-h-[40px]"
                          value={item.horasHombre}
                          onChange={e => updateItem(idx, 'horasHombre', e.target.value)}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number" min="0" step="any" inputMode="decimal"
                          className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-24 min-h-[40px]"
                          value={item.costoManoObra}
                          onChange={e => updateItem(idx, 'costoManoObra', e.target.value)}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number" min="0" step="any" inputMode="decimal"
                          className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-24 min-h-[40px]"
                          value={item.costoMateriales}
                          onChange={e => updateItem(idx, 'costoMateriales', e.target.value)}
                        />
                      </td>
                      <td className="px-3 py-2 text-right text-slate-800 font-mono text-xs font-semibold whitespace-nowrap">
                        {simbolo} {((Number(item.costoManoObra) || 0) + (Number(item.costoMateriales) || 0)).toFixed(2)}
                      </td>
                      <td className="px-2 py-2">
                        <button type="button" onClick={() => removeItem(idx)} className="text-red-500 hover:text-red-600 p-2" aria-label="Quitar ítem">
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals */}
              <div className="flex justify-end p-4 border-t border-surface-700">
                <div className="w-64 space-y-2">
                  <div className="flex justify-between text-sm text-slate-500">
                    <span>Horas hombre</span>
                    <span className="font-mono">{totalHoras.toFixed(1)} HH</span>
                  </div>
                  <div className="flex justify-between text-sm text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-mono">{simbolo} {subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm text-slate-500">
                    <span>IGV (18%)</span>
                    <span className="font-mono">{simbolo} {igv.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-800 font-bold text-lg border-t border-surface-700 pt-2">
                    <span>TOTAL</span>
                    <span className="font-mono text-brand-600">{simbolo} {total.toFixed(2)}</span>
                  </div>
                  {moneda === 'USD' && Number(tipoCambio) > 0 && (
                    <p className="text-[11px] text-slate-500 text-right">≈ S/. {(total * Number(tipoCambio)).toFixed(2)} (T.C. {Number(tipoCambio).toFixed(3)})</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Footer options */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-4 text-sm uppercase tracking-wider flex items-center gap-2">
          <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">5</span>
          Detalles Adicionales
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="label">Tiempo estimado (días) *</label>
            <input type="number" inputMode="numeric" className="input" min="1" value={meta.tiempoEstimadoDias}
              onChange={e => setMeta(p => ({ ...p, tiempoEstimadoDias: Number(e.target.value) }))} />
            {totalHoras > 0 && (
              <p className="text-[11px] text-slate-500 mt-1">
                {totalHoras.toFixed(1)} HH ≈ {Math.max(1, Math.ceil(totalHoras / 8))} día{Math.ceil(totalHoras / 8) > 1 ? 's' : ''} de un técnico (8 h/día)
              </p>
            )}
          </div>
          <div>
            <label className="label">Validez cotización (días)</label>
            <input type="number" inputMode="numeric" className="input" min="1" value={meta.validezDias}
              onChange={e => setMeta(p => ({ ...p, validezDias: Number(e.target.value) }))} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notas / Observaciones</label>
            <textarea className="input resize-none" rows={3} value={meta.notas}
              onChange={e => setMeta(p => ({ ...p, notas: e.target.value }))}
              placeholder="Observaciones adicionales para el cliente o el taller..." />
          </div>
        </div>
      </div>

      {/* Fotos */}
      <div className="card p-4">
        <h3 className="font-semibold text-slate-800 mb-1 text-sm uppercase tracking-wider flex items-center gap-2">
          <span className="w-6 h-6 bg-brand-500 text-white rounded-full flex items-center justify-center text-xs">6</span>
          Fotos del vehículo
          <span className="badge bg-surface-700 text-slate-600">{fotos.length}/{MAX_FOTOS}</span>
        </h3>
        <p className="text-xs text-slate-500 mb-3">
          Se reducen en la tablet antes de subir (máx. 1280 px) para ahorrar espacio.
          {fotos.length > 0 && <> Total: <b>{formatoKB(pesoFotos)}</b> (originales: {formatoKB(pesoOriginal)}).</>}
        </p>

        <div className="flex flex-wrap gap-2 mb-4">
          <button type="button" className="btn-primary gap-2" onClick={() => inputCamara.current?.click()} disabled={fotos.length >= MAX_FOTOS}>
            <Camera size={18} /> Tomar foto
          </button>
          <button type="button" className="btn-secondary gap-2" onClick={() => inputGaleria.current?.click()} disabled={fotos.length >= MAX_FOTOS}>
            <ImagePlus size={18} /> Elegir de la galería
          </button>
          <input ref={inputCamara} type="file" accept="image/*" capture="environment" className="hidden"
            onChange={e => { agregarFotos(e.target.files); e.target.value = ''; }} />
          <input ref={inputGaleria} type="file" accept="image/*" multiple className="hidden"
            onChange={e => { agregarFotos(e.target.files); e.target.value = ''; }} />
          {procesando > 0 && <span className="text-xs text-slate-500 self-center">Procesando {procesando} foto(s)…</span>}
        </div>

        {fotos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {fotos.map(f => (
              <div key={f.id} className="rounded-xl border border-surface-700 overflow-hidden bg-white">
                <div className="relative aspect-[4/3] bg-surface-800">
                  <img src={f.url} alt="" className="w-full h-full object-cover" />
                  <button type="button" onClick={() => quitarFoto(f.id)}
                    className="absolute top-1.5 right-1.5 w-9 h-9 rounded-full bg-white/90 text-red-600 flex items-center justify-center shadow"
                    aria-label="Quitar foto">
                    <X size={16} />
                  </button>
                  <span className="absolute bottom-1.5 left-1.5 text-[10px] font-mono bg-black/55 text-white px-1.5 py-0.5 rounded">
                    {formatoKB(f.blob.size)}
                  </span>
                </div>
                <select
                  className="w-full text-xs px-2 py-2 border-t border-surface-700 bg-white text-slate-700 min-h-[40px]"
                  value={f.zonaId}
                  onChange={e => setFotos(prev => prev.map(x => x.id === f.id ? { ...x, zonaId: e.target.value } : x))}
                >
                  <option value="">Vista general</option>
                  {zonasParaFotos.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Submit */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <p className="text-sm text-slate-500 text-center sm:text-left">
          {items.length === 0 ? 'Selecciona zonas y piezas para agregar ítems' : `${items.length} ítem${items.length !== 1 ? 's' : ''} · Total: ${simbolo} ${total.toFixed(2)}`}
        </p>
        <button
          type="submit"
          disabled={mutation.isPending || items.length === 0}
          className={clsx('btn-primary gap-2 px-6 w-full sm:w-auto', mutation.isPending && 'opacity-70')}
        >
          <FileText size={16} />
          {mutation.isPending ? (fotos.length ? 'Guardando y subiendo fotos...' : 'Generando proforma...') : 'Generar Proforma PDF'}
        </button>
      </div>
    </form>
  );
}

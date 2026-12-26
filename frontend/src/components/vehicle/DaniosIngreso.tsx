import React, { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { INTERVENTION_LABELS, InterventionType } from '@autobody/shared';
import VehicleDiagram from './VehicleDiagram';
import HeavyVehicleDiagram from './HeavyVehicleDiagram';
import { TipoVehiculo, ZONE_BY_ID, ZONES_BY_VIEW, zonasDeLista } from './vehicleZonesConfig';
import { Danio, TipoDanio, TIPOS_DANIO, TODO, nombreDanio, detalleDanio } from '@/lib/danios';
import { NIVELES_DANIO } from '@/lib/baremo';

const TRABAJOS = Object.entries(INTERVENTION_LABELS) as [InterventionType, string][];

/** Estado del vehículo al ingresar: cada pieza se marca como daño preexistente, daño del siniestro o sin daños. */
export default function DaniosIngreso({ tipoVehiculo, value, onChange }: { tipoVehiculo: TipoVehiculo; value: Danio[]; onChange: (d: Danio[]) => void }) {
  const [zona, setZona] = useState<string | null>(null);
  // Al cambiar el tipo de vehículo, sus zonas son otras
  useEffect(() => {
    setZona(null);
    const l = value.filter(d => d.zonaId === TODO || (ZONE_BY_ID[d.zonaId]?.vehiculo ?? 'LIVIANO') === tipoVehiculo);
    if (l.length !== value.length) onChange(l);
  }, [tipoVehiculo]); // eslint-disable-line react-hooks/exhaustive-deps
  const entero = value.some(d => d.zonaId === TODO);
  const piezas = value.filter(d => d.zonaId !== TODO);
  const de = (z: string, s: string) => piezas.find(d => d.zonaId === z && d.subcomponenteId === s);
  const colores = useMemo(() => {
    const c: Record<string, TipoDanio> = {};
    // Si una zona tiene de todo, manda lo más importante: siniestro, luego preexistente
    for (const t of ['SIN_DANIO', 'PREEXISTENTE', 'SINIESTRO'] as TipoDanio[]) piezas.filter(d => d.tipo === t).forEach(d => { c[d.zonaId] = t; });
    return c;
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const marcar = (z: string, s: string, tipo: TipoDanio) => {
    const previo = de(z, s); const resto = piezas.filter(d => d !== previo);
    if (previo?.tipo === tipo) return onChange(resto);
    onChange([...resto, { zonaId: z, subcomponenteId: s, zona: ZONE_BY_ID[z].label, pieza: ZONE_BY_ID[z].subcomponents.find(x => x.id === s)!.label, tipo,
      ...(tipo === 'SINIESTRO' ? { trabajos: [], nivel: 'MODERADO' as const } : {}) }]);
  };
  const cambiar = (d: Danio, c: Partial<Danio>) => onChange(value.map(x => x === d ? { ...x, ...c } : x));
  const tocar = (z: string) => setZona(p => p === z ? null : z);
  const seleccion = piezas.map(d => ({ zonaId: d.zonaId, subcomponenteId: d.subcomponenteId, tipoIntervencion: d.trabajos?.[0] ?? ('PLANCHADO' as InterventionType) }));
  const zonas = [...new Set(piezas.map(d => d.zonaId))];
  const lista = tipoVehiculo === 'LIVIANO' ? ZONES_BY_VIEW.extra : zonasDeLista(tipoVehiculo);
  const activa = zona ? ZONE_BY_ID[zona] : null;

  return (
    <div className="border border-surface-700 rounded-lg mt-4">
      <div className="bg-surface-800 px-3 py-2 flex flex-wrap items-center gap-2">
        <p className="text-xs font-bold uppercase flex-1">Estado del vehículo</p>
        <button type="button" aria-pressed={entero}
          onClick={() => {
            if (!entero && piezas.length && !window.confirm('Se borrarán las piezas ya marcadas. ¿El vehículo ingresa sin ningún daño?')) return;
            setZona(null); onChange(entero ? [] : [{ zonaId: TODO, subcomponenteId: TODO, zona: '', pieza: '', tipo: 'SIN_DANIO' }]);
          }}
          className={clsx('px-3 min-h-[40px] rounded border text-xs font-bold', entero ? TIPOS_DANIO[2].activo : 'bg-white border-surface-700 text-slate-600')}>
          Vehículo sin daños
        </button>
      </div>
      {entero ? <p className="p-3 text-sm text-green-700">El vehículo ingresa sin daños visibles.</p> : (
        <div className="p-3">
          <p className="text-xs text-slate-500 mb-3">Toca una zona y marca cada pieza: <b className="text-amber-700">preexistente</b> (arañones u otros daños ajenos al siniestro; no se cotizan), <b className="text-red-700">siniestro</b> (elige los trabajos: pasan solos a la proforma) o <b className="text-green-700">sin daños</b>.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-3 min-w-0">
              {tipoVehiculo === 'LIVIANO'
                ? <VehicleDiagram selectedZones={zonas} onZoneClick={tocar} activeZone={zona ?? undefined} selectedSubcomponents={seleccion} colores={colores} />
                : <HeavyVehicleDiagram key={tipoVehiculo} tipo={tipoVehiculo} selectedZones={zonas} onZoneClick={tocar} activeZone={zona} selectedSubcomponents={seleccion} colores={colores} />}
              <div className="flex flex-wrap gap-1.5">
                {lista.map(z => (
                  <button key={z.id} type="button" onClick={() => tocar(z.id)}
                    className={clsx('px-2.5 rounded-lg border text-xs font-semibold min-h-[40px]', zona === z.id ? 'bg-brand-500 border-brand-500 text-white'
                      : colores[z.id] ? TIPOS_DANIO.find(t => t.id === colores[z.id])!.activo : 'bg-white border-surface-700 text-slate-600')}>{z.label}</button>
                ))}
              </div>
            </div>
            {!activa ? <p className="text-sm text-slate-500 self-center text-center">Toca una zona del vehículo para ver sus piezas.</p> : (
              <div className="border border-surface-700 rounded-lg max-h-[560px] overflow-y-auto">
                <div className="sticky top-0 bg-white border-b border-surface-700 px-3 py-2 flex items-center z-10">
                  <p className="font-bold text-sm flex-1">{activa.label}</p>
                  <button type="button" onClick={() => setZona(null)} className="p-2 text-slate-500" aria-label="Cerrar zona"><X size={16} /></button>
                </div>
                {activa.subcomponents.map(s => {
                  const d = de(activa.id, s.id);
                  return (
                    <div key={s.id} className="px-3 py-2 border-b border-surface-750 last:border-0" role="group" aria-label={s.label}>
                      <p className="text-[13px] font-semibold text-slate-700 mb-1">{s.label}</p>
                      <div className="grid grid-cols-3 gap-1">
                        {TIPOS_DANIO.map(t => (
                          <button key={t.id} type="button" aria-pressed={d?.tipo === t.id} title={t.label} onClick={() => marcar(activa.id, s.id, t.id)}
                            className={clsx('min-h-[38px] rounded border text-[11px] font-bold px-1', d?.tipo === t.id ? t.activo : 'bg-white border-surface-700 text-slate-500')}>{t.corto}</button>
                        ))}
                      </div>
                      {d?.tipo === 'PREEXISTENTE' && (
                        <input className="input mt-1.5 text-xs" value={d.nota ?? ''} onChange={e => cambiar(d, { nota: e.target.value })} placeholder="Detalle: arañón, abolladura, pintura…" aria-label={`Detalle de ${s.label}`} />
                      )}
                      {d?.tipo === 'SINIESTRO' && (
                        <>
                          <p className="text-[10px] uppercase font-bold text-slate-500 mt-2 mb-1">Trabajos que se harán</p>
                          <div className="flex flex-wrap gap-1">
                            {TRABAJOS.map(([t, label]) => {
                              const on = d.trabajos?.includes(t);
                              return <button key={t} type="button" aria-pressed={on} onClick={() => cambiar(d, { trabajos: on ? d.trabajos!.filter(x => x !== t) : [...(d.trabajos ?? []), t] })}
                                className={clsx('px-2 min-h-[34px] rounded border text-[11px] font-semibold', on ? 'bg-brand-500 border-brand-500 text-white' : 'bg-white border-surface-700 text-slate-600')}>{label}</button>;
                            })}
                          </div>
                          <select className="select mt-1.5 text-xs" value={d.nivel ?? 'MODERADO'} onChange={e => cambiar(d, { nivel: e.target.value as Danio['nivel'] })} aria-label={`Nivel de daño de ${s.label}`}>
                            {NIVELES_DANIO.map(n => <option key={n.id} value={n.id}>Daño: {n.label}</option>)}
                          </select>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <ResumenDanios danios={piezas} onQuitar={d => onChange(value.filter(x => x !== d))} />
        </div>
      )}
    </div>
  );
}

/** Lista de lo marcado, agrupada por las tres opciones. */
export function ResumenDanios({ danios, onQuitar }: { danios: Danio[]; onQuitar?: (d: Danio) => void }) {
  if (!danios.length) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
      {TIPOS_DANIO.map(t => {
        const l = danios.filter(d => d.tipo === t.id);
        return l.length > 0 && (
          <div key={t.id} className="border border-surface-700 rounded-lg p-2">
            <p className={clsx('text-xs font-bold', t.color)}>{t.label} ({l.length})</p>
            {l.map(d => (
              <div key={`${d.zonaId}|${d.subcomponenteId}`} className="flex items-start gap-1 text-xs mt-1">
                <span className="flex-1">{nombreDanio(d)}{detalleDanio(d) ? <span className="text-slate-500"> · {detalleDanio(d)}</span>
                  : d.tipo === 'SINIESTRO' && <span className="text-red-600"> · faltan los trabajos</span>}</span>
                {onQuitar && <button type="button" className="text-slate-400 p-1 -mt-1" onClick={() => onQuitar(d)} aria-label={`Quitar ${nombreDanio(d)}`}><X size={13} /></button>}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

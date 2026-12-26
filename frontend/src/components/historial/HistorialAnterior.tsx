import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, CopyPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Modal, Badge, Empty } from '@/components/ui/kit';
import { useRed } from '@/lib/offline/red';
import { leerPaquete } from '@/lib/offline/paquete';

const f2 = (n: any) => n == null ? '' : Number(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sim = (m?: string | null) => (m === 'USD' ? 'US$' : 'S/');

/** Proformas del sistema anterior: consulta por placa, cliente o número (solo lectura).
 *  Con `onJalar`, las de mantenimiento se pueden jalar a otra placa. */
export default function HistorialAnterior({ onClose, busquedaInicial = '', onJalar }: { onClose: () => void; busquedaInicial?: string; onJalar?: (numero: string) => void }) {
  const [q, setQ] = useState(busquedaInicial);
  const [soloMant, setSoloMant] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const termino = q.trim().toUpperCase();

  const red = useRed(s => s.enLinea);
  // Sin internet solo se ven los mantenimientos recientes guardados en el equipo
  const { data: lista = [], isFetching } = useQuery({
    queryKey: ['pres-anteriores', termino, soloMant, red],
    queryFn: async () => {
      if (!red) return ((await leerPaquete())?.plantillas ?? []).filter(p => p.origen_anterior && `${p.numero} ${p.placa} ${p.vehiculo}`.toUpperCase().includes(termino))
        .map(p => ({ numero: p.numero, placa: p.placa, marca: p.vehiculo, cliente_nombre: 'Mantenimiento', moneda: p.moneda, total: Number(p.base) * 1.18 }));
      let consulta = supabase.from('presupuestos_anteriores')
        .select('numero, fecha, cliente_nombre, cliente_doc, placa, marca, modelo, pagador, situacion, moneda, total, tipo_servicio')
        .order('numero', { ascending: false }).limit(60);
      if (soloMant) consulta = consulta.ilike('tipo_servicio', '%MANTENIMIENTO%').gt('total', 0);
      if (termino) {
        const limpio = termino.replace(/[%,()]/g, ' ');
        consulta = consulta.or(`placa.ilike.%${limpio}%,cliente_nombre.ilike.%${limpio}%,cliente_doc.ilike.%${limpio}%,numero.ilike.%${limpio}%`);
      }
      return (await consulta).data ?? [];
    },
  });
  const { data: detalle } = useQuery({
    queryKey: ['pres-anterior', abierto], enabled: !!abierto,
    queryFn: async () => {
      const [{ data: cab }, { data: items }] = await Promise.all([
        supabase.from('presupuestos_anteriores').select('*').eq('numero', abierto!).single(),
        supabase.from('presupuestos_anteriores_items').select('*').eq('numero', abierto!).order('item'),
      ]);
      return { cab, items: items ?? [] };
    },
  });

  return (
    <Modal title="Proformas del sistema anterior" onClose={onClose} ancho="max-w-5xl">
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" autoFocus placeholder="Placa, cliente, RUC/DNI o número de presupuesto…" value={q} onChange={e => { setQ(e.target.value); setAbierto(null); }} />
      </div>
      {onJalar && !abierto && (
        <label className="flex items-center gap-2 text-sm text-slate-700 mb-2 min-h-[36px] cursor-pointer">
          <input type="checkbox" className="w-4 h-4" checked={soloMant} onChange={e => setSoloMant(e.target.checked)} /> Solo mantenimientos (para jalar a otra placa)
        </label>
      )}
      {abierto && detalle?.cab ? (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <button className="text-sm text-brand-700 font-semibold min-h-[36px]" onClick={() => setAbierto(null)}>← Volver a la lista</button>
            {onJalar && detalle.items.length > 0 && String(detalle.cab.tipo_servicio ?? '').toUpperCase().includes('MANTENIMIENTO') && (
              <button className="btn-primary gap-2 text-sm" onClick={() => onJalar(detalle.cab.numero)}><CopyPlus size={16} /> Jalar a otra placa</button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm mb-3">
            <p><span className="label block">Presupuesto</span><b className="font-mono">{detalle.cab.numero}</b></p>
            <p><span className="label block">Fecha</span>{detalle.cab.fecha ?? '-'}</p>
            <p><span className="label block">Placa</span><b className="font-mono">{detalle.cab.placa}</b></p>
            <p><span className="label block">Vehículo</span>{[detalle.cab.marca, detalle.cab.modelo, detalle.cab.color].filter(Boolean).join(' · ')}</p>
            <p className="col-span-2"><span className="label block">Cliente</span>{detalle.cab.cliente_nombre} {detalle.cab.cliente_doc ? `(${detalle.cab.cliente_doc})` : ''}</p>
            <p><span className="label block">Paga</span>{detalle.cab.pagador ?? '-'}</p>
            <p><span className="label block">Situación</span>{detalle.cab.situacion ?? '-'}</p>
            {detalle.cab.tipo_servicio && <p className="col-span-2"><span className="label block">Servicio</span>{detalle.cab.tipo_servicio}</p>}
            {detalle.cab.observaciones && <p className="col-span-2"><span className="label block">Observaciones</span>{detalle.cab.observaciones}</p>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b">{['Sección', 'Descripción', 'Cant.', 'Precio', 'Monto'].map(h => <th key={h} className="py-2 px-2">{h}</th>)}</tr></thead>
              <tbody>
                {detalle.items.map((i: any) => (
                  <tr key={i.id} className="border-b border-surface-800">
                    <td className="py-1.5 px-2 text-xs text-slate-500">{i.seccion}</td>
                    <td className="py-1.5 px-2">{i.descripcion}</td>
                    <td className="py-1.5 px-2 text-right">{i.cantidad != null ? Number(i.cantidad) : ''} {i.unidad ?? ''}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{f2(i.precio)}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{f2(i.monto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {Number(detalle.cab.total) > 0 && (
            <p className="text-right text-sm mt-3 font-mono">Base {sim(detalle.cab.moneda)} {f2(detalle.cab.base)} · IGV {f2(detalle.cab.igv)} · <b>Total {sim(detalle.cab.moneda)} {f2(detalle.cab.total)}</b></p>
          )}
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500 mb-2">{isFetching ? 'Buscando…' : `${lista.length}${lista.length === 60 ? '+' : ''} resultado(s)`} · {red ? 'consulta de solo lectura' : `sin internet: solo mantenimientos recientes guardados en este equipo${onJalar ? '; toca uno para jalarlo' : ''}`}</p>
          {!lista.length && !isFetching ? <Empty>Sin resultados</Empty> : (
            <div className="flex flex-col divide-y divide-surface-800 border border-surface-800 rounded-lg">
              {(lista as any[]).map(p => (
                <button key={p.numero} className="text-left px-3 py-2.5 hover:bg-surface-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" onClick={() => (red ? setAbierto(p.numero) : onJalar?.(p.numero))}>
                  <span className="font-mono font-semibold w-16">{p.numero}</span>
                  <span className="font-mono w-20">{p.placa}</span>
                  <span className="flex-1 min-w-[160px]">{p.cliente_nombre ?? p.cliente_doc}<span className="text-xs text-slate-500"> · {[p.marca, p.modelo].filter(Boolean).join(' ')}</span></span>
                  <span className="text-xs text-slate-500 w-24">{p.fecha ?? ''}</span>
                  {p.pagador && <Badge tono="azul">{p.pagador}</Badge>}
                  {Number(p.total) > 0 && <span className="font-mono text-xs w-28 text-right">{sim(p.moneda)} {f2(p.total)}</span>}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

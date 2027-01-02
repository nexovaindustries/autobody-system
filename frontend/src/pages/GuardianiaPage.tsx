import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Page, PageHeader, Modal, Tabla, Badge, Field } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

/** Días y monto al día de hoy (misma regla que liquidar_guardiania). */
const calculo = (g: any) => {
  const fin = g.fecha_retiro ? new Date(g.fecha_retiro) : new Date();
  const total = Math.max(0, Math.ceil((fin.getTime() - new Date(g.fecha_inicio).getTime()) / 86400000));
  const gracia = Math.round(g.horas_gracia / 24);
  const exceso = Math.max(0, total - gracia);
  return { total, gracia, exceso, monto: g.monto ?? exceso * Number(g.tarifa_dia) };
};

function Nueva({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [placa, setPlaca] = useState('');
  const [f, setF] = useState({ motivo: 'NO_RECOGIDO', fecha_inicio: new Date().toISOString().slice(0, 10), dias_gracia: '1', tarifa_dia: '15', moneda: 'USD' });
  const b = useBorrador('guardiania', { placa, f }, v => { setPlaca(v.placa); setF(v.f); });
  const { data: veh } = useQuery({
    queryKey: ['veh-placa', placa], enabled: placa.length >= 5,
    queryFn: async () => (await supabase.from('vehicles').select('id, placa, marca, modelo').eq('placa', placa.toUpperCase()).maybeSingle()).data,
  });
  const m = useMutation({
    mutationFn: async () => {
      if (!veh) throw new Error('No existe un vehículo con esa placa');
      const orden = (await supabase.from('orders').select('id').eq('vehiculoId', (veh as any).id).order('createdAt', { ascending: false }).limit(1).maybeSingle()).data;
      const { error } = await supabase.from('storage_charges').insert({
        vehiculo_id: (veh as any).id, orden_id: orden?.id ?? null, motivo: f.motivo, fecha_inicio: `${f.fecha_inicio}T12:00:00-05:00`,
        horas_gracia: Number(f.dias_gracia) * 24, tarifa_dia: Number(f.tarifa_dia), moneda: f.moneda,
      });
      if (error) throw error;
    },
    onSuccess: () => { b.limpiar(); toast.success('Guardianía registrada'); qc.invalidateQueries({ queryKey: ['guardiania'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Nueva guardianía" onClose={onClose}>
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Placa"><input className="input font-mono uppercase" value={placa} onChange={e => setPlaca(e.target.value.toUpperCase())} /></Field>
        <div className="text-sm self-end min-h-[44px] flex items-center">{veh ? `${(veh as any).marca} ${(veh as any).modelo}` : placa.length >= 5 ? 'No encontrado' : ''}</div>
        <Field label="Motivo"><select className="select" value={f.motivo} onChange={e => setF({ ...f, motivo: e.target.value, dias_gracia: e.target.value === 'PERDIDA_TOTAL' ? '30' : '1' })}>
          <option value="NO_RECOGIDO">No recogido (24 h tras culminar)</option><option value="PERDIDA_TOTAL">Pérdida total</option></select></Field>
        <Field label="Desde (culminación / declaración)"><input className="input" type="date" value={f.fecha_inicio} onChange={e => setF({ ...f, fecha_inicio: e.target.value })} /></Field>
        <Field label="Días de gracia"><input className="input" type="number" value={f.dias_gracia} onChange={e => setF({ ...f, dias_gracia: e.target.value })} /></Field>
        <Field label="Costo por día"><div className="flex gap-2">
          <select className="select w-24" value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="USD">US$</option><option value="PEN">S/.</option></select>
          <input className="input" type="number" step="any" value={f.tarifa_dia} onChange={e => setF({ ...f, tarifa_dia: e.target.value })} /></div></Field>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Registrar</button>
      </div>
    </Modal>
  );
}

export default function GuardianiaPage() {
  const [nuevo, setNuevo] = useState(false);
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const permitido = puede(rol, ['RECEPCIONISTA', 'VENTAS', 'CONTABILIDAD']);
  const { data: filas = [], isLoading } = useQuery({
    queryKey: ['guardiania'],
    queryFn: async () => (await supabase.from('storage_charges').select('*, vehiculo:vehicles(placa, marca, modelo, color, anio)').neq('estado', 'ANULADO').order('fecha_inicio')).data ?? [],
  });
  const liquidar = useMutation({
    mutationFn: (id: string) => rpc('liquidar_guardiania', { p_id: id }),
    onSuccess: (r: any) => { toast.success(`Liquidado: ${r.dias} días · ${dinero(r.monto, r.moneda)}`); qc.invalidateQueries({ queryKey: ['guardiania'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const deuda = (filas as any[]).filter(g => g.estado === 'ABIERTO').reduce((a, g) => a + (g.moneda === 'USD' ? calculo(g).monto : 0), 0);
  return (
    <Page>
      <PageHeader title="Guardianía y pérdida total" subtitle={`Deuda abierta en dólares: US$ ${deuda.toLocaleString('es-PE', { minimumFractionDigits: 2 })}`}>
        {permitido && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Nueva</button>}
      </PageHeader>
      <Tabla cargando={isLoading} filas={filas as any[]} clave={(g: any) => g.id} vacio="Sin vehículos en guardianía"
        columnas={[
          { titulo: 'Placa', celda: (g: any) => <span className="font-mono">{g.vehiculo?.placa}</span> },
          { titulo: 'Vehículo', celda: (g: any) => <span className="text-xs">{g.vehiculo?.marca} {g.vehiculo?.modelo}</span> },
          { titulo: 'Motivo', celda: (g: any) => g.motivo === 'PERDIDA_TOTAL' ? 'Pérdida total' : 'No recogido' },
          { titulo: 'Desde', celda: (g: any) => fecha(g.fecha_inicio) },
          { titulo: 'Días tot. / gracia / exceso', celda: (g: any) => { const c = calculo(g); return <span className="font-mono text-xs">{c.total} / {c.gracia} / <b>{c.exceso}</b></span>; } },
          { titulo: 'Costo día', celda: (g: any) => dinero(g.tarifa_dia, g.moneda) },
          { titulo: 'Total', celda: (g: any) => <span className="font-mono font-semibold">{dinero(calculo(g).monto, g.moneda)}</span>, className: 'text-right' },
          { titulo: 'Estado', celda: (g: any) => <Badge tono={g.estado === 'LIQUIDADO' ? 'verde' : 'ambar'}>{g.estado === 'LIQUIDADO' ? 'Liquidado' : 'Pendiente'}</Badge> },
          { titulo: '', celda: (g: any) => g.estado === 'ABIERTO' && permitido ? <button className="btn-secondary px-3 text-xs" onClick={() => window.confirm('¿Liquidar al día de hoy?') && liquidar.mutate(g.id)}>Liquidar</button> : null },
        ]} />
      <p className="text-xs text-slate-500 mt-3">Regla: todo servicio se cancela en caja antes de la salida del vehículo. Registra el cobro en Caja con el concepto "Guardianía".</p>
      {nuevo && <Nueva onClose={() => setNuevo(false)} />}
    </Page>
  );
}

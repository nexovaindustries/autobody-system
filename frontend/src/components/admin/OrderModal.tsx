import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Play, Check, X as XIcon } from 'lucide-react';
import { ORDER_STATUS_LABELS, OrderStatus, puede } from '@autobody/shared';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { rpc, fechaHora } from '@/lib/db';
import { Modal, Tabs, Badge } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import clsx from 'clsx';

const ESTADOS_COMERCIALES: OrderStatus[] = [
  'RECIBIDO', 'EN_EVALUACION', 'PENDIENTE_ASEGURADORA', 'APROBACION_CLIENTE', 'ESPERANDO_REPUESTOS',
  'EN_PRODUCCION', 'LISTO', 'ENTREGADO', 'PERDIDA_TOTAL', 'ANULADO',
];
export const ETAPAS: { id: string; label: string }[] = [
  { id: 'ESPERA_PROGRAMACION', label: '1 · Espera de programación' },
  { id: 'DESARMADO', label: '2 · Desarmado' },
  { id: 'PLANCHADO', label: '3 · Planchado' },
  { id: 'PINTURA', label: '4 · Pintura' },
  { id: 'PULIDO', label: '5 · Pulido' },
  { id: 'ARMADO', label: '6 · Armado' },
  { id: 'MECANICA', label: '7 · Mecánica' },
  { id: 'CONTROL_CALIDAD', label: '8 · Control de calidad' },
  { id: 'LAVADO', label: '9 · Lavado' },
  { id: 'TERCEROS', label: 'Terceros (tercerizado)' },
  { id: 'REPROCESO', label: 'Reproceso' },
  { id: 'PULIDO_2', label: 'Pulido 2' },
];
const etiquetaEtapa = (id: string) => ETAPAS.find(e => e.id === id)?.label ?? id;
const dias = (a: string | Date, b: string | Date = new Date()) => Math.max(0, Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 86400000));

function Produccion({ order }: { order: any }) {
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const puedeMover = puede(rol, ['TECNICO', 'RECEPCIONISTA', 'VENTAS']);
  const [etapa, setEtapa] = useState('ESPERA_PROGRAMACION');
  const [resp, setResp] = useState('');
  const [nota, setNota] = useState('');
  const { data: etapas = [] } = useQuery({
    queryKey: ['etapas', order.id],
    queryFn: async () => (await supabase.from('order_stages').select('*').eq('orden_id', order.id).order('created_at')).data ?? [],
  });
  const { data: tecnicos = [] } = useQuery({ queryKey: ['tecnicos-planta'], queryFn: () => rpc<any[]>('tecnicos_planta') });
  const nombre = (id?: string) => (tecnicos as any[]).find(t => t.id === id)?.nombres ?? '—';
  const mover = useMutation({
    mutationFn: (v: { etapa: string; accion: string }) => rpc('mover_etapa', { p_orden_id: order.id, p_etapa: v.etapa, p_accion: v.accion, p_responsable_id: resp || null, p_nota: nota || null }),
    onSuccess: () => { toast.success('Producción actualizada'); setNota(''); qc.invalidateQueries({ queryKey: ['etapas', order.id] }); qc.invalidateQueries({ queryKey: ['orders'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const enCurso = (etapas as any[]).find(e => e.estado === 'EN_CURSO');
  const primera = (etapas as any[]).find(e => e.inicio);
  const diasTrabajo = primera ? dias(primera.inicio) : 0;
  const retraso = order.fechaEstimadaEntrega ? dias(order.fechaEstimadaEntrega) : 0;
  const atrasado = order.fechaEstimadaEntrega && new Date(order.fechaEstimadaEntrega) < new Date() && !['LISTO', 'ENTREGADO'].includes(order.status);

  return (
    <>
      <div className="grid grid-cols-3 gap-2 mb-4 text-center">
        <div className="card p-2"><p className="text-[10px] uppercase text-slate-500">Días de trabajo</p><p className="text-xl font-bold">{diasTrabajo}</p></div>
        <div className="card p-2"><p className="text-[10px] uppercase text-slate-500">Entrega aprox.</p><p className="text-sm font-semibold">{order.fechaEstimadaEntrega ? new Date(order.fechaEstimadaEntrega).toLocaleDateString('es-PE') : '—'}</p></div>
        <div className={clsx('card p-2', atrasado && 'border-red-300 bg-red-50')}><p className="text-[10px] uppercase text-slate-500">Días de retraso</p><p className={clsx('text-xl font-bold', atrasado && 'text-red-600')}>{atrasado ? retraso : 0}</p></div>
      </div>

      <div className="flex flex-col gap-1.5 mb-4">
        {(etapas as any[]).length === 0 && <p className="text-sm text-slate-500">Aún no inicia producción.</p>}
        {(etapas as any[]).map(e => (
          <div key={e.id} className="flex items-center gap-2 text-sm border border-surface-750 rounded-lg px-3 py-2">
            <span className="flex-1 font-medium">{etiquetaEtapa(e.etapa)}</span>
            <span className="text-[11px] text-slate-500 hidden sm:block">{nombre(e.responsable_id)}</span>
            <span className="text-[11px] text-slate-500">{e.inicio ? fechaHora(e.inicio) : 'pendiente'}{e.fin ? ` → ${fechaHora(e.fin)}` : ''}</span>
            <Badge tono={e.estado === 'TERMINADA' ? 'verde' : e.estado === 'EN_CURSO' ? 'azul' : e.estado === 'RECHAZADA' ? 'rojo' : 'gris'}>{e.estado.replace('_', ' ').toLowerCase()}</Badge>
          </div>
        ))}
      </div>

      {puedeMover && !['ENTREGADO', 'ANULADO', 'PERDIDA_TOTAL'].includes(order.status) && (
        <div className="border border-surface-700 rounded-lg p-3">
          {enCurso && (
            <div className="flex flex-wrap gap-2 mb-3">
              <button className="btn-primary gap-1 text-sm" disabled={mover.isPending} onClick={() => mover.mutate({ etapa: enCurso.etapa, accion: 'TERMINAR' })}><Check size={15} /> Terminar {etiquetaEtapa(enCurso.etapa).replace(/^\d · /, '')}</button>
              {enCurso.etapa === 'CONTROL_CALIDAD' && (
                <button className="btn-secondary gap-1 text-sm text-red-600" disabled={mover.isPending || !nota} onClick={() => mover.mutate({ etapa: 'CONTROL_CALIDAD', accion: 'RECHAZAR' })}><XIcon size={15} /> Rechazar (reproceso)</button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select className="select" value={etapa} onChange={e => setEtapa(e.target.value)}>{ETAPAS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
            <select className="select" value={resp} onChange={e => setResp(e.target.value)}>
              <option value="">Responsable…</option>{(tecnicos as any[]).map(t => <option key={t.id} value={t.id}>{t.nombres} · {t.cargo.toLowerCase()}</option>)}
            </select>
            <input className="input sm:col-span-2" value={nota} onChange={e => setNota(e.target.value)} placeholder={enCurso?.etapa === 'CONTROL_CALIDAD' ? 'Observación (obligatoria para rechazar)' : 'Nota (opcional)'} />
          </div>
          <button className="btn-secondary gap-1 mt-2 w-full sm:w-auto" disabled={mover.isPending} onClick={() => mover.mutate({ etapa, accion: 'INICIAR' })}><Play size={15} /> Iniciar etapa{enCurso ? ' (cierra la actual)' : ''}</button>
        </div>
      )}
    </>
  );
}

function EstadoComercial({ order, onClose }: { order: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<OrderStatus>(order.status);
  const [mensaje, setMensaje] = useState(order.mensajeCliente ?? '');
  const m = useMutation({
    mutationFn: () => api.patch(`/orders/${order.id}/status`, { status, mensaje }),
    onSuccess: () => { toast.success('Estado actualizado'); qc.invalidateQueries({ queryKey: ['orders'] }); onClose(); },
    onError: (e: any) => toast.error(e?.response?.data?.error || e.message),
  });
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mb-4">
        {ESTADOS_COMERCIALES.map(s => (
          <button key={s} type="button" onClick={() => setStatus(s)}
            className={clsx('text-left px-3 rounded-lg text-xs border min-h-[40px]', status === s ? 'bg-brand-500/15 border-brand-500 text-brand-800 font-semibold' : 'bg-white border-surface-700 text-slate-600')}>
            {ORDER_STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      <label className="block"><span className="label">Mensaje para el cliente (portal)</span>
        <textarea className="input resize-none" rows={3} value={mensaje} onChange={e => setMensaje(e.target.value)} /></label>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Guardar estado</button>
      </div>
    </>
  );
}

export default function OrderModal({ order, onClose }: { order: any; onClose: () => void }) {
  const [tab, setTab] = useState<'produccion' | 'estado'>('produccion');
  return (
    <Modal title={`O.T. ${order.numero_ot ?? '—'} · ${order.vehiculo?.placa} · ${order.cliente?.nombre}`} onClose={onClose}>
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'produccion', label: 'Producción' }, { id: 'estado', label: 'Estado y portal' }]} />
      {tab === 'produccion' ? <Produccion order={order} /> : <EstadoComercial order={order} onClose={onClose} />}
    </Modal>
  );
}

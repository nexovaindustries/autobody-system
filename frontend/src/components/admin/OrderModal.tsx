import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Play, Check, Pencil, X as XIcon } from 'lucide-react';
import { ORDER_STATUS_LABELS, OrderStatus, puede } from '@autobody/shared';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { rpc, fechaHora } from '@/lib/db';
import { Modal, Tabs, Badge } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { enviar, useCola, Pendiente } from '@/lib/offline/cola';
import { enLinea } from '@/lib/offline/red';
import { leerPaquete } from '@/lib/offline/paquete';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { ResumenDanios } from '@/components/vehicle/DaniosIngreso';
import { TIPOS_VEHICULO } from '@/components/vehicle/vehicleZonesConfig';
import { leerDanios } from '@/lib/danios';
import { useNavigate } from 'react-router-dom';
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

const ultimaMarca = (l: any[]) => l.reduce((m, e) => [e.created_at, e.fin].reduce((x, f) => (f && Date.parse(f) > x ? Date.parse(f) : x), m), 0);
/** Etapas guardadas más lo que se movió en este equipo y aún no se envía. */
function conPendientes(etapas: any[], pendientes: Pendiente[]) {
  let l = etapas.map(e => ({ ...e }));
  for (const p of pendientes) {
    const cuando = new Date(p.creado).toISOString();
    l = l.map(e => e.estado === 'EN_CURSO' ? { ...e, estado: p.payload.accion === 'RECHAZAR' ? 'RECHAZADA' : 'TERMINADA', fin: cuando, sinEnviar: true } : e);
    if (p.payload.accion === 'INICIAR') l.push({ id: p.id, etapa: p.payload.etapa, estado: 'EN_CURSO', inicio: cuando, created_at: cuando, responsable_id: p.payload.responsable_id, nota: p.payload.nota, sinEnviar: true });
  }
  return l;
}

function Produccion({ order }: { order: any }) {
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const puedeMover = puede(rol, ['TECNICO', 'RECEPCIONISTA', 'VENTAS']);
  const [etapa, setEtapa] = useState('ESPERA_PROGRAMACION');
  const [resp, setResp] = useState('');
  const [nota, setNota] = useState('');
  useBorrador(`etapa-${order.id}`, nota, setNota);
  const { data: guardadas = [] } = useQuery({
    queryKey: ['etapas', order.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('order_stages').select('*').eq('orden_id', order.id).order('created_at');
      if (enLinea() && !error) return data ?? [];
      // Sin internet: la más reciente entre la consulta guardada y el paquete del equipo
      const g = (await leerPaquete())?.etapas[order.id] ?? [];
      return ultimaMarca(g) > ultimaMarca(data ?? []) ? g : data ?? [];
    },
  });
  const todas = useCola(s => s.pendientes);
  const pendientes = todas.filter(p => p.tipo === 'ETAPA' && p.payload.orden_id === order.id && !p.resultado);
  const etapas = conPendientes(guardadas as any[], pendientes.filter(p => p.estado === 'PENDIENTE'));
  const { data: tecnicos = [] } = useQuery({ queryKey: ['tecnicos-planta'], queryFn: () => rpc<any[]>('tecnicos_planta').catch(async e => {
    const p = await leerPaquete(); if (!p) throw e; return p.tecnicos; }) });
  const nombre = (id?: string) => (tecnicos as any[]).find(t => t.id === id)?.nombres ?? '—';
  const mover = useMutation({
    // `esperado`: la etapa que se ve en pantalla; si otra persona la cambió, no se pisa su avance
    mutationFn: (v: { etapa: string; accion: string }) => enviar('ETAPA', `${order.vehiculo?.placa ?? order.codigoSeguimiento} · ${v.accion === 'INICIAR' ? 'iniciar' : v.accion === 'TERMINAR' ? 'terminar' : 'rechazar'} ${etiquetaEtapa(v.etapa).replace(/^\d · /, '').toLowerCase()}`,
      { orden_id: order.id, etapa: v.etapa, accion: v.accion, responsable_id: resp || null, nota: nota || null, esperado: enCurso?.etapa ?? null }),
    onSuccess: r => { if (r.enviado) toast.success('Producción actualizada'); else toast.success('Guardado en este equipo. Se enviará al volver internet'); setNota(''); qc.invalidateQueries({ queryKey: ['etapas', order.id] }); qc.invalidateQueries({ queryKey: ['orders'] }); },
    onError: (e: any) => { toast.error(e.message); qc.invalidateQueries({ queryKey: ['etapas', order.id] }); },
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
        {pendientes.some(p => p.estado !== 'PENDIENTE') && <p className="text-sm text-red-700">Hay un cambio de esta orden que no se pudo enviar. Revísalo en el aviso de arriba de la pantalla.</p>}
        {(etapas as any[]).length === 0 && <p className="text-sm text-slate-500">Aún no inicia producción.</p>}
        {(etapas as any[]).map(e => (
          <div key={e.id} className="flex items-center gap-2 text-sm border border-surface-750 rounded-lg px-3 py-2">
            <span className="flex-1 font-medium">{etiquetaEtapa(e.etapa)}</span>
            <span className="text-[11px] text-slate-500 hidden sm:block">{nombre(e.responsable_id)}</span>
            <span className="text-[11px] text-slate-500">{e.inicio ? fechaHora(e.inicio) : 'pendiente'}{e.fin ? ` → ${fechaHora(e.fin)}` : ''}</span>
            {e.sinEnviar && <Badge tono="ambar">sin enviar</Badge>}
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
  const b = useBorrador(`estado-${order.id}`, mensaje, setMensaje);
  const m = useMutation({
    mutationFn: () => api.patch(`/orders/${order.id}/status`, { status, mensaje }),
    onSuccess: () => { b.limpiar(); toast.success('Estado actualizado'); qc.invalidateQueries({ queryKey: ['orders'] }); onClose(); },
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
      <div className="mt-2"><AvisoBorrador b={b} /></div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Guardar estado</button>
      </div>
    </>
  );
}

const GRUPOS_INV: Record<string, string> = { EXTERIOR: 'Exteriores', INTERIOR: 'Interior', MOTOR: 'Motor', VARIOS: 'Varios' };

/** Inventario y estado del vehículo al ingresar (AB-OP-F-01), registrado en Recepción. */
function Ingreso({ order }: { order: any }) {
  const { data, isLoading } = useQuery({
    queryKey: ['ingreso-orden', order.id],
    queryFn: async () => {
      let q = supabase.from('vehicle_checkins').select('*, items:checkin_items(grupo, item, presente, cantidad, nota)').order('fecha', { ascending: false }).limit(1);
      q = order.numero_ot ? q.or(`orden_id.eq.${order.id},numero_ot.eq.${order.numero_ot}`) : q.eq('orden_id', order.id);
      const { data: ck } = await q.maybeSingle();
      if (!ck) return null;
      const firmas = await Promise.all([ck.firma_recepcionista_path, ck.firma_cliente_path].map(async p =>
        p ? (await supabase.storage.from('firmas').createSignedUrl(p, 600)).data?.signedUrl ?? null : null));
      return { ck, firmas };
    },
  });
  if (isLoading) return <p className="text-sm text-slate-500 py-6 text-center">Cargando…</p>;
  if (!data) return <p className="text-sm text-slate-500 py-6 text-center">Esta O.T. no tiene ingreso registrado. El inventario se toma en Recepción → Nuevo ingreso (AB-OP-F-01).</p>;
  const { ck, firmas } = data;
  const items: any[] = ck.items ?? [];
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <p><span className="label block">Ingreso</span>{new Date(ck.fecha).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })}</p>
        <p><span className="label block">Kilometraje</span>{ck.kilometraje ?? '-'}</p>
        <p><span className="label block">Combustible</span>{ck.combustible ?? '-'}</p>
        <p><span className="label block">Traslado</span>{ck.autoriza_traslado ? 'Autorizado' : 'No'}</p>
        {ck.severidad && <p><span className="label block">Severidad</span>{ck.severidad}</p>}
        {ck.tipo_servicio && <p className="col-span-3"><span className="label block">Servicio</span>{ck.tipo_servicio}</p>}
      </div>
      <ResumenDanios danios={leerDanios(ck.danios)} />
      {ck.observaciones && <p><span className="label block">Observaciones</span>{ck.observaciones}</p>}
      {items.length ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.entries(GRUPOS_INV).map(([g, titulo]) => {
            const lista = items.filter(i => i.grupo === g);
            if (!lista.length) return null;
            return (
              <div key={g} className="border border-surface-700 rounded-lg">
                <p className="bg-surface-800 px-3 py-1.5 text-xs font-bold uppercase">{titulo}</p>
                {lista.map(i => (
                  <div key={i.item} className="flex items-center gap-2 px-3 py-1 border-t border-surface-750">
                    <span className="flex-1">{i.item}</span>
                    {i.cantidad != null && <span className="text-xs text-slate-500">x{i.cantidad}</span>}
                    {i.presente === true && <Badge tono="verde">Sí</Badge>}
                    {i.presente === false && <Badge tono="rojo">No</Badge>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : <p className="text-slate-500">El ingreso no tiene ítems de inventario marcados.</p>}
      {(firmas[0] || firmas[1]) && (
        <div className="grid grid-cols-2 gap-3">
          {['Recepcionista', 'Cliente'].map((t, i) => (
            <div key={t} className="border border-surface-700 rounded-lg p-2 text-center">
              {firmas[i] ? <img src={firmas[i]!} alt={`Firma ${t}`} className="h-20 mx-auto object-contain" /> : <div className="h-20" />}
              <p className="text-xs text-slate-500">Firma {t.toLowerCase()}</p>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500">Para imprimir el AB-OP-F-01, use Recepción → el ingreso → Imprimir.</p>
    </div>
  );
}

/** Corregir los datos de la orden. Trabajos y precios se corrigen en su proforma. */
function CorregirOrden({ order, onClose }: { order: any; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: siniestroActual, isError, isLoading } = useQuery({
    queryKey: ['orden-siniestro', order.id], staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('quotations').select('numeroSiniestro').eq('id', order.cotizacionId).single();
      if (error) throw error;
      return data.numeroSiniestro ?? '';
    },
  });
  const [siniestro, setSiniestro] = useState<string | null>(null);
  const [c, setC] = useState({ nombre: order.cliente?.nombre ?? '', dni_ruc: order.cliente?.dni_ruc ?? '', telefono: (order.cliente?.telefono ?? '').replace(/^-$/, ''), email: order.cliente?.email ?? '' });
  const [v, setV] = useState({ placa: order.vehiculo?.placa ?? '', tipo: order.vehiculo?.tipo ?? 'LIVIANO', marca: order.vehiculo?.marca ?? '', modelo: order.vehiculo?.modelo ?? '',
    anio: String(order.vehiculo?.anio ?? ''), color: order.vehiculo?.color ?? '', kilometraje: String(order.vehiculo?.kilometraje ?? '') });
  const [entrega, setEntrega] = useState((order.fechaEstimadaEntrega ?? '').slice(0, 10));
  const [notas, setNotas] = useState(order.notas ?? '');
  const [motivo, setMotivo] = useState('');
  const b = useBorrador(`orden-corregir-${order.id}-${order.editado_at ?? ''}`, { c, v, entrega, notas, siniestro, motivo }, x => {
    setC(x.c); setV(x.v); setEntrega(x.entrega); setNotas(x.notas); setSiniestro(x.siniestro); setMotivo(x.motivo);
  });
  const m = useMutation({
    mutationFn: async () => {
      if (!enLinea()) throw new Error('Para corregir una orden necesitas internet');
      return rpc<any>('editar_orden', { p_id: order.id, p_motivo: motivo || null,
        p: { cliente: c, vehiculo: v, fecha_entrega: entrega, notas, numeroSiniestro: siniestro ?? siniestroActual, editado_at: order.editado_at ?? null } });
    },
    onSuccess: r => {
      b.limpiar(); toast.success('Orden corregida');
      r.avisos?.forEach((a: string) => toast(a, { icon: '⚠️', duration: 9000 }));
      for (const k of ['orders', 'quotations', 'ingresos', 'ingreso-orden', 'orden-siniestro']) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e: any) => toast.error(e.message),
  });
  const campo = (label: string, valor: string, set: (t: string) => void, extra: any = {}) => (
    <label className="block"><span className="label">{label}</span><input className="input" value={valor} onChange={e => set(e.target.value)} {...extra} /></label>
  );
  const num = (t: string) => t.replace(/\D/g, '');
  return (
    <>
      <AvisoBorrador b={b} />
      <button type="button" className="btn-secondary gap-2 w-full sm:w-auto mb-4" onClick={() => { onClose(); navigate(`/app/cotizaciones?editar=${order.cotizacionId}`); }}>
        <Pencil size={15} /> Corregir trabajos y precios (proforma)</button>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="col-span-2">{campo('Cliente / propietario *', c.nombre, t => setC(p => ({ ...p, nombre: t })))}</div>
        {campo('DNI / RUC', c.dni_ruc, t => setC(p => ({ ...p, dni_ruc: num(t) })), { inputMode: 'numeric', maxLength: 11 })}
        {campo('Celular', c.telefono, t => setC(p => ({ ...p, telefono: t })), { inputMode: 'tel' })}
        <div className="col-span-2">{campo('Correo', c.email, t => setC(p => ({ ...p, email: t })), { type: 'email' })}</div>
        <div className="col-span-2">{campo('N° siniestro', siniestro ?? siniestroActual ?? '', setSiniestro, { disabled: isLoading || isError })}</div>
        {campo('Placa *', v.placa, t => setV(p => ({ ...p, placa: t.toUpperCase() })))}
        <label className="block"><span className="label">Tipo</span><select className="select" value={v.tipo} onChange={e => setV(p => ({ ...p, tipo: e.target.value }))}>{TIPOS_VEHICULO.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        {campo('Marca', v.marca, t => setV(p => ({ ...p, marca: t })))}
        {campo('Modelo', v.modelo, t => setV(p => ({ ...p, modelo: t })))}
        {campo('Año', v.anio, t => setV(p => ({ ...p, anio: num(t) })), { inputMode: 'numeric' })}
        {campo('Color', v.color, t => setV(p => ({ ...p, color: t })))}
        {campo('Kilometraje', v.kilometraje, t => setV(p => ({ ...p, kilometraje: num(t) })), { inputMode: 'numeric' })}
        {campo('Entrega aprox.', entrega, setEntrega, { type: 'date' })}
        <label className="block col-span-2 sm:col-span-4"><span className="label">Notas</span><textarea className="input resize-none" rows={2} value={notas} onChange={e => setNotas(e.target.value)} /></label>
        <div className="col-span-2 sm:col-span-4">{campo('Motivo de la corrección (opcional)', motivo, setMotivo)}</div>
      </div>
      <p className="text-xs text-slate-500 mt-2">El cliente y el vehículo se corrigen también en el ingreso y la proforma de esta orden. Queda guardado cómo estaba antes y quién lo cambió.</p>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        <button className="btn-primary" disabled={m.isPending || isLoading || isError} onClick={() => m.mutate()}>Guardar corrección</button>
      </div>
    </>
  );
}

export default function OrderModal({ order, onClose }: { order: any; onClose: () => void }) {
  const [tab, setTab] = useState<'produccion' | 'ingreso' | 'estado' | 'datos'>('produccion');
  const comercial = puede(useAuthStore(s => s.user?.role), ['RECEPCIONISTA', 'VENTAS']);
  return (
    <Modal title={`O.T. ${order.numero_ot ?? '—'} · ${order.vehiculo?.placa} · ${order.cliente?.nombre}`} onClose={onClose}>
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'produccion', label: 'Producción' }, { id: 'ingreso', label: 'Ingreso e inventario' }, { id: 'estado', label: 'Estado y portal' },
        ...(comercial ? [{ id: 'datos' as const, label: 'Corregir' }] : [])]} />
      {tab === 'produccion' && <Produccion order={order} />}
      {tab === 'ingreso' && <Ingreso order={order} />}
      {tab === 'datos' && <CorregirOrden order={order} onClose={onClose} />}
      {tab === 'estado' && <EstadoComercial order={order} onClose={onClose} />}
    </Modal>
  );
}

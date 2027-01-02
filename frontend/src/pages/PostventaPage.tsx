import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fecha } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Page, PageHeader, Modal, Tabla, Field } from '@/components/ui/kit';
import clsx from 'clsx';
import LogoImpreso, { imprimirCuandoCargue } from '@/components/ui/LogoImpreso';

// AB-PRO-F-13 · Encuesta de satisfacción al cliente
const PREGUNTAS = [
  'La atención que se recibió por parte del taller Autobody',
  'Considera que el tiempo de respuesta en la reparación fue',
  'Considera que la calidad de la reparación fue',
  'Se le informó sobre el proceso de la reparación de su unidad',
];
const ESCALA = ['Mala', 'Regular', 'Buena', 'Excelente'];

function NuevaEncuesta({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [ot, setOt] = useState('');
  const [resp, setResp] = useState<Record<number, string>>({});
  const [nota, setNota] = useState(0);
  const [comentario, setComentario] = useState('');
  const [encuestado, setEncuestado] = useState({ nombre: '', cargo: '', empresa: '' });
  const [conformidad, setConformidad] = useState(false);
  const b = useBorrador('encuesta', { ot, resp, nota, comentario, encuestado, conformidad },
    v => { setOt(v.ot); setResp(v.resp); setNota(v.nota); setComentario(v.comentario); setEncuestado(v.encuestado); setConformidad(v.conformidad); });
  const { data: orden } = useQuery({
    queryKey: ['orden-pv', ot], enabled: ot.length >= 4,
    queryFn: async () => (await supabase.from('orders').select('id, clienteId, cliente:customers(nombre), vehiculo:vehicles(placa)').eq('numero_ot', Number(ot)).maybeSingle()).data,
  });
  const m = useMutation({
    mutationFn: async () => {
      if (Object.keys(resp).length < PREGUNTAS.length || !nota) throw new Error('Responde todas las preguntas y la nota de 1 a 10');
      const pts = PREGUNTAS.map((_, i) => ESCALA.indexOf(resp[i]) + 1);
      const { error } = await supabase.from('surveys').insert({
        orden_id: (orden as any)?.id ?? null, cliente_id: (orden as any)?.clienteId ?? null, conformidad_firmada: conformidad,
        respuestas: { formato: 'AB-PRO-F-13', preguntas: PREGUNTAS.map((p, i) => ({ pregunta: p, respuesta: resp[i] })), nota_1_10: nota, encuestado },
        // promedio de la escala (1 a 4) llevado a 0–10, con un decimal
        puntaje: Math.round((pts.reduce((x, y) => x + y, 0) / pts.length / 4) * 100) / 10,
        comentario: comentario || null,
      });
      if (error) throw error;
    },
    onSuccess: () => { b.limpiar(); toast.success('Encuesta registrada'); qc.invalidateQueries({ queryKey: ['encuestas'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Encuesta de satisfacción (AB-PRO-F-13)" onClose={onClose}>
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
        <Field label="O.T."><input className="input font-mono" inputMode="numeric" value={ot} onChange={e => setOt(e.target.value.replace(/\D/g, ''))} /></Field>
        <div className="text-sm self-end min-h-[44px] flex items-center">{orden ? `${(orden as any).vehiculo?.placa} · ${(orden as any).cliente?.nombre}` : ''}</div>
      </div>
      {PREGUNTAS.map((p, i) => (
        <div key={i} className="py-2 border-b border-surface-750">
          <p className="text-sm mb-1.5">{i + 1}. {p}</p>
          <div className="grid grid-cols-4 gap-1">
            {ESCALA.map(e => <button key={e} type="button" onClick={() => setResp(r => ({ ...r, [i]: e }))}
              className={clsx('min-h-[40px] rounded border text-xs font-semibold', resp[i] === e ? 'bg-brand-500 border-brand-500 text-white' : 'bg-white border-surface-700 text-slate-600')}>{e}</button>)}
          </div>
        </div>
      ))}
      <div className="py-2"><p className="text-sm mb-1.5">5. En general, en una escala del 1 al 10, ¿cómo calificaría su reparación?</p>
        <div className="grid grid-cols-10 gap-1">{Array.from({ length: 10 }, (_, k) => k + 1).map(v => (
          <button key={v} type="button" onClick={() => setNota(v)} className={clsx('min-h-[40px] rounded border text-sm font-bold', nota === v ? 'bg-brand-500 border-brand-500 text-white' : 'bg-white border-surface-700')}>{v}</button>))}</div></div>
      <Field label="Observaciones o sugerencias"><textarea className="input resize-none" rows={2} value={comentario} onChange={e => setComentario(e.target.value)} /></Field>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
        <Field label="Encuestado"><input className="input" value={encuestado.nombre} onChange={e => setEncuestado({ ...encuestado, nombre: e.target.value })} /></Field>
        <Field label="Cargo"><input className="input" value={encuestado.cargo} onChange={e => setEncuestado({ ...encuestado, cargo: e.target.value })} /></Field>
        <Field label="Empresa"><input className="input" value={encuestado.empresa} onChange={e => setEncuestado({ ...encuestado, empresa: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2 mt-3 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={conformidad} onChange={e => setConformidad(e.target.checked)} /> El cliente firmó la carta de conformidad de reparación</label>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Guardar encuesta</button>
      </div>
    </Modal>
  );
}

function CartaConformidad({ e, onListo }: { e: any; onListo: () => void }) {
  React.useEffect(() => { imprimirCuandoCargue(onListo); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const root = document.getElementById('print-root'); if (!root) return null;
  return createPortal(
    <div className="print-only hidden print:block w-full max-w-[760px] mx-auto p-10 text-black bg-white text-[13px] leading-relaxed">
      <LogoImpreso alto={64} className="mb-1" />
      <p className="text-right">Arequipa, {new Date().toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <h2 className="text-center font-bold text-lg my-6">CARTA DE CONFORMIDAD DE REPARACIÓN</h2>
      <p>Yo, <b>{e.orden?.cliente?.nombre ?? '______________________'}</b>, declaro haber recibido a mi entera satisfacción el vehículo de placa
        <b> {e.orden?.vehiculo?.placa ?? '________'}</b> ({e.orden?.vehiculo?.marca} {e.orden?.vehiculo?.modelo}), correspondiente a la orden de trabajo
        <b> N° {e.orden?.numero_ot ?? '____'}</b>, luego de los trabajos de reparación realizados por Autobody.</p>
      <p className="mt-3">Dejo constancia de que el vehículo se entrega limpio, con sus accesorios y en las condiciones acordadas. Toda reparación cuenta con la garantía del taller bajo uso normal.</p>
      <div className="flex justify-around mt-24 text-center">
        <div><div className="w-56 border-b border-gray-600" /><p className="font-bold mt-1">Cliente</p><p className="text-xs">DNI: ______________</p></div>
        <div><div className="w-56 border-b border-gray-600" /><p className="font-bold mt-1">Autobody</p></div>
      </div>
    </div>, root);
}

export default function PostventaPage() {
  const [nuevo, setNuevo] = useState(false);
  const [carta, setCarta] = useState<any>(null);
  const { data: filas = [], isLoading } = useQuery({
    queryKey: ['encuestas'],
    queryFn: async () => (await supabase.from('surveys').select('*, orden:orders(numero_ot, cliente:customers(nombre), vehiculo:vehicles(placa, marca, modelo))').order('fecha', { ascending: false }).limit(200)).data ?? [],
  });
  const prom = (filas as any[]).length ? (filas as any[]).reduce((a, f) => a + Number(f.respuestas?.nota_1_10 || 0), 0) / (filas as any[]).length : 0;
  return (
    <Page>
      <PageHeader title="Post-venta" subtitle={`Encuestas de satisfacción · promedio ${prom.toFixed(1)} / 10`}>
        <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Nueva encuesta</button>
      </PageHeader>
      <Tabla cargando={isLoading} filas={filas as any[]} clave={(f: any) => f.id} vacio="Sin encuestas registradas"
        columnas={[
          { titulo: 'Fecha', celda: (f: any) => fecha(f.fecha) },
          { titulo: 'O.T.', celda: (f: any) => <span className="font-mono">{f.orden?.numero_ot ?? '—'}</span> },
          { titulo: 'Cliente', celda: (f: any) => <span className="text-xs">{f.orden?.cliente?.nombre ?? f.respuestas?.encuestado?.nombre ?? '—'}</span> },
          { titulo: 'Nota', celda: (f: any) => <b>{f.respuestas?.nota_1_10 ?? '—'}</b> },
          { titulo: 'Respuestas', celda: (f: any) => <span className="text-xs">{(f.respuestas?.preguntas || []).map((p: any) => p.respuesta).join(' · ')}</span> },
          { titulo: 'Conformidad', celda: (f: any) => f.conformidad_firmada ? 'Firmada' : 'Pendiente' },
          { titulo: '', celda: (f: any) => <button className="btn-ghost px-2" title="Carta de conformidad" onClick={() => setCarta(f)}><Printer size={15} /></button> },
        ]} />
      {nuevo && <NuevaEncuesta onClose={() => setNuevo(false)} />}
      {carta && <CartaConformidad e={carta} onListo={() => setCarta(null)} />}
    </Page>
  );
}

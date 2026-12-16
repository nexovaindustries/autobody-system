import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha, hoyLima } from '@/lib/db';
import { Page, PageHeader, Modal, Tabla, Badge, Field, SelectorMes } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const TIPO = { '01': 'Factura', '03': 'Boleta', '07': 'Nota de crédito' } as Record<string, string>;
const r2 = (v: number) => Math.round(v * 100) / 100;

function Emitir({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [ot, setOt] = useState('');
  const [f, setF] = useState({ tipo: '01', receptor_doc: '', receptor_nombre: '', moneda: 'PEN', tipo_cambio: '', total: '', fecha_emision: hoyLima(), referencia_id: '', motivo: '' });
  const total = Number(f.total) || 0;
  const base = r2(total / 1.18); const igv = r2(total - base);

  const { data: orden } = useQuery({
    queryKey: ['orden-cpe', ot], enabled: ot.length >= 4,
    queryFn: async () => (await supabase.from('orders').select('id, clienteId, cotizacionId, cliente:customers(nombre, dni_ruc), cotizacion:quotations(total, moneda, tipoCambio, aseguradora)').eq('numero_ot', Number(ot)).maybeSingle()).data,
  });
  const { data: emitidos = [] } = useQuery({
    queryKey: ['cpe-referencia'], enabled: f.tipo === '07',
    queryFn: async () => (await supabase.from('invoices').select('id, tipo, serie, numero, receptor_nombre, total, moneda').in('tipo', ['01', '03']).eq('estado', 'REGISTRADO').order('created_at', { ascending: false }).limit(100)).data ?? [],
  });
  const usarOrden = () => {
    const o: any = orden; if (!o) return;
    setF(p => ({ ...p, receptor_nombre: o.cliente?.nombre ?? '', receptor_doc: o.cliente?.dni_ruc ?? '', moneda: o.cotizacion?.moneda ?? 'PEN',
      tipo_cambio: o.cotizacion?.tipoCambio ? String(o.cotizacion.tipoCambio) : '', total: String(o.cotizacion?.total ?? '') }));
  };

  const m = useMutation({
    mutationFn: () => rpc('emitir_comprobante', { p: { ...f, base, igv, total, tipo_cambio: f.tipo_cambio || null, referencia_id: f.referencia_id || null,
      orden_id: (orden as any)?.id, cotizacion_id: (orden as any)?.cotizacionId, cliente_id: (orden as any)?.clienteId } }),
    onSuccess: (r: any) => { toast.success(`Emitido ${r.serie}-${r.numero}`); qc.invalidateQueries({ queryKey: ['cpe'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Modal title="Emitir comprobante" onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Tipo"><select className="select" value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}>{Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="O.T. (opcional)">
          <div className="flex gap-2"><input className="input font-mono" inputMode="numeric" value={ot} onChange={e => setOt(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className="btn-secondary px-3" disabled={!orden} onClick={usarOrden}>Usar</button></div>
        </Field>
        {f.tipo === '07' && (
          <Field label="Comprobante que modifica" className="sm:col-span-2">
            <select className="select" value={f.referencia_id} onChange={e => {
              const ref: any = emitidos.find((x: any) => x.id === e.target.value);
              setF({ ...f, referencia_id: e.target.value, receptor_nombre: ref?.receptor_nombre ?? f.receptor_nombre, moneda: ref?.moneda ?? f.moneda });
            }}>
              <option value="">Elegir…</option>
              {emitidos.map((x: any) => <option key={x.id} value={x.id}>{x.serie}-{x.numero} · {x.receptor_nombre} · {dinero(x.total, x.moneda)}</option>)}
            </select>
          </Field>
        )}
        <Field label={f.tipo === '01' ? 'RUC del cliente' : 'DNI / RUC'}><input className="input font-mono" inputMode="numeric" maxLength={11} value={f.receptor_doc} onChange={e => setF({ ...f, receptor_doc: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Razón social / nombre"><input className="input" value={f.receptor_nombre} onChange={e => setF({ ...f, receptor_nombre: e.target.value })} /></Field>
        <Field label="Moneda"><select className="select" value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        {f.moneda === 'USD' && <Field label="Tipo de cambio"><input className="input" type="number" step="any" value={f.tipo_cambio} onChange={e => setF({ ...f, tipo_cambio: e.target.value })} /></Field>}
        <Field label="Total con IGV"><input className="input text-right font-mono" type="number" step="any" value={f.total} onChange={e => setF({ ...f, total: e.target.value })} /></Field>
        <Field label="Fecha de emisión"><input className="input" type="date" value={f.fecha_emision} onChange={e => setF({ ...f, fecha_emision: e.target.value })} /></Field>
        {f.tipo === '07' && <Field label="Motivo" className="sm:col-span-2"><input className="input" value={f.motivo} onChange={e => setF({ ...f, motivo: e.target.value })} /></Field>}
      </div>
      <p className="text-sm text-slate-600 mt-3">Base {base.toFixed(2)} · IGV {igv.toFixed(2)} · Total {total.toFixed(2)}</p>
      <p className="text-xs text-slate-500 mt-1">La numeración es correlativa y segura; el envío a SUNAT queda en cola hasta configurar el certificado digital.</p>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending || !(total > 0)} onClick={() => m.mutate()}>{m.isPending ? 'Emitiendo…' : 'Emitir'}</button>
      </div>
    </Modal>
  );
}

export default function ComprobantesPage() {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [nuevo, setNuevo] = useState(false);
  const rol = useAuthStore(s => s.user?.role);
  const { data: filas = [] } = useQuery({
    queryKey: ['cpe', anio, mes],
    queryFn: async () => {
      const ini = `${anio}-${String(mes).padStart(2, '0')}-01`;
      const fin = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
      return (await supabase.from('invoices').select('*').gte('fecha_emision', ini).lt('fecha_emision', fin).order('created_at', { ascending: false })).data ?? [];
    },
  });
  return (
    <Page>
      <PageHeader title="Comprobantes electrónicos" subtitle="Facturas F001, boletas B001 y notas de crédito">
        <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />
        {puede(rol, ['CONTABILIDAD', 'VENTAS']) && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Emitir</button>}
      </PageHeader>
      <Tabla
        filas={filas as any[]} clave={(f: any) => f.id} vacio="Sin comprobantes en el mes"
        columnas={[
          { titulo: 'Comprobante', celda: (f: any) => <span className="font-mono font-semibold">{f.serie}-{String(f.numero).padStart(6, '0')}</span> },
          { titulo: 'Tipo', celda: (f: any) => TIPO[f.tipo] ?? f.tipo },
          { titulo: 'Fecha', celda: (f: any) => fecha(f.fecha_emision) },
          { titulo: 'Cliente', celda: (f: any) => <span className="text-xs">{f.receptor_nombre}<br /><span className="text-slate-500">{f.receptor_doc}</span></span> },
          { titulo: 'Total', celda: (f: any) => <span className="font-mono">{dinero(f.total, f.moneda)}</span>, className: 'text-right' },
          { titulo: 'SUNAT', celda: (f: any) => <Badge tono={f.sunat_estado === 'ACEPTADO' ? 'verde' : f.sunat_estado === 'RECHAZADO' ? 'rojo' : 'ambar'}>{f.sunat_estado}</Badge> },
          { titulo: 'Estado', celda: (f: any) => <Badge tono={f.estado === 'ANULADO' ? 'rojo' : 'gris'}>{f.estado}</Badge> },
        ]}
      />
      {nuevo && <Emitir onClose={() => setNuevo(false)} />}
    </Page>
  );
}

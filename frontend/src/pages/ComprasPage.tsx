import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha, hoyLima } from '@/lib/db';
import { Page, PageHeader, Modal, Tabla, Badge, Field, SelectorMes, Tabs } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const r2 = (v: number) => Math.round(v * 100) / 100;

function NuevaCompra({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ ruc: '', razon_social: '', doc_tipo: '01', serie: '', numero: '', fecha_emision: hoyLima(), fecha_vencimiento: '', moneda: 'PEN', tipo_cambio: '', total: '', ot: '', cuenta_gasto: '' });
  const { data: gastos = [] } = useQuery({ queryKey: ['cuentas_gasto', f.fecha_emision.slice(0, 4)], queryFn: () => rpc('cuentas_gasto', { p_anio: Number(f.fecha_emision.slice(0, 4)) }) as Promise<any[]> });
  const [items, setItems] = useState<{ part_id: string; descripcion: string; cantidad: string; costo_unitario: string }[]>([]);
  const { data: partes = [] } = useQuery({ queryKey: ['partes'], queryFn: async () => (await supabase.from('parts').select('id, codigo, descripcion').eq('activo', true).order('descripcion')).data ?? [] });
  const { data: proveedor } = useQuery({
    queryKey: ['prov', f.ruc], enabled: f.ruc.length === 11,
    queryFn: async () => (await supabase.from('suppliers').select('razon_social').eq('ruc', f.ruc).maybeSingle()).data,
  });
  const total = Number(f.total) || 0; const base = r2(total / 1.18); const igv = r2(total - base);
  const m = useMutation({
    mutationFn: async () => {
      let orden_id: string | null = null;
      if (f.ot) orden_id = (await supabase.from('orders').select('id').eq('numero_ot', Number(f.ot)).maybeSingle()).data?.id ?? null;
      return rpc('registrar_compra', { p: {
        proveedor: { ruc: f.ruc, razon_social: f.razon_social || (proveedor as any)?.razon_social },
        doc_tipo: f.doc_tipo, serie: f.serie.toUpperCase(), numero: f.numero, fecha_emision: f.fecha_emision, fecha_vencimiento: f.fecha_vencimiento || null,
        moneda: f.moneda, tipo_cambio: f.tipo_cambio || null, base, igv, total, orden_id, cuenta_gasto: f.cuenta_gasto || null,
        items: items.filter(i => i.descripcion && Number(i.cantidad) > 0).map(i => ({ ...i, part_id: i.part_id || null, orden_id })),
      } });
    },
    onSuccess: () => { toast.success('Compra registrada con su asiento'); qc.invalidateQueries({ queryKey: ['compras'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Registrar compra (factura de proveedor)" onClose={onClose} ancho="max-w-3xl">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="RUC proveedor"><input className="input font-mono" inputMode="numeric" maxLength={11} value={f.ruc} onChange={e => setF({ ...f, ruc: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Razón social" className="sm:col-span-2"><input className="input" value={f.razon_social || (proveedor as any)?.razon_social || ''} onChange={e => setF({ ...f, razon_social: e.target.value })} /></Field>
        <Field label="Tipo"><select className="select" value={f.doc_tipo} onChange={e => setF({ ...f, doc_tipo: e.target.value })}>
          <option value="01">01 Factura</option><option value="03">03 Boleta</option><option value="12">12 Ticket</option><option value="07">07 Nota de crédito</option><option value="08">08 Nota de débito</option></select></Field>
        <Field label="Serie"><input className="input font-mono uppercase" value={f.serie} onChange={e => setF({ ...f, serie: e.target.value })} placeholder="F001" /></Field>
        <Field label="Número"><input className="input font-mono" value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} /></Field>
        <Field label="Emisión"><input className="input" type="date" value={f.fecha_emision} onChange={e => setF({ ...f, fecha_emision: e.target.value })} /></Field>
        <Field label="Vencimiento"><input className="input" type="date" value={f.fecha_vencimiento} onChange={e => setF({ ...f, fecha_vencimiento: e.target.value })} /></Field>
        <Field label="O.T. (si es para un vehículo)"><input className="input font-mono" inputMode="numeric" value={f.ot} onChange={e => setF({ ...f, ot: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Moneda"><select className="select" value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        {f.moneda === 'USD' && <Field label="Tipo de cambio"><input className="input" type="number" step="any" value={f.tipo_cambio} onChange={e => setF({ ...f, tipo_cambio: e.target.value })} /></Field>}
        <Field label="Cuenta de gasto" className="sm:col-span-2"><select className="select" value={f.cuenta_gasto} onChange={e => setF({ ...f, cuenta_gasto: e.target.value })}>
          <option value="">90.5.1.023 · OPE REPUESTOS Y ACCESORIOS (por defecto)</option>
          {(gastos as any[]).map(g => <option key={g.codigo} value={g.codigo}>{g.codigo} · {g.nombre}</option>)}</select></Field>
        <Field label="Total con IGV"><input className="input text-right font-mono" type="number" step="any" value={f.total} onChange={e => setF({ ...f, total: e.target.value })} /></Field>
      </div>
      <p className="text-sm text-slate-600 mt-2">Base {base.toFixed(2)} · IGV {igv.toFixed(2)}</p>
      <div className="mt-4">
        <div className="flex justify-between items-center mb-2"><p className="label mb-0">Ítems (los que tengan repuesto suman al inventario)</p>
          <button className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]" onClick={() => setItems(p => [...p, { part_id: '', descripcion: '', cantidad: '1', costo_unitario: '' }])}><Plus size={14} /> Ítem</button></div>
        {items.map((it, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2">
            <select className="select col-span-4 text-xs" value={it.part_id} onChange={e => { const p: any = partes.find((x: any) => x.id === e.target.value); setItems(arr => arr.map((x, j) => j === i ? { ...x, part_id: e.target.value, descripcion: p?.descripcion ?? x.descripcion } : x)); }}>
              <option value="">(sin inventario)</option>{partes.map((p: any) => <option key={p.id} value={p.id}>{p.codigo ? `${p.codigo} · ` : ''}{p.descripcion}</option>)}</select>
            <input className="input col-span-4 text-xs" value={it.descripcion} placeholder="Descripción" onChange={e => setItems(arr => arr.map((x, j) => j === i ? { ...x, descripcion: e.target.value } : x))} />
            <input className="input col-span-1 text-xs text-right" type="number" step="any" value={it.cantidad} onChange={e => setItems(arr => arr.map((x, j) => j === i ? { ...x, cantidad: e.target.value } : x))} />
            <input className="input col-span-2 text-xs text-right" type="number" step="any" value={it.costo_unitario} placeholder="Costo unit." onChange={e => setItems(arr => arr.map((x, j) => j === i ? { ...x, costo_unitario: e.target.value } : x))} />
            <button className="col-span-1 text-red-500" onClick={() => setItems(arr => arr.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending || !(total > 0) || f.ruc.length !== 11 || !f.serie || !f.numero} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Registrar compra'}</button>
      </div>
    </Modal>
  );
}

function Inventario() {
  const qc = useQueryClient();
  const [nueva, setNueva] = useState({ codigo: '', descripcion: '', unidad: 'UND', marca: '' });
  const { data: inv = [] } = useQuery({ queryKey: ['inventario'], queryFn: async () => (await supabase.from('inventario').select('*').order('descripcion')).data ?? [] });
  const crear = useMutation({
    mutationFn: async () => { const { error } = await supabase.from('parts').insert({ ...nueva, codigo: nueva.codigo || null, marca: nueva.marca || null }); if (error) throw error; },
    onSuccess: () => { toast.success('Repuesto creado'); setNueva({ codigo: '', descripcion: '', unidad: 'UND', marca: '' }); qc.invalidateQueries({ queryKey: ['inventario'] }); qc.invalidateQueries({ queryKey: ['partes'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <>
      <div className="card p-4 mb-4 grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
        <Field label="Código"><input className="input" value={nueva.codigo} onChange={e => setNueva({ ...nueva, codigo: e.target.value })} /></Field>
        <Field label="Descripción" className="sm:col-span-2"><input className="input" value={nueva.descripcion} onChange={e => setNueva({ ...nueva, descripcion: e.target.value })} /></Field>
        <Field label="Unidad"><input className="input" value={nueva.unidad} onChange={e => setNueva({ ...nueva, unidad: e.target.value.toUpperCase() })} /></Field>
        <button className="btn-primary" disabled={!nueva.descripcion || crear.isPending} onClick={() => crear.mutate()}>Agregar repuesto</button>
      </div>
      <Tabla filas={inv as any[]} clave={(p: any) => p.id} vacio="Sin repuestos en el catálogo"
        columnas={[
          { titulo: 'Código', celda: (p: any) => <span className="font-mono text-xs">{p.codigo ?? '—'}</span> },
          { titulo: 'Repuesto', celda: (p: any) => p.descripcion },
          { titulo: 'Unidad', celda: (p: any) => p.unidad },
          { titulo: 'Stock', celda: (p: any) => <span className={Number(p.stock) <= Number(p.stock_minimo) ? 'text-red-600 font-bold' : 'font-semibold'}>{Number(p.stock)}</span>, className: 'text-right' },
        ]} />
    </>
  );
}

export default function ComprasPage() {
  const hoy = new Date();
  const [tab, setTab] = useState<'compras' | 'inventario'>('compras');
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [nuevo, setNuevo] = useState(false);
  const rol = useAuthStore(s => s.user?.role);
  const { data: filas = [] } = useQuery({
    queryKey: ['compras', anio, mes], enabled: tab === 'compras',
    queryFn: async () => {
      const ini = `${anio}-${String(mes).padStart(2, '0')}-01`;
      const fin = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
      return (await supabase.from('purchases').select('*, proveedor:suppliers(ruc, razon_social), orden:orders(numero_ot)').gte('fecha_emision', ini).lt('fecha_emision', fin).order('fecha_emision', { ascending: false })).data ?? [];
    },
  });
  return (
    <Page>
      <PageHeader title="Compras e inventario" subtitle="Registro de compras (SUNAT 8.1) y stock de repuestos">
        {tab === 'compras' && <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />}
        {tab === 'compras' && puede(rol, ['CONTABILIDAD']) && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Registrar compra</button>}
      </PageHeader>
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'compras', label: 'Compras' }, { id: 'inventario', label: 'Inventario' }]} />
      {tab === 'compras' ? (
        <Tabla filas={filas as any[]} clave={(c: any) => c.id} vacio="Sin compras en el mes"
          columnas={[
            { titulo: 'Fecha', celda: (c: any) => fecha(c.fecha_emision) },
            { titulo: 'Comprobante', celda: (c: any) => <span className="font-mono text-xs">{c.doc_tipo} · {c.serie}-{c.numero}</span> },
            { titulo: 'Proveedor', celda: (c: any) => <span className="text-xs">{c.proveedor?.razon_social}<br /><span className="text-slate-500">{c.proveedor?.ruc}</span></span> },
            { titulo: 'O.T.', celda: (c: any) => <span className="font-mono">{c.orden?.numero_ot ?? '—'}</span> },
            { titulo: 'Base', celda: (c: any) => <span className="font-mono text-xs">{dinero(c.base, c.moneda)}</span>, className: 'text-right' },
            { titulo: 'IGV', celda: (c: any) => <span className="font-mono text-xs">{dinero(c.igv, c.moneda)}</span>, className: 'text-right' },
            { titulo: 'Total', celda: (c: any) => <span className="font-mono font-semibold">{dinero(c.total, c.moneda)}</span>, className: 'text-right' },
            { titulo: 'Estado', celda: (c: any) => <Badge tono={c.estado === 'ANULADA' ? 'rojo' : 'verde'}>{c.estado}</Badge> },
          ]} />
      ) : <Inventario />}
      {nuevo && <NuevaCompra onClose={() => setNuevo(false)} />}
    </Page>
  );
}

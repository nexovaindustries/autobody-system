import { Cargando } from '@/components/ui/Cargando';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Ban } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima } from '@/lib/db';
import { Empty, Field, Modal, Tabla } from '@/components/ui/kit';
import { CampoTC } from '@/components/ui/TipoCambio';
import { refrescarLibros } from '@/components/contabilidad/Asientos';
import { Formulario } from '@/components/contabilidad/CajaBancos';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Lado = 'COMPRA' | 'VENTA';
const n = (v: any) => Number(v) || 0;
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

function Aplicar({ a, lado, onClose }: { a: any; lado: Lado; onClose: () => void }) {
  const qc = useQueryClient(), campo = lado === 'COMPRA' ? 'purchase_id' : 'invoice_id';
  const [f, setF] = useState({ fecha: hoyLima() < a.fecha ? a.fecha : hoyLima(), tipo_cambio: '', sel: {} as Record<string, string> });
  const { data = [], isLoading } = useQuery({ queryKey: ['pendientes', lado, a.tercero_doc], queryFn: () => rpc<any[]>('documentos_pendientes', { p_lado: lado, p_doc: a.tercero_doc }) });
  const docs = data.filter(d => !d.es_nc && n(d.saldo) > 0);
  const total = r2(docs.reduce((x, d) => x + n(f.sel[d.id]), 0)), conDolares = a.moneda === 'USD' || docs.some(d => f.sel[d.id] != null && d.moneda === 'USD'), queda = r2(n(a.saldo) - total);
  const marcar = (d: any) => setF(p => { const sel = { ...p.sel };
    if (sel[d.id] != null) delete sel[d.id]; else { const tc = n(p.tipo_cambio) || n(d.tipo_cambio) || n(a.tipo_cambio) || 1; const enMon = d.moneda === a.moneda ? n(d.saldo) : a.moneda === 'PEN' ? n(d.saldo) * tc : n(d.saldo) / tc; sel[d.id] = String(r2(Math.min(enMon, Math.max(0, queda)))); }
    return { ...p, sel }; });
  const m = useMutation({
    mutationFn: () => rpc('aplicar_anticipo', { p: { lado, anticipo_id: a.id, fecha: f.fecha, tipo_cambio: f.tipo_cambio || null, docs: docs.filter(d => n(f.sel[d.id]) > 0).map(d => ({ [campo]: d.id, monto: n(f.sel[d.id]) })) } }),
    onSuccess: () => { toast.success('Anticipo aplicado con su asiento'); refrescarLibros(qc); onClose(); }, onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title={`Aplicar anticipo de ${a.tercero_nombre}`} onClose={onClose} ancho="max-w-2xl">
      <p className="text-sm text-slate-600 mb-3">Anticipo {a.voucher} del {fecha(a.fecha)} · cuenta <span className="font-mono">{a.cuenta}</span> · por aplicar <b>{dinero(a.saldo, a.moneda)}</b></p>
      <div className="grid grid-cols-2 gap-3 mb-3"><Field label="Fecha de aplicación"><input className="input" type="date" min={a.fecha} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        {conDolares && <CampoTC fecha={f.fecha} valor={f.tipo_cambio} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />}</div>
      {isLoading ? <p className="text-sm text-slate-500">Buscando…</p> : !docs.length ? <Empty>No tiene comprobantes pendientes en este sistema</Empty> : (
        <ul className="divide-y divide-surface-750">{docs.map(d => (
          <li key={d.id} className="py-2 grid grid-cols-[24px_1fr_130px] gap-2 items-center text-sm"><input type="checkbox" className="w-5 h-5" checked={f.sel[d.id] != null} aria-label={`${d.serie}-${d.numero}`} onChange={() => marcar(d)} />
            <span><span className="font-mono text-xs font-semibold">{d.doc_tipo} {d.serie}-{d.numero}</span><span className="block text-xs text-slate-500">{fecha(d.fecha)} · saldo {dinero(d.saldo, d.moneda)}</span></span>
            {f.sel[d.id] != null && <input className="input text-right font-mono" type="number" step="0.01" aria-label="Importe aplicado" value={f.sel[d.id]} onChange={e => setF(p => ({ ...p, sel: { ...p.sel, [d.id]: e.target.value } }))} />}</li>))}</ul>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3 mt-4 border-t border-surface-700 pt-4">
        <p className="mr-auto text-sm">Se aplica <b className="font-mono">{dinero(total, a.moneda)}</b> · {queda < 0 ? <span className="text-red-600">pasa del anticipo por {dinero(-queda, a.moneda)}</span> : <>queda <b className="font-mono">{dinero(queda, a.moneda)}</b></>}</p>
        <button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={!(total > 0) || queda < 0 || !f.fecha || (conDolares && !n(f.tipo_cambio)) || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Aplicando…' : 'Aplicar'}</button>
      </div>
    </Modal>
  );
}

/** Dinero entregado o recibido por adelantado (12.2 y 42.2) que todavía no se cruza con un comprobante. */
export default function Anticipos({ anio, mes }: { anio: number; mes: number }) {
  const qc = useQueryClient(), edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [lado, setLado] = useState<Lado>('COMPRA'), [aplicar, setAplicar] = useState<any | null>(null), [asignar, setAsignar] = useState<any | null>(null);
  const { data = [], isLoading, error } = useQuery({ queryKey: ['pendientes', 'anticipos', lado, ''], queryFn: () => rpc<any[]>('anticipos_pendientes', { p_lado: lado }) });
  const tipo = lado === 'COMPRA' ? 'EGRESO' : 'INGRESO';
  const { data: hechas = [] } = useQuery({ queryKey: ['caja-bancos', 'aplicaciones', lado, anio, mes], queryFn: () => q<any[]>(supabase.from('caja_bancos').select('id, fecha, tercero_nombre, total, moneda, asiento:journal(numero), docs:caja_bancos_docs(compra:purchases(serie, numero), venta:invoices(serie, numero))')
    .eq('origen_caja', 'ANTICIPO').eq('tipo', tipo).eq('estado', 'REGISTRADO').gte('fecha', `${anio}-${String(mes).padStart(2, '0')}-01`).lt('fecha', mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`).order('fecha', { ascending: false })) });
  const abrir = async (a: any) => { try { setAsignar((await q<any[]>(supabase.from('caja_bancos').select('*, asiento:journal(numero, entrada), docs:caja_bancos_docs(*, compra:purchases(doc_tipo, serie, numero, fecha_emision, moneda, tipo_cambio), venta:invoices(tipo, serie, numero, fecha_emision, moneda, tipo_cambio))').eq('id', a.movimiento_id)))[0]); } catch (e: any) { toast.error(e.message); } };
  const anular = useMutation({ mutationFn: (v: { id: string; m: string }) => rpc('anular_caja_bancos', { p_id: v.id, p_motivo: v.m }), onSuccess: () => { toast.success('Aplicación anulada: el anticipo vuelve a quedar pendiente'); refrescarLibros(qc); }, onError: (e: any) => toast.error(e.message) });
  const suma = (mon: string) => data.filter(a => a.moneda === mon).reduce((x, a) => x + n(a.saldo), 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <select className="select w-auto" value={lado} aria-label="Anticipos de" onChange={e => setLado(e.target.value as Lado)}><option value="COMPRA">Anticipos a proveedores (42.2)</option><option value="VENTA">Anticipos de clientes (12.2)</option></select>
        <p className="text-sm text-slate-600">Por aplicar <b className="font-mono">{dinero(suma('PEN'))}</b>{suma('USD') ? <> · <b className="font-mono">{dinero(suma('USD'), 'USD')}</b></> : null}</p>
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : (
        <Tabla filas={data} clave={(a: any) => String(a.id)} vacio="No hay anticipos por aplicar"
          columnas={[{ titulo: 'Voucher', celda: (a: any) => <span className="font-mono text-xs font-semibold">{a.voucher}</span> }, { titulo: 'Fecha', celda: (a: any) => fecha(a.fecha) },
            { titulo: lado === 'COMPRA' ? 'Proveedor' : 'Cliente', celda: (a: any) => a.tercero_doc ? <span className="text-xs">{a.tercero_nombre}<span className="block text-slate-500 font-mono">{a.tercero_doc}</span></span> : <span className="text-xs text-amber-700">Falta indicar de quién es</span> },
            { titulo: 'Concepto', celda: (a: any) => <span className="text-xs">{a.glosa}{a.operacion_numero && <span className="block text-slate-500">Op. {a.operacion_numero}</span>}</span> }, { titulo: 'Cuenta', celda: (a: any) => <span className="font-mono text-xs">{a.cuenta}</span> },
            { titulo: 'Anticipo', celda: (a: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(a.monto, a.moneda)}</span>, className: 'text-right' }, { titulo: 'Por aplicar', celda: (a: any) => <span className="font-mono font-semibold whitespace-nowrap">{dinero(a.saldo, a.moneda)}</span>, className: 'text-right' },
            ...(edita ? [{ titulo: '', celda: (a: any) => a.tercero_doc ? <button className="btn-primary text-xs min-h-[34px]" onClick={() => setAplicar(a)}>Aplicar</button> : <button className="btn-secondary text-xs min-h-[34px]" onClick={() => abrir(a)}>Indicar RUC</button> }] : [])]} />
      )}
      {hechas.length > 0 && <div className="card p-4 mt-4"><p className="font-semibold text-slate-800 mb-1">Aplicados en el mes</p>
        <ul className="divide-y divide-surface-750 text-sm">{hechas.map(h => <li key={h.id} className="flex flex-wrap items-center gap-3 py-2"><span className="font-mono text-xs">DI-{String(h.asiento?.numero ?? '').padStart(4, '0')}</span><span>{fecha(h.fecha)}</span><span className="flex-1 min-w-[180px]">{h.tercero_nombre}<span className="block text-xs text-slate-500 font-mono">{h.docs.map((d: any) => { const c = d.compra ?? d.venta; return c ? `${c.serie}-${c.numero}` : ''; }).join(', ')}</span></span><b className="font-mono">{dinero(h.total, h.moneda)}</b>
          {edita && <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular la aplicación" aria-label="Anular la aplicación" onClick={() => { const m = window.prompt('Motivo para anular la aplicación'); if (m?.trim()) anular.mutate({ id: h.id, m }); }}><Ban size={15} /></button>}</li>)}</ul></div>}
      {aplicar && <Aplicar a={aplicar} lado={lado} onClose={() => setAplicar(null)} />}
      {asignar && <Formulario tipo={tipo} mov={asignar} anio={anio} mes={mes} onClose={() => setAsignar(null)} />}
    </>
  );
}

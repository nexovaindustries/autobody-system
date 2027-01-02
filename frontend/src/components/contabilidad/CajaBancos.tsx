import { Cargando } from '@/components/ui/Cargando';
import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Ban, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Modal, Tabla, Badge, Field, Empty, Tabs } from '@/components/ui/kit';
import { CampoTC } from '@/components/ui/TipoCambio';
import { BuscadorCuenta, BuscadorTercero, NombreCuenta } from '@/components/ui/Buscador';
import Anticipos from '@/components/contabilidad/Anticipos';
import ImportarBanco from '@/components/contabilidad/ImportarBanco';
import { refrescarLibros } from '@/components/contabilidad/Asientos';
import { r2, f2 } from '@/components/contabilidad/AsientoLineas';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Tipo = 'INGRESO' | 'EGRESO' | 'DETRACCION';
interface Pend { id: string; tercero_doc: string; tercero_nombre: string; doc_tipo: string; serie: string; numero: string; fecha: string; moneda: string; tipo_cambio: number | null; saldo: number; detraccion_pendiente: number; es_nc: boolean; anterior?: boolean; cuenta?: string }
type Otra = { cuenta: string; descripcion: string; monto: string; lado: 'D' | 'H' };
const n = (v: any) => Number(v) || 0;
const MEDIOS = [['TRANSFERENCIA', 'Transferencia'], ['DEPOSITO', 'Depósito'], ['EFECTIVO', 'Efectivo'], ['CHEQUE', 'Cheque'], ['TARJETA', 'Tarjeta'], ['YAPE_PLIN', 'Yape / Plin']];
const NOMBRE: Record<Tipo, string> = { INGRESO: 'ingreso', EGRESO: 'egreso', DETRACCION: 'pago de detracción' };

/** Cuentas que se usan sin factura de por medio. La última cifra cambia con la moneda en los anticipos. */
const RAPIDAS: Record<'INGRESO' | 'EGRESO', { t: string; c: (me: boolean) => string }[]> = {
  EGRESO: [{ t: 'Anticipo a proveedor', c: me => `42.2.1.00${me ? 2 : 1}` }, { t: 'Adelanto de sueldo', c: () => '14.1.2.001' }, { t: 'Entrega a rendir', c: () => '14.1.3.001' }],
  INGRESO: [{ t: 'Anticipo de cliente', c: me => `12.2.1.00${me ? 2 : 1}` }, { t: 'Otros ingresos', c: () => '75.9.9.001' }],
};
const sinCeros = (v: any) => String(v ?? '').replace(/^0+(?=\d)/, '');
const claveAnt = (d: { cuenta: string; doc_tipo?: string | null; serie?: string | null; numero?: string | null }) => `ant|${d.cuenta}|${d.doc_tipo ?? ''}|${(d.serie ?? '').toUpperCase()}|${sinCeros(d.numero)}`;

export function Formulario({ tipo, mov, tercero, anio, mes, onClose }: { tipo: Tipo; mov?: any; tercero?: { doc: string; nombre: string }; anio: number; mes: number; onClose: () => void }) {
  const qc = useQueryClient();
  const campo = tipo === 'INGRESO' ? 'invoice_id' : 'purchase_id', lado = tipo === 'INGRESO' ? 'VENTA' : 'COMPRA', normal = tipo === 'INGRESO' ? 'H' : 'D';
  const [f, setF] = useState(() => {
    const hoy = hoyLima(), enMes = hoy.startsWith(`${anio}-${String(mes).padStart(2, '0')}`);
    const docs: any[] = mov?.docs ?? [], ladoDe = (d: any) => d.lado ?? mov.asiento?.entrada?.find((l: any) => l.cuenta === d.cuenta && n(l.importe) === n(d.monto))?.lado ?? normal;
    const libres = docs.filter(d => !d[campo] && !d.doc_numero).map(d => ({ cuenta: d.cuenta, descripcion: d.descripcion ?? '', monto: String(d.monto), lado: ladoDe(d) })) as Otra[];
    const principal = libres.findIndex(o => o.lado === normal), contra = principal >= 0 ? libres.splice(principal, 1)[0] : null;
    return { fecha: mov?.fecha ?? (enMes ? hoy : new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)), cuenta: mov?.cuenta ?? '', moneda: mov?.moneda ?? 'PEN', tipo_cambio: mov?.tipo_cambio ? String(mov.tipo_cambio) : '',
      doc: mov?.tercero_doc ?? tercero?.doc ?? '', nombre: mov?.tercero_nombre ?? tercero?.nombre ?? '', glosa: mov?.glosa ?? '', medio: mov?.medio ?? 'TRANSFERENCIA', operacion_numero: mov?.operacion_numero ?? '',
      contra: contra?.cuenta ?? '', contra_monto: contra?.monto ?? '',
      sel: Object.fromEntries(docs.filter(d => d[campo] || d.doc_numero).map(d => [d[campo] ?? claveAnt({ cuenta: d.cuenta, doc_tipo: d.doc_tipo, serie: d.doc_serie, numero: d.doc_numero }), String(d.monto)])) as Record<string, string>, otras: libres };
  });
  const [filtro, setFiltro] = useState<'' | 'PEN' | 'USD'>('');
  const b = useBorrador(`cb2-${tipo}-${mov?.id ?? tercero?.doc ?? 'nuevo'}`, f, setF);
  const elegido = !!f.doc && !!f.nombre, anioF = Number(f.fecha.slice(0, 4)) || anio;
  const nuevos = useQuery({ queryKey: ['pendientes', lado, f.doc], enabled: elegido, queryFn: () => rpc<Pend[]>('documentos_pendientes', { p_lado: lado, p_doc: f.doc }) });
  const viejos = useQuery({ queryKey: ['pendientes', 'anteriores', lado, f.doc], enabled: elegido && tipo !== 'DETRACCION', queryFn: () => rpc<any[]>('pendientes_anteriores', { p_lado: lado, p_doc: f.doc }) });
  const anticipos = useQuery({ queryKey: ['pendientes', 'anticipos', lado, f.doc], enabled: elegido && tipo !== 'DETRACCION', queryFn: () => rpc<any[]>('anticipos_pendientes', { p_lado: lado, p_doc: f.doc }) });
  const buscando = nuevos.isFetching || viejos.isFetching;
  // Al corregir, los documentos que este mismo movimiento ya canceló vuelven a tener ese saldo
  const pend = useMemo(() => {
    const m = new Map<string, Pend>((nuevos.data ?? []).map(d => [d.id, { ...d }]));
    for (const d of viejos.data ?? []) {
      const id = claveAnt(d);
      m.set(id, { id, cuenta: d.cuenta, anterior: true, tercero_doc: f.doc, tercero_nombre: f.nombre, doc_tipo: d.doc_tipo ?? '', serie: d.serie, numero: d.numero, fecha: d.fecha, moneda: d.moneda, tipo_cambio: null, saldo: n(d.saldo), detraccion_pendiente: 0, es_nc: n(d.saldo) < 0 });
    }
    for (const x of mov?.docs ?? []) {
      if (x.doc_numero && !x[campo]) {
        const id = claveAnt({ cuenta: x.cuenta, doc_tipo: x.doc_tipo, serie: x.doc_serie, numero: x.doc_numero }), v = (x.lado === normal ? 1 : -1) * n(x.monto), p = m.get(id);
        if (p) { p.saldo = r2(n(p.saldo) + v); p.es_nc = n(p.saldo) < 0; }
        else m.set(id, { id, cuenta: x.cuenta, anterior: true, tercero_doc: mov.tercero_doc, tercero_nombre: mov.tercero_nombre, doc_tipo: x.doc_tipo ?? '', serie: x.doc_serie ?? '', numero: x.doc_numero, fecha: '', moneda: mov.moneda, tipo_cambio: null, saldo: v, detraccion_pendiente: 0, es_nc: v < 0 });
        continue;
      }
      if (!x[campo]) continue;
      const c = x.compra ?? x.venta, nc = (c.doc_tipo ?? c.tipo) === '07', p = m.get(x[campo]);
      const det = tipo === 'DETRACCION' ? n(x.monto) : 0;
      if (p) { p.saldo = n(p.saldo) + (nc ? -1 : 1) * n(x.monto_doc); p.detraccion_pendiente = n(p.detraccion_pendiente) + det; }
      else m.set(x[campo], { id: x[campo], tercero_doc: mov.tercero_doc, tercero_nombre: mov.tercero_nombre, doc_tipo: c.doc_tipo ?? c.tipo, serie: c.serie, numero: String(c.numero), fecha: c.fecha_emision, moneda: c.moneda,
        tipo_cambio: c.tipo_cambio, saldo: (nc ? -1 : 1) * n(x.monto_doc), detraccion_pendiente: det, es_nc: nc });
    }
    return [...m.values()].filter(d => (tipo === 'DETRACCION' ? n(d.detraccion_pendiente) > 0 && !d.es_nc : n(d.saldo) !== 0)).sort((a, z) => String(a.fecha).localeCompare(String(z.fecha)));
  }, [nuevos.data, viejos.data, mov, campo, tipo, normal, f.doc, f.nombre]);
  const detraccion = r2(pend.reduce((a, d) => a + n(d.detraccion_pendiente), 0));

  /** Importe propuesto en la moneda del pago. En un egreso o ingreso se deja aparte la detracción, que va a otra cuenta. */
  const propuesto = (d: Pend) => {
    if (tipo === 'DETRACCION') return n(d.detraccion_pendiente);
    const tcDoc = n(f.tipo_cambio) || n(d.tipo_cambio) || 1;
    const neto = Math.max(0, r2(Math.abs(n(d.saldo)) - (d.moneda === 'USD' ? n(d.detraccion_pendiente) / tcDoc : n(d.detraccion_pendiente))));
    return d.moneda === f.moneda ? neto : r2(f.moneda === 'PEN' ? neto * tcDoc : neto / tcDoc);
  };
  const marcados = pend.filter(d => n(f.sel[d.id]) > 0);
  const total = r2(marcados.reduce((a, d) => a + (d.es_nc ? -1 : 1) * n(f.sel[d.id]), 0) + (f.contra ? n(f.contra_monto) : 0) + f.otras.reduce((a, o) => a + (o.lado === normal ? 1 : -1) * n(o.monto), 0));
  const conDolares = f.moneda === 'USD' || marcados.some(d => d.moneda === 'USD');
  const m = useMutation({
    mutationFn: () => rpc('registrar_caja_bancos', { p: { id: mov?.id ?? null, tipo, fecha: f.fecha, cuenta: f.cuenta, moneda: f.moneda, tipo_cambio: f.tipo_cambio || null, tercero_doc: f.doc, tercero_nombre: f.nombre,
      glosa: f.glosa, medio: f.medio, operacion_numero: f.operacion_numero,
      docs: [...(f.contra && n(f.contra_monto) > 0 ? [{ cuenta: f.contra, monto: n(f.contra_monto), lado: normal, descripcion: f.glosa }] : []),
        ...marcados.map(d => (d.anterior ? { cuenta: d.cuenta, monto: n(f.sel[d.id]), lado: d.es_nc ? (normal === 'D' ? 'H' : 'D') : normal, descripcion: `${d.serie}-${d.numero}`, doc_tipo: d.doc_tipo, doc_serie: d.serie, doc_numero: d.numero } : { [campo]: d.id, monto: n(f.sel[d.id]) })),
        ...f.otras.filter(o => o.cuenta && n(o.monto) > 0)] } }),
    onSuccess: () => { b.limpiar(); toast.success(mov ? 'Movimiento corregido' : 'Movimiento registrado con su asiento'); refrescarLibros(qc); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const elegirTercero = (doc: string, nombre: string) => setF(p => ({ ...p, doc, nombre, sel: doc === p.doc ? p.sel : {} }));
  const setOtra = (i: number, c: Partial<Otra>) => setF(p => ({ ...p, otras: p.otras.map((o, j) => (j === i ? { ...o, ...c } : o)) }));
  const falta = !f.fecha ? 'Falta la fecha' : !/^10/.test(f.cuenta) ? 'Elija la cuenta de caja o banco' : conDolares && !n(f.tipo_cambio) ? 'Falta el tipo de cambio'
    : f.contra && !(n(f.contra_monto) > 0) ? 'Falta el importe de la cuenta contable' : !f.contra && n(f.contra_monto) > 0 ? 'Elija la cuenta contable' : total <= 0 ? 'Marque un documento o elija una cuenta contable' : '';
  const ambito = tipo === 'INGRESO' ? 'CLIENTE' : 'PROVEEDOR', sim = f.moneda === 'USD' ? 'US$' : 'S/';
  const fila = (d: Pend) => {
    const on = f.sel[d.id] != null, otraMoneda = !!d.anterior && d.moneda !== f.moneda;
    const marcar = () => setF(p => { const sel = { ...p.sel }; if (on) delete sel[d.id]; else sel[d.id] = String(propuesto(d)); return { ...p, sel }; });
    return (
      <li key={d.id} className="py-2 grid grid-cols-[24px_1fr_110px] gap-2 items-start">
        <input type="checkbox" className="w-5 h-5 mt-0.5" checked={on} disabled={otraMoneda && !on} aria-label={`${d.serie}-${d.numero}`} onChange={marcar} />
        <div className="min-w-0"><p className="font-mono text-xs font-semibold">{d.doc_tipo} {d.serie}-{d.numero}</p>
          <p className="text-[11px] text-slate-500">{fecha(d.fecha)}{n(d.detraccion_pendiente) ? ` · detracción S/ ${f2(d.detraccion_pendiente)}` : ''}{d.anterior ? ' · sistema anterior' : ''}{d.es_nc && (d.anterior ? ' · a favor' : ' · nota de crédito')}</p>
          {otraMoneda && <p className="text-[11px] text-amber-700">Se {tipo === 'INGRESO' ? 'cobra' : 'paga'} en {d.moneda === 'USD' ? 'dólares' : 'soles'}: cambie la moneda</p>}</div>
        <div className="text-right"><p className="font-mono text-xs">{dinero(tipo === 'DETRACCION' ? d.detraccion_pendiente : d.saldo, tipo === 'DETRACCION' ? 'PEN' : d.moneda)}</p>
          {on && <input className="input text-right font-mono min-h-[34px] py-1 mt-1 text-xs" type="number" step="0.01" aria-label={`Importe de ${d.serie}-${d.numero}`} value={f.sel[d.id] ?? ''} onChange={e => setF(p => ({ ...p, sel: { ...p.sel, [d.id]: e.target.value } }))} />}</div>
      </li>);
  };
  return (
    <Modal title={`${mov ? 'Corregir' : 'Registrar'} ${NOMBRE[tipo]}`} onClose={onClose} ancho="max-w-6xl">
      <AvisoBorrador b={b} />
      <div className="grid lg:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="min-w-0 flex flex-col gap-4">
          <fieldset className="rounded-lg border border-surface-700 p-3"><legend className="label px-1 mb-0">1. {tipo === 'INGRESO' ? 'Dónde entra' : 'De dónde sale'} el dinero</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
              <Field label="Cuenta de caja o banco" className="col-span-2 sm:col-span-3"><BuscadorCuenta valor={f.cuenta} anio={anioF} clase="CAJA" onTexto={v => setF({ ...f, cuenta: v })} onElegir={c => setF({ ...f, cuenta: c.codigo })} /><NombreCuenta codigo={f.cuenta} anio={anioF} /></Field>
              <Field label="Moneda"><select className="select" value={f.moneda} disabled={tipo === 'DETRACCION'} onChange={e => setF({ ...f, moneda: e.target.value, sel: {} })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
              <CampoTC fecha={f.fecha} valor={f.tipo_cambio} activo={conDolares} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />
              <Field label="Medio"><select className="select" value={f.medio} onChange={e => setF({ ...f, medio: e.target.value })}>{MEDIOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label={tipo === 'DETRACCION' ? 'N° constancia' : 'N° operación'}><input className="input" value={f.operacion_numero} onChange={e => setF({ ...f, operacion_numero: e.target.value })} /></Field>
            </div>
          </fieldset>
          <fieldset className="rounded-lg border border-surface-700 p-3"><legend className="label px-1 mb-0">2. {tipo === 'DETRACCION' ? 'A quién' : 'Concepto'}</legend>
            {tipo !== 'DETRACCION' && <>
              <div className="flex flex-wrap items-center gap-2 mb-2"><span className="text-xs text-slate-500">Sin factura:</span>
                {RAPIDAS[tipo].map(x => <button key={x.t} type="button" className="btn-secondary text-xs min-h-[34px]" onClick={() => setF({ ...f, contra: x.c(f.moneda === 'USD') })}>{x.t}</button>)}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                <Field label="Cuenta contable" className="col-span-2 sm:col-span-3"><BuscadorCuenta valor={f.contra} anio={anioF} placeholder="Todo el plan: número o nombre" onTexto={v => setF({ ...f, contra: v })} onElegir={c => setF({ ...f, contra: c.codigo })} /><NombreCuenta codigo={f.contra} anio={anioF} /></Field>
                <Field label={`Importe (${sim})`} className="col-span-2 sm:col-span-1"><input className="input text-right font-mono" type="number" step="0.01" min="0" value={f.contra_monto} onChange={e => setF({ ...f, contra_monto: e.target.value })} /></Field>
              </div></>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Field label={tipo === 'INGRESO' ? 'RUC / DNI cliente' : 'RUC / DNI proveedor'} className="col-span-2 sm:col-span-1"><BuscadorTercero ambito={ambito} valor={f.doc} placeholder="Número o nombre" onTexto={v => setF(p => ({ ...p, doc: v, nombre: '', sel: {} }))} onElegir={t => elegirTercero(t.doc, t.nombre)} /></Field>
              <Field label="Razón social" className="col-span-2 sm:col-span-3"><BuscadorTercero ambito={ambito} valor={f.nombre} onTexto={v => setF(p => ({ ...p, nombre: v }))} onElegir={t => elegirTercero(t.doc, t.nombre)} /></Field>
              <Field label="Glosa" className="col-span-2 sm:col-span-4"><input className="input" value={f.glosa} placeholder="Si queda vacía se arma sola" onChange={e => setF({ ...f, glosa: e.target.value })} /></Field>
            </div>
          </fieldset>
          {tipo !== 'DETRACCION' && <div>
            {f.otras.length > 0 && <p className="label">Otras cuentas del mismo movimiento</p>}
            {f.otras.map((o, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-start">
                <select className="select col-span-4 sm:col-span-2 text-xs" value={o.lado} aria-label="Debe o Haber" onChange={e => setOtra(i, { lado: e.target.value as 'D' | 'H' })}><option value="D">Debe</option><option value="H">Haber</option></select>
                <div className="col-span-8 sm:col-span-4"><BuscadorCuenta valor={o.cuenta} anio={anioF} onTexto={v => setOtra(i, { cuenta: v })} onElegir={c => setOtra(i, { cuenta: c.codigo })} /><NombreCuenta codigo={o.cuenta} anio={anioF} /></div>
                <input className="input col-span-6 sm:col-span-3 text-xs" placeholder="Descripción" value={o.descripcion} onChange={e => setOtra(i, { descripcion: e.target.value })} />
                <input className="input col-span-4 sm:col-span-2 text-right font-mono" type="number" step="0.01" placeholder="Importe" value={o.monto} onChange={e => setOtra(i, { monto: e.target.value })} />
                <button type="button" className="col-span-2 sm:col-span-1 min-h-[40px] text-red-500 flex items-center justify-center" aria-label="Quitar cuenta" onClick={() => setF(p => ({ ...p, otras: p.otras.filter((_, j) => j !== i) }))}><Trash2 size={15} /></button>
              </div>
            ))}
            <button type="button" className="btn-secondary text-xs gap-1" onClick={() => setF(p => ({ ...p, otras: [...p.otras, { cuenta: '', descripcion: '', monto: '', lado: normal }] }))}><Plus size={14} /> Otra cuenta (comisión, retención…)</button>
          </div>}
        </div>
        <aside className="card p-3 lg:sticky lg:top-16">
          <div className="flex items-center justify-between gap-2 mb-1"><p className="font-semibold text-slate-800 text-sm">{tipo === 'INGRESO' ? 'Pendientes del cliente' : tipo === 'EGRESO' ? 'Pendientes del proveedor' : 'Detracciones pendientes'}</p>
            {tipo !== 'DETRACCION' && <select className="select w-28 min-h-[34px] py-1 text-xs" value={filtro} aria-label="Moneda de los documentos" onChange={e => setFiltro(e.target.value as any)}><option value="">Todo</option><option value="PEN">Soles</option><option value="USD">Dólares</option></select>}</div>
          {elegido && !buscando && detraccion > 0 && <p className="rounded border border-amber-300 bg-amber-50 text-amber-800 p-2 text-xs mb-1">{tipo === 'INGRESO' ? 'Detracción que falta depositar' : 'Se le debe detracción'}: <b>{dinero(detraccion)}</b></p>}
          {elegido && !mov && (anticipos.data ?? []).map(a => <p key={a.id} className="rounded border border-violet-300 bg-violet-50 text-violet-800 p-2 text-xs mb-1">Anticipo sin aplicar del {fecha(a.fecha)}: <b>{dinero(a.saldo, a.moneda)}</b>. Se aplica en la pestaña Anticipos.</p>)}
          {!elegido ? <p className="text-sm text-slate-500 py-3">Elija {tipo === 'INGRESO' ? 'el cliente' : 'el proveedor'} para ver sus documentos.</p> : buscando && !pend.length ? <p className="text-sm text-slate-500 py-3">Buscando…</p> : !pend.length ? <p className="text-sm text-slate-500 py-3">No tiene documentos pendientes.</p> : (
            <div className="max-h-[52vh] overflow-y-auto pr-1">{(['PEN', 'USD'] as const).filter(x => tipo === 'DETRACCION' ? x === 'PEN' : !filtro || filtro === x).map(x => {
              const ds = tipo === 'DETRACCION' ? pend : pend.filter(d => d.moneda === x); if (!ds.length) return null;
              return <section key={x} className="mb-2"><p className="flex justify-between text-xs font-semibold uppercase text-slate-500 border-b border-surface-700 py-1.5"><span>{x === 'USD' ? 'Dólares' : 'Soles'} · {ds.length}</span><span className="font-mono">{dinero(ds.reduce((a, d) => a + n(tipo === 'DETRACCION' ? d.detraccion_pendiente : d.saldo), 0), x)}</span></p><ul className="divide-y divide-surface-750">{ds.map(fila)}</ul></section>;
            })}</div>
          )}
        </aside>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 mt-5 border-t border-surface-700 pt-4">
        <p className="mr-auto text-sm">Total <b className="font-mono text-lg">{dinero(total, f.moneda)}</b>{falta && <span className="text-xs text-slate-500 ml-3">{falta}</span>}</p>
        <button className="btn-secondary" onClick={onClose}>Salir</button>
        <button className="btn-primary" disabled={!!falta || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : mov ? 'Actualizar' : 'Grabar'}</button>
      </div>
    </Modal>
  );
}

type Pestania = Tipo | 'ANTICIPOS';
export default function LibroCajaBancos({ anio, mes }: { anio: number; mes: number }) {
  const [tab, setTab] = useState<Pestania>('INGRESO');
  return (
    <>
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'INGRESO', label: 'Ingresos' }, { id: 'EGRESO', label: 'Egresos' }, { id: 'DETRACCION', label: 'Detracción' }, { id: 'ANTICIPOS', label: 'Anticipos por aplicar' }]} />
      {tab === 'ANTICIPOS' ? <Anticipos anio={anio} mes={mes} /> : <Movimientos key={tab} tipo={tab} anio={anio} mes={mes} />}
    </>
  );
}

function Movimientos({ tipo, anio, mes }: { tipo: Tipo; anio: number; mes: number }) {
  const qc = useQueryClient();
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [importar, setImportar] = useState(false);
  const [form, setForm] = useState<{ mov?: any; tercero?: { doc: string; nombre: string } } | null>(null);
  const [anulados, setAnulados] = useState(false);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['caja-bancos', anio, mes, tipo],
    queryFn: () => q<any[]>(supabase.from('caja_bancos')
      .select('*, asiento:journal(numero, entrada), docs:caja_bancos_docs(*, compra:purchases(doc_tipo, serie, numero, fecha_emision, moneda, tipo_cambio), venta:invoices(tipo, serie, numero, fecha_emision, moneda, tipo_cambio))')
      .eq('tipo', tipo).or('origen_caja.is.null,origen_caja.eq.CHICA').gte('fecha', `${anio}-${String(mes).padStart(2, '0')}-01`).lt('fecha', mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`).order('fecha', { ascending: false }).order('created_at', { ascending: false })),
  });
  const { data: pend = [] } = useQuery({ queryKey: ['pendientes', 'COMPRA', ''], enabled: tipo === 'DETRACCION', queryFn: () => rpc<Pend[]>('documentos_pendientes', { p_lado: 'COMPRA', p_doc: null }) });
  const porProveedor = useMemo(() => {
    const m = new Map<string, { doc: string; nombre: string; monto: number; docs: string[] }>();
    for (const d of pend) { if (!n(d.detraccion_pendiente)) continue;
      const x = m.get(d.tercero_doc) ?? { doc: d.tercero_doc, nombre: d.tercero_nombre, monto: 0, docs: [] }; x.monto = r2(x.monto + n(d.detraccion_pendiente)); x.docs.push(`${d.serie}-${d.numero}`); m.set(d.tercero_doc, x); }
    return [...m.values()].sort((a, z) => z.monto - a.monto);
  }, [pend]);
  const anular = useMutation({
    mutationFn: (v: { id: string; m: string }) => rpc('anular_caja_bancos', { p_id: v.id, p_motivo: v.m }),
    onSuccess: () => { toast.success('Movimiento anulado con su reversión'); refrescarLibros(qc); }, onError: (e: any) => toast.error(e.message),
  });
  const filas = data.filter(x => anulados || x.estado === 'REGISTRADO');
  const total = (mon: string) => data.filter(x => x.estado === 'REGISTRADO' && x.moneda === mon).reduce((a, x) => a + n(x.total), 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <p className="text-sm text-slate-600">Total del mes <b className="font-mono">{dinero(total('PEN'))}</b>{total('USD') ? <> · <b className="font-mono">{dinero(total('USD'), 'USD')}</b></> : null}</p>
        <label className="flex items-center gap-2 text-sm min-h-[32px]"><input type="checkbox" className="w-4 h-4" checked={anulados} onChange={e => setAnulados(e.target.checked)} /> Ver anulados</label>
        <div className="flex flex-wrap gap-2 ml-auto">
          {edita && tipo !== 'DETRACCION' && <button className="btn-secondary gap-2" onClick={() => setImportar(true)}><FileUp size={16} /> Importar del banco</button>}
          {edita && <button className="btn-primary gap-2" onClick={() => setForm({})}><Plus size={16} /> Registrar {NOMBRE[tipo]}</button>}</div>
      </div>
      {tipo === 'DETRACCION' && porProveedor.length > 0 && (
        <div className="card p-4 mb-4"><p className="font-semibold text-slate-800 mb-1">Detracciones por pagar · {dinero(porProveedor.reduce((a, x) => a + x.monto, 0))}</p>
          <ul className="divide-y divide-surface-750">{porProveedor.map(x => (
            <li key={x.doc} className="flex flex-wrap items-center gap-3 py-2 text-sm"><span className="flex-1 min-w-[200px]">{x.nombre}<span className="block text-xs text-slate-500 font-mono">{x.docs.join(', ')}</span></span><b className="font-mono">{dinero(x.monto)}</b>
              {edita && <button className="btn-secondary text-xs min-h-[34px]" onClick={() => setForm({ tercero: { doc: x.doc, nombre: x.nombre } })}>Pagar</button>}</li>))}</ul></div>
      )}
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : (
        <Tabla filas={filas} clave={(x: any) => x.id} vacio="Sin movimientos en el período"
          columnas={[
            { titulo: 'Voucher', celda: (x: any) => <span className="font-mono text-xs font-semibold">CB-{String(x.asiento?.numero ?? '').padStart(4, '0')}</span> },
            { titulo: 'Fecha', celda: (x: any) => fecha(x.fecha) },
            { titulo: tipo === 'INGRESO' ? 'Cliente' : 'Proveedor', celda: (x: any) => <span className="text-xs">{x.tercero_nombre ?? '—'}<span className="block text-slate-500">{x.tercero_doc}</span></span> },
            { titulo: 'Documentos', celda: (x: any) => <span className="font-mono text-xs">{x.docs.map((d: any) => { const c = d.compra ?? d.venta; return c ? `${c.serie}-${c.numero}` : d.doc_numero ? `${d.doc_serie ?? ''}-${d.doc_numero}` : d.cuenta; }).join(', ')}</span> },
            { titulo: 'Glosa', celda: (x: any) => <span className="text-xs">{x.glosa}{x.origen_compra && <> <Badge>Desde compra</Badge></>}{x.origen_caja && <> <Badge>Caja chica</Badge></>}{x.lote && <> <Badge tono="azul">Del banco</Badge></>}{x.estado === 'ANULADO' && <> <Badge tono="rojo">Anulado</Badge></>}</span> },
            { titulo: 'Cuenta', celda: (x: any) => <span className="font-mono text-xs">{x.cuenta}{x.operacion_numero && <span className="block text-slate-500">Op. {x.operacion_numero}</span>}</span> },
            { titulo: 'Total', celda: (x: any) => <span className="font-mono font-semibold whitespace-nowrap">{dinero(x.total, x.moneda)}</span>, className: 'text-right' },
            ...(edita ? [{ titulo: '', celda: (x: any) => x.estado !== 'REGISTRADO' || x.origen_caja ? null : <div className="flex gap-1 justify-end">
              {!x.origen_compra && <button className="btn-secondary px-2 min-h-[34px]" title="Editar" aria-label="Editar" onClick={() => setForm({ mov: x })}><Pencil size={15} /></button>}
              <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular" aria-label="Anular" onClick={() => { const m = window.prompt('Motivo de la anulación'); if (m?.trim()) anular.mutate({ id: x.id, m }); }}><Ban size={15} /></button></div> }] : []),
          ]} />
      )}
      {importar && <ImportarBanco anio={anio} onClose={() => setImportar(false)} />}
      {form && <Formulario tipo={tipo} mov={form.mov} tercero={form.tercero} anio={anio} mes={mes} onClose={() => setForm(null)} />}
    </>
  );
}

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Ban, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Modal, Tabla, Badge, Field, Empty, Tabs } from '@/components/ui/kit';
import { BuscadorCuenta, BuscadorTercero, NombreCuenta } from '@/components/ui/Buscador';
import { refrescarLibros } from '@/components/contabilidad/Asientos';
import { r2, f2 } from '@/components/contabilidad/AsientoLineas';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Tipo = 'INGRESO' | 'EGRESO' | 'DETRACCION';
interface Pend { id: string; tercero_doc: string; tercero_nombre: string; doc_tipo: string; serie: string; numero: string; fecha: string; moneda: string; tipo_cambio: number | null; saldo: number; detraccion_pendiente: number; es_nc: boolean }
type Otra = { cuenta: string; descripcion: string; monto: string; lado: 'D' | 'H' };
const n = (v: any) => Number(v) || 0;
const MEDIOS = [['TRANSFERENCIA', 'Transferencia'], ['DEPOSITO', 'Depósito'], ['EFECTIVO', 'Efectivo'], ['CHEQUE', 'Cheque'], ['TARJETA', 'Tarjeta'], ['YAPE_PLIN', 'Yape / Plin']];
const NOMBRE: Record<Tipo, string> = { INGRESO: 'ingreso', EGRESO: 'egreso', DETRACCION: 'pago de detracción' };

function Formulario({ tipo, mov, tercero, anio, mes, onClose }: { tipo: Tipo; mov?: any; tercero?: { doc: string; nombre: string }; anio: number; mes: number; onClose: () => void }) {
  const qc = useQueryClient();
  const campo = tipo === 'INGRESO' ? 'invoice_id' : 'purchase_id';
  const [f, setF] = useState(() => {
    const hoy = hoyLima(), enMes = hoy.startsWith(`${anio}-${String(mes).padStart(2, '0')}`);
    const docs: any[] = mov?.docs ?? [];
    return { fecha: mov?.fecha ?? (enMes ? hoy : new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)), voucher: '', cuenta: mov?.cuenta ?? '', moneda: mov?.moneda ?? 'PEN', tipo_cambio: mov?.tipo_cambio ? String(mov.tipo_cambio) : '',
      doc: mov?.tercero_doc ?? tercero?.doc ?? '', nombre: mov?.tercero_nombre ?? tercero?.nombre ?? '', glosa: mov?.glosa ?? '', medio: mov?.medio ?? 'TRANSFERENCIA', operacion_numero: mov?.operacion_numero ?? '',
      sel: Object.fromEntries(docs.filter(d => d[campo]).map(d => [d[campo], String(d.monto)])) as Record<string, string>,
      otras: docs.filter(d => !d[campo]).map(d => ({ cuenta: d.cuenta, descripcion: d.descripcion ?? '', monto: String(d.monto),
        lado: mov.asiento?.entrada?.find((l: any) => l.cuenta === d.cuenta && n(l.importe) === n(d.monto))?.lado ?? (tipo === 'INGRESO' ? 'H' : 'D') })) as Otra[] };
  });
  const b = useBorrador(`cb-${tipo}-${mov?.id ?? tercero?.doc ?? 'nuevo'}`, f, setF);
  const elegido = !!f.doc && !!f.nombre;
  const { data = [], isFetching } = useQuery({ queryKey: ['pendientes', tipo === 'INGRESO' ? 'VENTA' : 'COMPRA', f.doc], enabled: elegido,
    queryFn: () => rpc<Pend[]>('documentos_pendientes', { p_lado: tipo === 'INGRESO' ? 'VENTA' : 'COMPRA', p_doc: f.doc }) });
  // Al corregir, los documentos que este mismo movimiento ya canceló vuelven a tener ese saldo
  const pend = useMemo(() => {
    const m = new Map(data.map(d => [d.id, { ...d }]));
    for (const x of mov?.docs ?? []) {
      if (!x[campo]) continue;
      const c = x.compra ?? x.venta, nc = (c.doc_tipo ?? c.tipo) === '07', p = m.get(x[campo]);
      const det = tipo === 'DETRACCION' ? n(x.monto) : 0;
      if (p) { p.saldo = n(p.saldo) + (nc ? -1 : 1) * n(x.monto_doc); p.detraccion_pendiente = n(p.detraccion_pendiente) + det; }
      else m.set(x[campo], { id: x[campo], tercero_doc: mov.tercero_doc, tercero_nombre: mov.tercero_nombre, doc_tipo: c.doc_tipo ?? c.tipo, serie: c.serie, numero: String(c.numero), fecha: c.fecha_emision, moneda: c.moneda,
        tipo_cambio: c.tipo_cambio, saldo: (nc ? -1 : 1) * n(x.monto_doc), detraccion_pendiente: det, es_nc: nc });
    }
    return [...m.values()].filter(d => (tipo === 'DETRACCION' ? n(d.detraccion_pendiente) > 0 && !d.es_nc : n(d.saldo) !== 0)).sort((a, z) => String(a.fecha).localeCompare(String(z.fecha)));
  }, [data, mov, campo, tipo]);
  const detraccion = r2(pend.reduce((a, d) => a + n(d.detraccion_pendiente), 0));

  /** Importe propuesto en la moneda del pago. En un egreso o ingreso se deja aparte la detracción, que va a otra cuenta. */
  const propuesto = (d: Pend) => {
    if (tipo === 'DETRACCION') return n(d.detraccion_pendiente);
    const tcDoc = n(f.tipo_cambio) || n(d.tipo_cambio) || 1;
    const neto = Math.max(0, r2(Math.abs(n(d.saldo)) - (d.moneda === 'USD' ? n(d.detraccion_pendiente) / tcDoc : n(d.detraccion_pendiente))));
    return d.moneda === f.moneda ? neto : r2(f.moneda === 'PEN' ? neto * tcDoc : neto / tcDoc);
  };
  const normal = tipo === 'INGRESO' ? 'H' : 'D';
  const total = r2(pend.reduce((a, d) => a + (d.es_nc ? -1 : 1) * n(f.sel[d.id]), 0) + f.otras.reduce((a, o) => a + (o.lado === normal ? 1 : -1) * n(o.monto), 0));
  const m = useMutation({
    mutationFn: () => rpc('registrar_caja_bancos', { p: { id: mov?.id ?? null, tipo, fecha: f.fecha, voucher: f.voucher || null, cuenta: f.cuenta, moneda: f.moneda, tipo_cambio: f.tipo_cambio || null, tercero_doc: f.doc, tercero_nombre: f.nombre,
      glosa: f.glosa, medio: f.medio, operacion_numero: f.operacion_numero,
      docs: [...pend.filter(d => n(f.sel[d.id]) > 0).map(d => ({ [campo]: d.id, monto: n(f.sel[d.id]) })), ...f.otras.filter(o => o.cuenta && n(o.monto) > 0)] } }),
    onSuccess: () => { b.limpiar(); toast.success(mov ? 'Movimiento corregido' : 'Movimiento registrado con su asiento'); refrescarLibros(qc); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const elegirTercero = (doc: string, nombre: string) => setF(p => ({ ...p, doc, nombre, sel: doc === p.doc ? p.sel : {} }));
  const setOtra = (i: number, c: Partial<Otra>) => setF(p => ({ ...p, otras: p.otras.map((o, j) => (j === i ? { ...o, ...c } : o)) }));
  const falta = !f.fecha ? 'Falta la fecha' : !/^10/.test(f.cuenta) ? 'Elija la cuenta de caja o banco' : f.moneda === 'USD' && !n(f.tipo_cambio) ? 'Falta el tipo de cambio' : total <= 0 ? 'Marque un documento o agregue una cuenta' : '';
  return (
    <Modal title={`${mov ? 'Corregir' : 'Registrar'} ${NOMBRE[tipo]}`} onClose={onClose} ancho="max-w-4xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label={tipo === 'INGRESO' ? 'RUC / DNI cliente' : 'RUC / DNI proveedor'}><BuscadorTercero ambito={tipo === 'INGRESO' ? 'CLIENTE' : 'PROVEEDOR'} valor={f.doc} placeholder="Número o nombre" onTexto={v => setF(p => ({ ...p, doc: v, nombre: '', sel: {} }))} onElegir={t => elegirTercero(t.doc, t.nombre)} /></Field>
        <Field label="Razón social" className="sm:col-span-2"><BuscadorTercero ambito={tipo === 'INGRESO' ? 'CLIENTE' : 'PROVEEDOR'} valor={f.nombre} onTexto={v => setF(p => ({ ...p, nombre: v }))} onElegir={t => elegirTercero(t.doc, t.nombre)} /></Field>
        <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        <Field label="Cuenta de caja o banco" className="col-span-2"><BuscadorCuenta valor={f.cuenta} anio={Number(f.fecha.slice(0, 4)) || anio} clase="CAJA" onTexto={v => setF({ ...f, cuenta: v })} onElegir={c => setF({ ...f, cuenta: c.codigo })} /><NombreCuenta codigo={f.cuenta} anio={Number(f.fecha.slice(0, 4)) || anio} /></Field>
        <Field label="Moneda"><select className="select" value={f.moneda} disabled={tipo === 'DETRACCION'} onChange={e => setF({ ...f, moneda: e.target.value, sel: {} })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        <Field label="Tipo de cambio"><input className="input text-right" type="number" step="0.001" value={f.tipo_cambio} onChange={e => setF({ ...f, tipo_cambio: e.target.value })} /></Field>
        <Field label="Medio"><select className="select" value={f.medio} onChange={e => setF({ ...f, medio: e.target.value })}>{MEDIOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tipo === 'DETRACCION' ? 'N° constancia' : 'N° operación'}><input className="input" value={f.operacion_numero} onChange={e => setF({ ...f, operacion_numero: e.target.value })} /></Field>
        <Field label="Nro. voucher"><input className="input font-mono" inputMode="numeric" placeholder="Automático" value={f.voucher} onChange={e => setF({ ...f, voucher: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Glosa"><input className="input" value={f.glosa} placeholder="Automática" onChange={e => setF({ ...f, glosa: e.target.value })} /></Field>
      </div>

      {elegido && tipo !== 'INGRESO' && !isFetching && (
        <p className={`mt-4 rounded-lg border p-3 text-sm ${detraccion ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-surface-700 text-slate-600'}`}>
          {detraccion ? <>Detracción que se le debe a {f.nombre}: <b>{dinero(detraccion)}</b> en {pend.filter(d => n(d.detraccion_pendiente) > 0).length} documento(s).</> : 'No hay detracción pendiente con este proveedor.'}
        </p>
      )}
      <p className="label mt-4">Documentos pendientes</p>
      {!elegido ? <p className="text-sm text-slate-500">Elija {tipo === 'INGRESO' ? 'el cliente' : 'el proveedor'} de la lista para ver sus documentos.</p> : isFetching && !pend.length ? <p className="text-sm text-slate-500">Buscando…</p> : !pend.length ? <p className="text-sm text-slate-500">No tiene documentos pendientes registrados en este sistema.</p> : (
        <div className="overflow-x-auto"><table className="w-full text-sm min-w-[560px]">
          <thead><tr className="text-xs text-slate-500 uppercase text-left"><th className="py-2" /><th>Documento</th><th>Fecha</th><th className="text-right">Saldo</th><th className="text-right">Detracción S/</th><th className="text-right w-36">{tipo === 'INGRESO' ? 'Se cobra' : 'Se paga'} ({f.moneda === 'USD' ? 'US$' : 'S/'})</th></tr></thead>
          <tbody>{pend.map(d => {
            const on = f.sel[d.id] != null;
            const marcar = () => setF(p => { const sel = { ...p.sel }; if (on) delete sel[d.id]; else sel[d.id] = String(propuesto(d)); return { ...p, sel }; });
            return (
              <tr key={d.id} className="border-t border-surface-750">
                <td className="py-1.5 pr-2"><input type="checkbox" className="w-5 h-5" checked={on} aria-label={`${d.serie}-${d.numero}`} onChange={marcar} /></td>
                <td className="font-mono text-xs">{d.doc_tipo} {d.serie}-{d.numero}{d.es_nc && <> <Badge tono="violeta">Nota de crédito</Badge></>}</td><td>{fecha(d.fecha)}</td>
                <td className="text-right font-mono">{dinero(d.saldo, d.moneda)}</td><td className="text-right font-mono">{n(d.detraccion_pendiente) ? f2(d.detraccion_pendiente) : ''}</td>
                <td className="pl-2"><input className="input text-right font-mono min-h-[36px] py-1" type="number" step="0.01" disabled={!on} aria-label="Importe" value={f.sel[d.id] ?? ''} onChange={e => setF(p => ({ ...p, sel: { ...p.sel, [d.id]: e.target.value } }))} /></td>
              </tr>);
          })}</tbody></table></div>
      )}
      {tipo !== 'DETRACCION' && <>
        <p className="label mt-4">Otras cuentas (comisiones, anticipos, documentos del sistema anterior…)</p>
        {f.otras.map((o, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-start">
            <select className="select col-span-4 sm:col-span-2 text-xs" value={o.lado} aria-label="Debe o Haber" onChange={e => setOtra(i, { lado: e.target.value as 'D' | 'H' })}><option value="D">Debe</option><option value="H">Haber</option></select>
            <div className="col-span-8 sm:col-span-4"><BuscadorCuenta valor={o.cuenta} anio={Number(f.fecha.slice(0, 4)) || anio} onTexto={v => setOtra(i, { cuenta: v })} onElegir={c => setOtra(i, { cuenta: c.codigo })} /><NombreCuenta codigo={o.cuenta} anio={anio} /></div>
            <input className="input col-span-6 sm:col-span-3 text-xs" placeholder="Descripción" value={o.descripcion} onChange={e => setOtra(i, { descripcion: e.target.value })} />
            <input className="input col-span-4 sm:col-span-2 text-right font-mono" type="number" step="0.01" placeholder="Importe" value={o.monto} onChange={e => setOtra(i, { monto: e.target.value })} />
            <button type="button" className="col-span-2 sm:col-span-1 min-h-[40px] text-red-500 flex items-center justify-center" aria-label="Quitar cuenta" onClick={() => setF(p => ({ ...p, otras: p.otras.filter((_, j) => j !== i) }))}><Trash2 size={15} /></button>
          </div>
        ))}
        <button type="button" className="btn-secondary text-xs gap-1" onClick={() => setF(p => ({ ...p, otras: [...p.otras, { cuenta: '', descripcion: '', monto: '', lado: normal }] }))}><Plus size={14} /> Agregar cuenta</button>
      </>}
      <div className="flex flex-wrap items-center justify-end gap-3 mt-5 border-t border-surface-700 pt-4">
        <p className="mr-auto text-sm">Total <b className="font-mono text-lg">{dinero(total, f.moneda)}</b>{falta && <span className="text-xs text-slate-500 ml-3">{falta}</span>}</p>
        <button className="btn-secondary" onClick={onClose}>Salir</button>
        <button className="btn-primary" disabled={!!falta || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : mov ? 'Actualizar' : 'Grabar'}</button>
      </div>
    </Modal>
  );
}

export default function LibroCajaBancos({ anio, mes }: { anio: number; mes: number }) {
  const qc = useQueryClient();
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [tipo, setTipo] = useState<Tipo>('INGRESO');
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
      <Tabs value={tipo} onChange={setTipo} opciones={[{ id: 'INGRESO', label: 'Ingresos' }, { id: 'EGRESO', label: 'Egresos' }, { id: 'DETRACCION', label: 'Detracción' }]} />
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <p className="text-sm text-slate-600">Total del mes <b className="font-mono">{dinero(total('PEN'))}</b>{total('USD') ? <> · <b className="font-mono">{dinero(total('USD'), 'USD')}</b></> : null}</p>
        <label className="flex items-center gap-2 text-sm min-h-[32px]"><input type="checkbox" className="w-4 h-4" checked={anulados} onChange={e => setAnulados(e.target.checked)} /> Ver anulados</label>
        {edita && <button className="btn-primary gap-2 ml-auto" onClick={() => setForm({})}><Plus size={16} /> Registrar {NOMBRE[tipo]}</button>}
      </div>
      {tipo === 'DETRACCION' && porProveedor.length > 0 && (
        <div className="card p-4 mb-4"><p className="font-semibold text-slate-800 mb-1">Detracciones por pagar · {dinero(porProveedor.reduce((a, x) => a + x.monto, 0))}</p>
          <ul className="divide-y divide-surface-750">{porProveedor.map(x => (
            <li key={x.doc} className="flex flex-wrap items-center gap-3 py-2 text-sm"><span className="flex-1 min-w-[200px]">{x.nombre}<span className="block text-xs text-slate-500 font-mono">{x.docs.join(', ')}</span></span><b className="font-mono">{dinero(x.monto)}</b>
              {edita && <button className="btn-secondary text-xs min-h-[34px]" onClick={() => setForm({ tercero: { doc: x.doc, nombre: x.nombre } })}>Pagar</button>}</li>))}</ul></div>
      )}
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={filas} clave={(x: any) => x.id} vacio="Sin movimientos en el período"
          columnas={[
            { titulo: 'Voucher', celda: (x: any) => <span className="font-mono text-xs font-semibold">CB-{String(x.asiento?.numero ?? '').padStart(4, '0')}</span> },
            { titulo: 'Fecha', celda: (x: any) => fecha(x.fecha) },
            { titulo: tipo === 'INGRESO' ? 'Cliente' : 'Proveedor', celda: (x: any) => <span className="text-xs">{x.tercero_nombre ?? '—'}<span className="block text-slate-500">{x.tercero_doc}</span></span> },
            { titulo: 'Documentos', celda: (x: any) => <span className="font-mono text-xs">{x.docs.map((d: any) => { const c = d.compra ?? d.venta; return c ? `${c.serie}-${c.numero}` : d.cuenta; }).join(', ')}</span> },
            { titulo: 'Glosa', celda: (x: any) => <span className="text-xs">{x.glosa}{x.origen_compra && <> <Badge>Desde compra</Badge></>}{x.origen_caja && <> <Badge>Caja chica</Badge></>}{x.estado === 'ANULADO' && <> <Badge tono="rojo">Anulado</Badge></>}</span> },
            { titulo: 'Cuenta', celda: (x: any) => <span className="font-mono text-xs">{x.cuenta}{x.operacion_numero && <span className="block text-slate-500">Op. {x.operacion_numero}</span>}</span> },
            { titulo: 'Total', celda: (x: any) => <span className="font-mono font-semibold whitespace-nowrap">{dinero(x.total, x.moneda)}</span>, className: 'text-right' },
            ...(edita ? [{ titulo: '', celda: (x: any) => x.estado !== 'REGISTRADO' || x.origen_caja ? null : <div className="flex gap-1 justify-end">
              {!x.origen_compra && <button className="btn-secondary px-2 min-h-[34px]" title="Editar" aria-label="Editar" onClick={() => setForm({ mov: x })}><Pencil size={15} /></button>}
              <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular" aria-label="Anular" onClick={() => { const m = window.prompt('Motivo de la anulación'); if (m?.trim()) anular.mutate({ id: x.id, m }); }}><Ban size={15} /></button></div> }] : []),
          ]} />
      )}
      {form && <Formulario tipo={tipo} mov={form.mov} tercero={form.tercero} anio={anio} mes={mes} onClose={() => setForm(null)} />}
    </>
  );
}

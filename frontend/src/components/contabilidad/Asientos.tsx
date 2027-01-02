import { Cargando } from '@/components/ui/Cargando';
import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Ban, Download, Pencil, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, fecha, hoyLima } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Modal, Tabla, Badge, Field, Empty } from '@/components/ui/kit';
import { CampoTC, useDiasTC } from '@/components/ui/TipoCambio';
import { enDolares } from '@/lib/dolares';
import { AsientoLineas, PanelCuentas, f2, lineaVacia, totales, type LineaAsiento } from '@/components/contabilidad/AsientoLineas';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const refrescarLibros = (qc: ReturnType<typeof useQueryClient>) => ['diario', 'asientos-diarios', 'diario-simplificado', 'caja-bancos', 'pendientes', 'documentos', 'balance', 'daot', 'dash-finanzas', 'compras', 'conta-explorador', 'analitico', 'analitico-detalle', 'por-documento', 'registro', 'meses-anterior', 'pyg-existencias'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));

/** Asiento libre (libro DI): sirve para notas de crédito, ajustes, provisiones, planilla… */
export function AsientoForm({ asiento, anio, mes, onClose }: { asiento?: any; anio: number; mes: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(() => {
    const hoy = hoyLima(), pref = `${anio}-${String(mes).padStart(2, '0')}`;
    return { anio: asiento?.anio ?? anio, mes: asiento?.mes ?? mes, 
      fecha: asiento?.fecha ?? (hoy.startsWith(pref) ? hoy : new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)),
      tipo_cambio: asiento?.tipo_cambio ? String(asiento.tipo_cambio) : '', glosa: asiento?.glosa ?? '', moneda: asiento?.moneda ?? 'PEN',
      lineas: (asiento?.entrada?.map((l: any) => ({ ...l, importe: String(l.importe) })) ?? [lineaVacia('D'), lineaVacia('H')]) as LineaAsiento[] };
  });
  const [activa, setActiva] = useState(0);
  const b = useBorrador(asiento ? `asiento-${asiento.id}` : 'asiento', f, setF);
  const usadas = f.lineas.filter(l => l.cuenta || Number(l.importe));
  const t = totales(usadas);
  const m = useMutation({
    mutationFn: () => rpc<any>('guardar_asiento', { p: { ...f, id: asiento?.id ?? null, tipo_cambio: f.tipo_cambio || null, lineas: usadas.map(({ saldo: _saldo, ...l }) => l) } }),
    onSuccess: r => { b.limpiar(); toast.success(`Asiento DI-${r.voucher} ${asiento ? 'actualizado' : 'registrado'}`); refrescarLibros(qc); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const falta = !f.glosa.trim() ? 'Falta la glosa' : usadas.length < 2 ? 'Agregue al menos dos líneas' : usadas.some(l => !l.cuenta || !(Number(l.importe) > 0)) ? 'Hay líneas sin cuenta o sin importe'
    : t.dif ? 'El asiento no cuadra' : f.moneda === 'USD' && !(Number(f.tipo_cambio) > 0) ? 'Falta el tipo de cambio' : '';
  return (
    <Modal title={asiento ? `Asiento DI-${asiento.numero}` : 'Nuevo asiento · voucher automático'} onClose={onClose} ancho="max-w-6xl">
      <AvisoBorrador b={b} />
      <div className="grid lg:grid-cols-[1fr_270px] gap-5">
        <div className="min-w-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <Field label="Período (año)"><input className="input" type="number" value={f.anio} onChange={e => setF({ ...f, anio: Number(e.target.value) })} /></Field>
            <Field label="Mes"><select className="select" value={f.mes} onChange={e => setF({ ...f, mes: Number(e.target.value) })}>{MESES.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></Field>
            <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => { const v = e.target.value; setF({ ...f, fecha: v, ...(v ? { anio: Number(v.slice(0, 4)), mes: Number(v.slice(5, 7)) } : {}) }); }} /></Field>
            <Field label="Moneda"><select className="select" value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
            <CampoTC fecha={f.fecha} valor={f.tipo_cambio} activo={f.moneda === 'USD'} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />
            <Field label="Glosa" className="col-span-2 sm:col-span-3"><input className="input" value={f.glosa} onChange={e => setF({ ...f, glosa: e.target.value })} /></Field>
          </div>
          <AsientoLineas lineas={f.lineas} onChange={lineas => setF({ ...f, lineas })} anio={f.anio} conTercero activa={activa} onActiva={setActiva} />
        </div>
        <PanelCuentas anio={f.anio} onElegir={c => setF({ ...f, lineas: f.lineas.map((l, i) => (i === Math.min(activa, f.lineas.length - 1) ? { ...l, cuenta: c.codigo } : l)) })} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 mt-5 border-t border-surface-700 pt-4">
        {falta && <span className="text-xs text-slate-500 mr-auto">{falta}</span>}
        {asiento && !falta && <span className="text-xs text-slate-500 mr-auto">Al actualizar se revierte el asiento anterior y se registra el corregido con otro número.</span>}
        <button className="btn-secondary" onClick={onClose}>Salir</button>
        <button className="btn-primary" disabled={!!falta || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : asiento ? 'Actualizar' : 'Grabar'}</button>
      </div>
    </Modal>
  );
}

const usarAsiento = async (id: number) => (await q<any[]>(supabase.from('journal').select('*').eq('id', id)))[0];

export function AsientosDiarios({ anio, mes }: { anio: number; mes: number }) {
  const qc = useQueryClient();
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [form, setForm] = useState<any | null | undefined>(undefined);
  const [todos, setTodos] = useState(false);
  const { data = [], isLoading, error } = useQuery({ queryKey: ['asientos-diarios', anio, mes],
    queryFn: () => q<any[]>(supabase.from('journal').select('*, lineas:journal_lines(debe, haber, debe_me, haber_me)').eq('anio', anio).eq('mes', mes).eq('libro', 'DI').order('numero')) });
  const anular = useMutation({
    mutationFn: (v: { id: number; m: string }) => rpc('anular_asiento', { p_id: v.id, p_motivo: v.m }),
    onSuccess: () => { toast.success('Asiento anulado con su reversión'); refrescarLibros(qc); }, onError: (e: any) => toast.error(e.message),
  });
  const { data: dias = [] } = useDiasTC(data.map(a => a.fecha));
  const us = (a: any, k: 'd' | 'h') => { const x = enDolares(a, dias); return <span className={`font-mono ${x.referencia ? 'text-slate-500 italic' : ''}`} title={x.referencia ? 'Asiento en soles: conversión de referencia' : undefined}>{x.tc ? f2(x[k]) : '—'}</span>; };
  const filas = data.filter(a => todos || (a.estado === 'REGISTRADO' && !a.revierte_a));
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <p className="text-sm text-slate-600">Notas de crédito, ajustes, provisiones y demás asientos escritos a mano.</p>
        <label className="flex items-center gap-2 text-sm min-h-[32px]"><input type="checkbox" className="w-4 h-4" checked={todos} onChange={e => setTodos(e.target.checked)} /> Ver anulados y reversiones</label>
        {edita && <button className="btn-primary gap-2 ml-auto" onClick={() => setForm(null)}><Plus size={16} /> Nuevo asiento</button>}
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : (
        <Tabla filas={filas} clave={(a: any) => String(a.id)} vacio="Sin asientos diarios en el período"
          columnas={[
            { titulo: 'Voucher', celda: (a: any) => <span className="font-mono text-xs font-semibold">DI-{String(a.numero).padStart(4, '0')}</span> },
            { titulo: 'Fecha', celda: (a: any) => fecha(a.fecha) },
            { titulo: 'Glosa', celda: (a: any) => <span className="text-xs">{a.glosa}{a.estado === 'ANULADO' && <> <Badge tono="rojo">Anulado</Badge></>}{a.revierte_a && <> <Badge tono="violeta">Reversión</Badge></>}</span> },
            { titulo: 'Moneda', celda: (a: any) => <span className="text-xs">{a.moneda === 'USD' ? `US$ · TC ${Number(a.tipo_cambio).toFixed(3)}` : 'S/'}</span> },
            { titulo: 'Debe S/', celda: (a: any) => <span className="font-mono">{f2(a.lineas.reduce((x: number, l: any) => x + Number(l.debe), 0))}</span>, className: 'text-right' },
            { titulo: 'Haber S/', celda: (a: any) => <span className="font-mono">{f2(a.lineas.reduce((x: number, l: any) => x + Number(l.haber), 0))}</span>, className: 'text-right' },
            { titulo: 'Debe US$', celda: (a: any) => us(a, 'd'), className: 'text-right' },
            { titulo: 'Haber US$', celda: (a: any) => us(a, 'h'), className: 'text-right' },
            ...(edita ? [{ titulo: '', celda: (a: any) => a.estado === 'REGISTRADO' && !a.revierte_a && a.operacion === 'asiento_diario' ? <div className="flex gap-1 justify-end">
              <button className="btn-secondary px-2 min-h-[34px]" title="Editar" aria-label="Editar" onClick={() => setForm(a)}><Pencil size={15} /></button>
              <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular" aria-label="Anular" onClick={() => { const m = window.prompt('Motivo de la anulación'); if (m?.trim()) anular.mutate({ id: a.id, m }); }}><Ban size={15} /></button></div> : null }] : []),
          ]} />
      )}
      {form !== undefined && <AsientoForm asiento={form ?? undefined} anio={anio} mes={mes} onClose={() => setForm(undefined)} />}
    </>
  );
}

const ORIGEN: Record<string, string> = { RC: 'Compras', RV: 'Comprobantes', CB: 'Caja y bancos' };

/** Libro Diario de Formato Simplificado: un asiento por fila y las cuentas de dos dígitos en columnas (Debe +, Haber −). */
export function DiarioSimplificado({ anio, mes, irA }: { anio: number; mes: number; irA: (tab: 'ple') => void }) {
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [form, setForm] = useState<any | null | undefined>(undefined);
  const { data = [], isLoading, error } = useQuery({ queryKey: ['diario-simplificado', anio, mes], queryFn: () => rpc<any[]>('diario_simplificado', { p_anio: anio, p_mes: mes }) });
  const cuentas = useMemo(() => [...new Set(data.flatMap(a => Object.keys(a.cuentas)))].sort(), [data]);
  const suma = (c: string) => data.reduce((a, x) => a + Number(x.cuentas[c] ?? 0), 0);
  const debe = data.reduce((a, x) => a + Number(x.debe), 0), haber = data.reduce((a, x) => a + Number(x.haber), 0);
  const v = (x: any) => { const k = Number(x ?? 0); return !k ? '' : k < 0 ? `(${f2(-k)})` : f2(k); };
  const abrir = async (a: any) => {
    if (a.operacion === 'asiento_diario' && a.estado === 'REGISTRADO') { try { setForm(await usarAsiento(a.id)); } catch (e: any) { toast.error(e.message); } }
    else toast(a.estado === 'ANULADO' ? 'Este asiento está anulado' : ORIGEN[a.libro] ? `Este asiento viene de ${ORIGEN[a.libro]}: se edita ahí` : 'Es una reversión: no se edita', { icon: 'ℹ️' });
  };
  const excel = () => exportarExcel(`Diario simplificado ${anio}-${String(mes).padStart(2, '0')}.xlsx`, [{ nombre: 'Diario simplificado', anchos: [10, 11, 40, ...cuentas.map(() => 12)], filas: [
    [`LIBRO DIARIO DE FORMATO SIMPLIFICADO · ${MESES[mes - 1].toUpperCase()} ${anio}`], ['Voucher', 'Fecha', 'Glosa', ...cuentas],
    ...data.map(a => [`${a.libro}-${String(a.numero).padStart(4, '0')}`, fecha(a.fecha), a.glosa ?? '', ...cuentas.map(c => Number(a.cuentas[c] ?? 0))]), ['', '', 'TOTALES', ...cuentas.map(suma)]] }]).catch(e => toast.error(e.message));
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <p className="text-sm text-slate-600">Debe <b className="font-mono">{f2(debe)}</b> · Haber <b className="font-mono">{f2(haber)}</b> · {data.length} asiento(s)</p>
        <div className="flex flex-wrap gap-2 ml-auto">
          <button className="btn-secondary gap-1" disabled={!data.length} onClick={excel}><Download size={16} /> Excel</button>
          <button className="btn-secondary gap-1" onClick={() => irA('ple')}><Download size={16} /> Archivo PLE</button>
          {edita && <button className="btn-primary gap-2" onClick={() => setForm(null)}><Plus size={16} /> Nuevo asiento</button>}
        </div>
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : !data.length ? <Empty>Sin asientos en el período</Empty> : (
        <div className="card overflow-auto max-h-[70vh]">
          <table className="text-xs w-full">
            <thead className="sticky top-0 bg-white z-10"><tr className="border-b border-surface-700 text-slate-500 uppercase">
              <th className="text-left px-3 py-2 sticky left-0 bg-white">Voucher</th><th className="text-left px-2">Fecha</th><th className="text-left px-2 min-w-[220px]">Glosa</th>{cuentas.map(c => <th key={c} className="text-right px-2 font-mono">{c}</th>)}</tr></thead>
            <tbody>
              {data.map(a => (
                <tr key={a.id} className={`table-row ${edita ? 'cursor-pointer' : ''} ${a.estado === 'ANULADO' ? 'text-slate-400' : ''}`} onClick={edita ? () => abrir(a) : undefined}>
                  <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap sticky left-0 bg-white">{a.libro}-{String(a.numero).padStart(4, '0')}</td><td className="px-2 whitespace-nowrap">{fecha(a.fecha)}</td><td className="px-2">{a.glosa}</td>
                  {cuentas.map(c => <td key={c} className="px-2 text-right font-mono whitespace-nowrap">{v(a.cuentas[c])}</td>)}
                </tr>
              ))}
              <tr className="font-bold border-t-2 border-surface-600"><td className="px-3 py-2 sticky left-0 bg-white" colSpan={3}>Totales</td>{cuentas.map(c => <td key={c} className="px-2 text-right font-mono whitespace-nowrap">{v(suma(c))}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500 mt-2">Una columna por cuenta de dos dígitos. Entre paréntesis, el Haber. Toque un asiento para editarlo.</p>
      {form !== undefined && <AsientoForm asiento={form ?? undefined} anio={anio} mes={mes} onClose={() => setForm(undefined)} />}
    </>
  );
}

import { Cargando } from '@/components/ui/Cargando';
import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Download, FileUp, Pencil, Plus, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, hoyLima } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { aIso, aNum, leerExcel } from '@/lib/importar';
import { Badge, Empty, Field, Modal } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
type Dia = { fecha: string; compra: string; venta: string };
const largo = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

function useGuardar(alTerminar: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (filas: (Dia & { fuente?: string })[]) => rpc<{ nuevos: number; cambiados: number; iguales: number }>('tc_guardar', { p_filas: filas }),
    onSuccess: r => { toast.success(`Guardado: ${r.nuevos} día(s) nuevo(s)${r.cambiados ? `, ${r.cambiados} corregido(s)` : ''}`); qc.invalidateQueries({ queryKey: ['tipos-cambio'] }); qc.invalidateQueries({ queryKey: ['tipo-cambio'] }); alTerminar(); },
    onError: (e: any) => toast.error(e.message),
  });
}

function Editar({ dia, onClose }: { dia: Dia; onClose: () => void }) {
  const [f, setF] = useState(dia);
  const m = useGuardar(onClose);
  const mal = Number(f.compra) > 0 && Number(f.venta) > 0 && Number(f.venta) < Number(f.compra);
  return (
    <Modal title="Tipo de cambio del día" onClose={onClose} ancho="max-w-md">
      <form onSubmit={e => { e.preventDefault(); m.mutate([f]); }}>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
          <Field label="Compra"><input className="input text-right font-mono" type="number" step="0.001" autoFocus value={f.compra} onChange={e => setF({ ...f, compra: e.target.value })} /></Field>
          <Field label="Venta"><input className="input text-right font-mono" type="number" step="0.001" value={f.venta} onChange={e => setF({ ...f, venta: e.target.value })} /></Field>
        </div>
        <p className={`text-xs mt-3 ${mal ? 'text-red-600' : 'text-slate-500'}`}>{mal ? 'La venta no puede ser menor que la compra.' : 'Escriba el que publica SUNAT para esa fecha: es el de cierre de la SBS del día anterior.'}</p>
        <div className="flex justify-end gap-2 mt-4"><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={!f.fecha || !(Number(f.compra) > 0) || !(Number(f.venta) > 0) || mal || m.isPending}>{m.isPending ? 'Guardando…' : 'Guardar'}</button></div>
      </form>
    </Modal>
  );
}

/** Varias fechas a la vez: pegadas desde la página de SUNAT o la SBS, o desde un Excel. */
function Importar({ onClose }: { onClose: () => void }) {
  const [texto, setTexto] = useState('');
  const m = useGuardar(onClose);
  const filas = useMemo(() => texto.split(/\r?\n/).map(l => {
    const c = l.trim().split(/\t|;|\|| {2,}|,(?=\s)| /).map(x => x.trim()).filter(Boolean), i = c.findIndex(x => aIso(x)); if (i < 0) return null;
    const v = c.filter((_, j) => j !== i).map(aNum).filter(x => x > 1 && x < 20);
    return v.length >= 2 ? { fecha: aIso(c[i]), compra: String(Math.min(v[0], v[1])), venta: String(Math.max(v[0], v[1])), fuente: 'IMPORTADO' } : null;
  }).filter(Boolean) as (Dia & { fuente: string })[], [texto]);
  const archivo = async (fl: File) => {
    try {
      const g = await leerExcel(fl);
      setTexto(g.map(r => { const i = r.findIndex(x => aIso(x)); return i < 0 ? '' : [aIso(r[i]), ...r.filter((x, j) => j !== i && aNum(x) > 1 && aNum(x) < 20).map(aNum)].join('\t'); }).filter(Boolean).join('\n'));
    } catch (e: any) { toast.error(e.message); }
  };
  return (
    <Modal title="Cargar varios días" onClose={onClose} ancho="max-w-xl">
      <p className="text-sm text-slate-600 mb-3">Pegue la tabla o suba un Excel con tres columnas: <b>fecha, compra y venta</b>.</p>
      <label className="btn-secondary gap-2 cursor-pointer w-fit mb-3"><FileUp size={16} /> Elegir Excel
        <input type="file" accept=".xls,.xlsx,.csv" className="hidden" onChange={e => { const fl = e.target.files?.[0]; if (fl) archivo(fl); e.target.value = ''; }} /></label>
      <textarea className="input font-mono text-xs" rows={9} value={texto} placeholder={'16/12/2026   3.460   3.470\n17/12/2026   3.462   3.472'} onChange={e => setTexto(e.target.value)} aria-label="Tabla de tipo de cambio" />
      <p className="text-sm mt-2">{filas.length ? <><b>{filas.length}</b> día(s) reconocido(s): del {largo(filas.reduce((a, x) => (x.fecha < a ? x.fecha : a), filas[0].fecha))} al {largo(filas.reduce((a, x) => (x.fecha > a ? x.fecha : a), filas[0].fecha))}</> : <span className="text-slate-500">Todavía no reconozco ningún día</span>}</p>
      <div className="flex justify-end gap-2 mt-4"><button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!filas.length || m.isPending} onClick={() => m.mutate(filas)}>{m.isPending ? 'Guardando…' : `Guardar ${filas.length || ''} día(s)`}</button></div>
    </Modal>
  );
}

/** Trae el del día desde SUNAT. También entra solo cada mañana; lo escrito a mano no se pisa. */
function useSunat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('tipo-cambio', { body: { accion: 'traer' } });
      if (error || !data) throw new Error('No se pudo conectar. Intente de nuevo');
      if (data.error) throw new Error(data.error);
      return data as { fecha: string; compra: number; venta: number; resultado: string };
    },
    onSuccess: r => {
      const t = `SUNAT ${largo(r.fecha)}: compra ${r.compra.toFixed(3)}, venta ${r.venta.toFixed(3)}`;
      if (r.resultado === 'SE_RESPETA_MANUAL') toast(`${t}. Ese día está registrado con otro valor y no se cambió: corríjalo con el lápiz si corresponde`, { icon: '⚠️', duration: 9000 });
      else toast.success(r.resultado === 'IGUAL' ? `${t}. Ya estaba` : t);
      qc.invalidateQueries({ queryKey: ['tipos-cambio'] }); qc.invalidateQueries({ queryKey: ['tipo-cambio'] });
    },
    onError: (e: any) => toast.error(e.message),
  });
}

export default function TipoCambio({ anio, mes }: { anio: number; mes: number }) {
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [dia, setDia] = useState<Dia | null>(null);
  const [importar, setImportar] = useState(false);
  const sunat = useSunat();
  const pref = `${anio}-${String(mes).padStart(2, '0')}`, dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate(), hoy = hoyLima();
  const { data = [], isLoading, error } = useQuery({ queryKey: ['tipos-cambio', anio, mes], queryFn: () => q<any[]>(supabase.from('tipos_cambio').select('fecha, compra, venta, fuente, updated_at').gte('fecha', `${pref}-01`).lte('fecha', `${pref}-${String(dias).padStart(2, '0')}`).order('fecha')) });
  const { data: ultimo } = useQuery({ queryKey: ['tipos-cambio', 'ultimo'], queryFn: async () => (await q<any[]>(supabase.from('tipos_cambio').select('fecha, compra, venta').order('fecha', { ascending: false }).limit(1)))[0] ?? null });
  const porDia = new Map(data.map(x => [x.fecha, x]));
  const filas = Array.from({ length: dias }, (_, i) => `${pref}-${String(i + 1).padStart(2, '0')}`).filter(f => f <= hoy || porDia.has(f)).reverse();
  const faltan = filas.filter(f => !porDia.has(f)).length;
  const excel = () => exportarExcel(`Tipo de cambio ${pref}.xlsx`, [{ nombre: 'Tipo de cambio', anchos: [12, 10, 10, 18], filas: [['Fecha', 'Compra', 'Venta', 'Origen'], ...data.map(x => [largo(x.fecha), Number(x.compra).toFixed(3), Number(x.venta).toFixed(3), x.fuente])] }]).catch(e => toast.error(e.message));
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <p className="text-sm text-slate-600">{ultimo ? <>Último registrado: <b>{largo(ultimo.fecha)}</b> · compra <b className="font-mono">{Number(ultimo.compra).toFixed(3)}</b> · venta <b className="font-mono">{Number(ultimo.venta).toFixed(3)}</b></> : 'Todavía no hay tipos de cambio'}</p>
        <div className="flex flex-wrap gap-2 ml-auto">
          <button className="btn-secondary gap-1" disabled={!data.length} onClick={excel}><Download size={16} /> Excel</button>
          {edita && <button className="btn-secondary gap-1" disabled={sunat.isPending} onClick={() => sunat.mutate()}><RefreshCw size={16} className={sunat.isPending ? 'animate-spin' : ''} /> Traer de SUNAT</button>}
          {edita && <button className="btn-secondary gap-1" onClick={() => setImportar(true)}><FileUp size={16} /> Cargar varios días</button>}
          {edita && <button className="btn-primary gap-1" onClick={() => setDia({ fecha: hoy, compra: '', venta: '' })}><Plus size={16} /> Registrar día</button>}
        </div>
      </div>
      {faltan > 0 && !isLoading && <p className="rounded-lg border border-amber-300 bg-amber-50 text-amber-800 p-3 text-sm mb-3">Falta{faltan > 1 ? 'n' : ''} {faltan} día{faltan > 1 ? 's' : ''} de {MESES[mes - 1].toLowerCase()}. Mientras falte{faltan > 1 ? 'n' : ''}, se usa el último anterior y el sistema lo avisa.</p>}
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : !filas.length ? <Empty>Ese mes todavía no empieza</Empty> : (
        <div className="card overflow-x-auto max-w-3xl"><table className="w-full text-sm">
          <thead><tr className="border-b border-surface-700 text-xs text-slate-500 uppercase"><th className="text-left px-4 py-2">Fecha</th><th className="text-right px-3">Compra</th><th className="text-right px-3">Venta</th><th className="text-left px-3">Origen</th><th /></tr></thead>
          <tbody>{filas.map(f => { const x = porDia.get(f); return (
            <tr key={f} className="table-row"><td className="px-4 py-2 whitespace-nowrap"><span className="text-slate-500 inline-block w-9">{DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()]}</span> {largo(f)}</td>
              <td className="px-3 text-right font-mono">{x ? Number(x.compra).toFixed(3) : '—'}</td><td className="px-3 text-right font-mono font-semibold">{x ? Number(x.venta).toFixed(3) : '—'}</td>
              <td className="px-3">{x ? <span className="text-xs text-slate-500">{x.fuente === 'SUNAT' ? 'SUNAT' : x.fuente === 'MANUAL' ? 'Escrito a mano' : x.fuente === 'IMPORTADO' ? 'Cargado de archivo' : 'Sistema anterior'}</span> : <Badge tono="ambar">Falta</Badge>}</td>
              <td className="px-3 text-right">{edita && <button className="btn-ghost px-2 min-h-[32px]" aria-label={`Editar ${largo(f)}`} onClick={() => setDia({ fecha: f, compra: x ? String(Number(x.compra)) : '', venta: x ? String(Number(x.venta)) : '' })}><Pencil size={14} /></button>}</td></tr>); })}</tbody>
        </table></div>
      )}
      <p className="text-xs text-slate-500 mt-3 max-w-3xl">El del día se trae solo de SUNAT. Lo que escriba a mano no se reemplaza. Al registrar una venta, compra o cobro en dólares se carga solo el tipo de cambio <b>venta</b> de su fecha, también si la fecha es anterior.</p>
      {dia && <Editar dia={dia} onClose={() => setDia(null)} />}
      {importar && <Importar onClose={() => setImportar(false)} />}
    </>
  );
}

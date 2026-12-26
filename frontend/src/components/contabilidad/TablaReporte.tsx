import React, { useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Download } from 'lucide-react';
import { exportarExcel } from '@/lib/excel';
import { Empty } from '@/components/ui/kit';

export const num = (v: any) => Number(v || 0);
export const f2 = (v: any) => num(v).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const dma = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const NIVELES = [{ v: 1, t: '2 dígitos · cuenta' }, { v: 2, t: '3 dígitos · subcuenta' }, { v: 3, t: '4 dígitos · divisionaria' }, { v: 4, t: '5 dígitos o más · cuenta completa' }];
export const SelectorNivel = ({ valor, onChange, conDetalle }: { valor: number; onChange: (v: number) => void; conDetalle?: string }) => (
  <select className="select w-full sm:w-64" value={valor} aria-label="Nivel de cuenta" onChange={e => onChange(Number(e.target.value))}>
    {conDetalle && <option value={0}>{conDetalle}</option>}{NIVELES.map(x => <option key={x.v} value={x.v}>{x.t}</option>)}</select>
);

export interface Col<T> { t: string; v: (f: T) => string | number | null | undefined; num?: boolean; total?: boolean; mono?: boolean; ancho?: number; ver?: (f: T) => React.ReactNode }
const PASO = 400;

/** Reporte de lectura: tabla compacta con totales al pie y su Excel con todas las filas. */
export function TablaReporte<T>({ titulo, archivo, filas, cols, clave, vacio = 'Sin datos para lo elegido', cargando, error, onFila, extra, sinTotales }: {
  titulo: string; archivo: string; filas: T[]; cols: Col<T>[]; clave: (f: T, i: number) => string; vacio?: string; cargando?: boolean; error?: unknown; onFila?: (f: T) => void; extra?: React.ReactNode; sinTotales?: boolean;
}) {
  const [limite, setLimite] = useState(PASO);
  const totales = useMemo(() => cols.map(c => (c.total ? r2(filas.reduce((a, f) => a + num(c.v(f)), 0)) : null)), [filas]); // eslint-disable-line react-hooks/exhaustive-deps
  const hay = !sinTotales && totales.some(t => t != null);
  const excel = () => exportarExcel(`${archivo}.xlsx`, [{ nombre: titulo.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), anchos: cols.map(c => c.ancho ?? (c.num ? 14 : 16)),
    filas: [[titulo.toUpperCase()], cols.map(c => c.t), ...filas.map(f => cols.map(c => (c.num ? num(c.v(f)) : c.v(f) ?? ''))), ...(hay ? [cols.map((c, i) => (totales[i] != null ? totales[i] : i === 0 ? 'TOTAL' : ''))] : [])] }])
    .catch(e => toast.error(e.message));
  if (error) return <Empty>{(error as Error).message}</Empty>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-2 text-sm text-slate-600">
        {cargando ? <span>Cargando…</span> : <span><b>{filas.length.toLocaleString('es-PE')}</b> fila(s)</span>}{extra}
        <button className="btn-secondary gap-1 ml-auto" disabled={!filas.length} onClick={excel}><Download size={15} /> Excel</button>
      </div>
      {!filas.length ? !cargando && <Empty>{vacio}</Empty> : (
        <div className="card overflow-auto max-h-[72vh]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-white z-[1]"><tr className="border-b border-surface-700 text-[10px] uppercase text-slate-500">{cols.map(c => <th key={c.t} className={`px-2.5 py-2 whitespace-nowrap ${c.num ? 'text-right' : 'text-left'}`}>{c.t}</th>)}</tr></thead>
            <tbody>
              {filas.slice(0, limite).map((f, i) => (
                <tr key={clave(f, i)} className={`table-row ${onFila ? 'cursor-pointer' : ''}`} onClick={() => onFila?.(f)}>
                  {cols.map(c => { const v = c.v(f); return <td key={c.t} className={`px-2.5 py-1.5 ${c.num ? `text-right font-mono whitespace-nowrap ${num(v) < 0 ? 'text-red-600' : ''}` : c.mono ? 'font-mono whitespace-nowrap' : ''}`}>{c.ver ? c.ver(f) : c.num ? (num(v) ? f2(v) : v == null ? '' : '–') : v}</td>; })}
                </tr>))}
              {hay && <tr className="border-t-2 border-surface-600 font-bold sticky bottom-0 bg-white">{cols.map((c, i) => <td key={c.t} className={`px-2.5 py-2 ${c.num ? 'text-right font-mono whitespace-nowrap' : ''}`}>{totales[i] != null ? f2(totales[i]) : i === 0 ? 'Total' : ''}</td>)}</tr>}
            </tbody>
          </table>
          {filas.length > limite && <button className="btn-ghost w-full" onClick={() => setLimite(l => l + PASO * 2)}>Ver más ({limite.toLocaleString('es-PE')} de {filas.length.toLocaleString('es-PE')}; el Excel lleva todas)</button>}
        </div>
      )}
    </>
  );
}

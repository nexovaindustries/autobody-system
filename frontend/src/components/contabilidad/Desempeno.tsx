import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Download } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, LineChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine } from 'recharts';
import { rpc } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { Empty, Tabs } from '@/components/ui/kit';
import { C, Kpi, TooltipSoles, soles, miles, fmtPct, pct } from '@/components/dashboard/Gerencial';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
const CLAVES = ['ventas', 'costo_variable', 'costo_fijo', 'ebitda', 'depreciacion', 'financiero', 'otros_ingresos', 'resultado'] as const;
type Montos = Record<(typeof CLAVES)[number], number>;
/** Ventas que cubren el costo fijo. Sin margen (el costo variable supera a la venta) no existe. */
const equilibrio = (m: Montos) => (m.ventas > 0 && m.costo_variable < m.ventas ? m.costo_fijo / (1 - m.costo_variable / m.ventas) : null);

const RENGLONES: { t: string; v: (m: Montos) => number | null; fuerte?: boolean; resta?: boolean }[] = [
  { t: 'Ventas (sin IGV)', v: m => m.ventas, fuerte: true },
  { t: 'Costo variable', v: m => m.costo_variable, resta: true },
  { t: 'Margen de contribución', v: m => m.ventas - m.costo_variable, fuerte: true },
  { t: 'Costo fijo', v: m => m.costo_fijo, resta: true },
  { t: 'EBITDA', v: m => m.ebitda, fuerte: true },
  { t: 'Depreciación', v: m => m.depreciacion, resta: true },
  { t: 'Gastos financieros', v: m => m.financiero, resta: true },
  { t: 'Otros ingresos', v: m => m.otros_ingresos },
  { t: 'Resultado', v: m => m.resultado, fuerte: true },
  { t: 'Punto de equilibrio', v: equilibrio },
];

export default function Desempeno({ anio, mes }: { anio: number; mes: number }) {
  const [vista, setVista] = useState<'mes' | 'acumulado'>('acumulado');
  const { data: filas = [], isLoading, error } = useQuery({ queryKey: ['dash-finanzas', anio], staleTime: 5 * 60_000, queryFn: () => rpc<any[]>('dashboard_finanzas', { p_anio: anio }) });
  const datos = useMemo(() => filas.map(f => ({ mes: f.mes as number, nombre: MESES[f.mes - 1], conDatos: !!f.fuente, ...(Object.fromEntries(CLAVES.map(k => [k, Number(f[k] || 0)])) as Montos) })), [filas]);
  const sumar = (xs: Montos[]) => Object.fromEntries(CLAVES.map(k => [k, xs.reduce((a, x) => a + x[k], 0)])) as Montos;
  const sel = datos.filter(d => (vista === 'mes' ? d.mes === mes : d.mes <= mes));
  const m = sumar(sel), pe = equilibrio(m), anual = sumar(datos);
  const sinPe = m.ventas > 0 ? 'El costo variable supera a las ventas' : 'Sin ventas contabilizadas en el período';
  const costos = m.costo_variable + m.costo_fijo;
  const periodo = vista === 'mes' ? `${MESES[mes - 1]} ${anio}` : `${mes === 1 ? '' : 'Ene–'}${MESES[mes - 1]} ${anio}`;
  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (isLoading) return <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[...Array(4)].map((_, i) => <div key={i} className="card h-28 animate-pulse bg-surface-800" />)}</div>;
  if (!datos.some(d => d.conDatos)) return <Empty>Todavía no hay ventas ni costos contabilizados en {anio}</Empty>;
  const tope = Math.max(m.ventas, pe ?? 0) * 1.25;
  const recta = pe == null ? [] : [0, pe, m.ventas, tope].sort((a, b) => a - b).map(x => ({ x, ingresos: x, costo: m.costo_fijo + x * (m.costo_variable / m.ventas) }));
  const porMes = datos.map(d => ({ ...d, ventas: d.conDatos ? d.ventas : null, pe: d.conDatos ? equilibrio(d) : null }));
  const ejes = { tick: { fontSize: 11, fill: C.texto }, tickLine: false } as const;
  const celda = (v: number | null, resta?: boolean) => (v == null ? '—' : resta && v ? `(${Math.round(v).toLocaleString('es-PE')})` : Math.round(v).toLocaleString('es-PE'));
  const excel = () => exportarExcel(`Perdidas y ganancias ${anio}.xlsx`, [{ nombre: 'P&G', anchos: [28, ...MESES.map(() => 13), 15], filas: [[`PÉRDIDAS Y GANANCIAS ${anio} (S/ sin IGV)`], ['', ...MESES, 'TOTAL'],
    ...RENGLONES.map(r => [r.t, ...datos.map(d => { const v = d.conDatos ? r.v(d) : null; return v == null ? '' : r.resta ? -v : v; }), (() => { const v = r.v(anual); return v == null ? '' : r.resta ? -v : v; })()])] }]).catch(e => toast.error(e.message));
  return (
    <div className="flex flex-col gap-5">
      <div className="-mb-4"><Tabs value={vista} onChange={setVista} opciones={[{ id: 'acumulado', label: 'Acumulado del año' }, { id: 'mes', label: 'Solo el mes' }]} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi titulo={`Ingresos · ${periodo}`} valor={soles(m.ventas)} detalle="Ventas sin IGV" />
        <Kpi titulo="Egresos" valor={soles(costos)} detalle={`Variable ${soles(m.costo_variable)} · fijo ${soles(m.costo_fijo)}`} />
        <Kpi titulo={m.resultado >= 0 ? 'Ganancia' : 'Pérdida'} valor={soles(m.resultado)} detalle={`${fmtPct(pct(m.resultado, m.ventas))} de las ventas · EBITDA ${soles(m.ebitda)}`} />
        <Kpi titulo="Punto de equilibrio" valor={pe == null ? '—' : soles(pe)} cumple={null}
          detalle={pe == null ? sinPe : m.ventas >= pe ? `Las ventas lo superan en ${soles(m.ventas - pe)}` : `Faltaron ${soles(pe - m.ventas)} de ventas`} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4">
          <p className="font-semibold text-slate-800">Punto de equilibrio · {periodo}</p>
          <p className="text-xs text-slate-500 mb-3">Donde se cruzan ingresos y costo total. Eje horizontal: ventas del período.</p>
          {pe == null ? <Empty>{sinPe}: no se puede calcular</Empty> : <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <LineChart data={recta} margin={{ top: 20, right: 16, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="x" type="number" domain={[0, tope]} tickFormatter={miles} {...ejes} axisLine={{ stroke: C.grid }} />
              <YAxis tickFormatter={miles} {...ejes} axisLine={false} width={44} />
              <Tooltip content={(p: any) => <TooltipSoles {...p} label={`Con ventas de ${soles(Number(p.label))}`} />} />
              <Legend wrapperStyle={{ fontSize: 12 }} iconType="plainline" />
              <Line dataKey="ingresos" name="Ingresos" stroke={C.ventas} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="costo" name="Costo total" stroke={C.variable} strokeWidth={2} dot={false} isAnimationActive={false} />
              <ReferenceLine x={pe} stroke={C.meta} strokeDasharray="4 4" label={{ value: `Equilibrio ${miles(pe)}`, position: pe < m.ventas ? 'insideTopRight' : 'insideTopLeft', fontSize: 11, fill: C.texto }} />
              <ReferenceLine x={m.ventas} stroke={C.meta} label={{ value: `Ventas ${miles(m.ventas)}`, position: pe < m.ventas ? 'insideBottomLeft' : 'insideBottomRight', fontSize: 11, fill: C.texto }} />
            </LineChart></ResponsiveContainer></div>}
        </div>
        <div className="card p-4">
          <p className="font-semibold text-slate-800">Desempeño por mes · {anio}</p>
          <p className="text-xs text-slate-500 mb-3">Barras: ventas. Línea: punto de equilibrio de cada mes. Si la barra pasa la línea, el mes ganó antes de depreciación y gastos financieros.</p>
          <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={porMes} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="nombre" {...ejes} axisLine={{ stroke: C.grid }} />
              <YAxis tickFormatter={miles} {...ejes} axisLine={false} width={44} />
              <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">Resultado {soles(d.resultado)}</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="ventas" name="Ventas" fill={C.ventas} barSize={22} radius={[4, 4, 0, 0]} />
              <Line dataKey="pe" name="Punto de equilibrio" stroke={C.variable} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: '#fff', fill: C.variable }} />
            </ComposedChart></ResponsiveContainer></div>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <div className="flex items-center justify-between px-4 pt-4"><p className="font-semibold text-slate-800">Pérdidas y ganancias · {anio} (S/ sin IGV)</p><button className="btn-secondary gap-1 text-sm" onClick={excel}><Download size={15} /> Excel</button></div>
        <table className="w-full text-xs mt-2 min-w-[1000px]">
          <thead><tr className="border-b border-surface-700 text-slate-500 uppercase"><th className="text-left px-4 py-2">Concepto</th>{MESES.map((x, i) => <th key={x} className={`text-right px-2 ${i + 1 === mes ? 'text-brand-700' : ''}`}>{x}</th>)}<th className="text-right px-4">Total</th></tr></thead>
          <tbody>{RENGLONES.map(r => (
            <tr key={r.t} className={`table-row ${r.fuerte ? 'font-semibold' : ''}`}><td className="px-4 py-2 whitespace-nowrap">{r.t}</td>
              {datos.map(d => { const v = d.conDatos ? r.v(d) : null; return <td key={d.mes} className={`px-2 text-right font-mono ${v != null && v < 0 ? 'text-red-600' : ''}`}>{celda(v, r.resta)}</td>; })}
              <td className={`px-4 text-right font-mono font-semibold ${(r.v(anual) ?? 0) < 0 ? 'text-red-600' : ''}`}>{celda(r.v(anual), r.resta)}</td></tr>))}</tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Sale de la contabilidad. Un mes sin su planilla o sus gastos registrados muestra un costo fijo menor y una ganancia mayor a la real. Un egreso pagado por las cajas internas solo aparece aquí si se contabilizó.</p>
    </div>
  );
}

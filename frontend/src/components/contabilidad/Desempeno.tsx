import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Download } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, LineChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine } from 'recharts';
import { rpc } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { Empty, Field } from '@/components/ui/kit';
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
  const [desde, setDesde] = useState(1), [hasta, setHasta] = useState(mes), [acum, setAcum] = useState(false);
  const elegir = (d: number, h: number) => { setDesde(Math.min(d, h)); setHasta(h); };
  const { data: filas = [], isLoading, error } = useQuery({ queryKey: ['dash-finanzas', anio], staleTime: 5 * 60_000, queryFn: () => rpc<any[]>('dashboard_finanzas', { p_anio: anio }) });
  const { data: previas = [] } = useQuery({ queryKey: ['dash-finanzas', anio - 1], staleTime: 5 * 60_000, queryFn: () => rpc<any[]>('dashboard_finanzas', { p_anio: anio - 1 }) });
  const { data: inv = [] } = useQuery({ queryKey: ['pyg-existencias', anio], queryFn: () => rpc<{ mes: number; saldo: number }[]>('pyg_existencias', { p_anio: anio }) });
  const { data: invAntes = [] } = useQuery({ queryKey: ['pyg-existencias', anio - 1], queryFn: () => rpc<{ mes: number; saldo: number }[]>('pyg_existencias', { p_anio: anio - 1 }) });
  const armar = (xs: any[]) => xs.map(f => ({ mes: f.mes as number, nombre: MESES[f.mes - 1], conDatos: !!f.fuente, ...(Object.fromEntries(CLAVES.map(k => [k, Number(f[k] || 0)])) as Montos) }));
  const datos = useMemo(() => armar(filas), [filas]), dic = useMemo(() => armar(previas).find(d => d.mes === 12), [previas]);
  const sumar = (xs: Montos[]) => Object.fromEntries(CLAVES.map(k => [k, xs.reduce((a, x) => a + x[k], 0)])) as Montos;
  const sel = datos.filter(d => d.mes >= desde && d.mes <= hasta);
  const m = sumar(sel), pe = equilibrio(m);
  const sinPe = m.ventas > 0 ? 'El costo variable supera a las ventas' : 'Sin ventas contabilizadas en el período';
  const costos = m.costo_variable + m.costo_fijo;
  const periodo = `${desde === hasta ? '' : `${MESES[desde - 1]}–`}${MESES[hasta - 1]} ${anio}`;
  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (isLoading) return <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[...Array(4)].map((_, i) => <div key={i} className="card h-28 animate-pulse bg-surface-800" />)}</div>;
  if (!datos.some(d => d.conDatos)) return <Empty>Todavía no hay ventas ni costos contabilizados en {anio}</Empty>;
  const tope = Math.max(m.ventas, pe ?? 0) * 1.25;
  const recta = pe == null ? [] : [0, pe, m.ventas, tope].sort((a, b) => a - b).map(x => ({ x, ingresos: x, costo: m.costo_fijo + x * (m.costo_variable / m.ventas) }));
  const porMes = datos.map(d => ({ ...d, ventas: d.conDatos ? d.ventas : null, pe: d.conDatos ? equilibrio(d) : null }));
  const ejes = { tick: { fontSize: 11, fill: C.texto }, tickLine: false } as const;
  const celda = (v: number | null, resta?: boolean) => (v == null ? '—' : resta && v ? `(${Math.round(v).toLocaleString('es-PE')})` : Math.round(v).toLocaleString('es-PE'));
  // Columnas: diciembre anterior, cada mes elegido (solo o acumulado desde el primero) y el total del rango
  const saldoInv = (xs: { mes: number; saldo: number }[], k: number) => { const x = xs.find(y => y.mes === k); return x ? Number(x.saldo) : null; };
  const cols = [
    { t: `Dic ${anio - 1}`, m: dic?.conDatos ? dic : null, ini: saldoInv(invAntes, 11), fin: saldoInv(inv, 0), fuerte: false },
    ...sel.map(d => ({ t: acum ? `A ${d.nombre}` : d.nombre, m: acum ? (sel.some(x => x.mes <= d.mes && x.conDatos) ? sumar(sel.filter(x => x.mes <= d.mes)) : null) : d.conDatos ? d : null, ini: saldoInv(inv, acum ? desde - 1 : d.mes - 1), fin: saldoInv(inv, d.mes), fuerte: false })),
    { t: desde === hasta ? 'Total' : `Acumulado ${MESES[desde - 1]}–${MESES[hasta - 1]}`, m, ini: saldoInv(inv, desde - 1), fin: saldoInv(inv, hasta), fuerte: true },
  ].filter((c, i, a) => !(acum && i === a.length - 1));
  const tabla: { t: string; fuerte?: boolean; resta?: boolean; v: (number | null)[] }[] = [
    ...RENGLONES.map(r => ({ t: r.t, fuerte: r.fuerte, resta: r.resta, v: cols.map(c => (c.m ? r.v(c.m) : null)) })),
    { t: 'Inventario inicial', v: cols.map(c => c.ini) }, { t: 'Inventario final', v: cols.map(c => c.fin) }, { t: 'Variación del inventario', fuerte: true, v: cols.map(c => (c.ini == null || c.fin == null ? null : c.fin - c.ini)) },
  ];
  const excel = () => exportarExcel(`Perdidas y ganancias ${anio}${acum ? ' acumulado' : ''}.xlsx`, [{ nombre: 'P&G', anchos: [28, ...cols.map(() => 15)], filas: [[`PÉRDIDAS Y GANANCIAS · ${periodo.toUpperCase()} (S/ sin IGV)`], ['', ...cols.map(c => c.t)],
    ...tabla.map(r => [r.t, ...r.v.map(v => (v == null ? '' : r.resta ? -v : v))])] }]).catch(e => toast.error(e.message));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde"><select className="select" value={desde} onChange={e => elegir(Number(e.target.value), Math.max(hasta, Number(e.target.value)))}>{MESES.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></Field>
        <Field label="Hasta"><select className="select" value={hasta} onChange={e => elegir(desde, Number(e.target.value))}>{MESES.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></Field>
        <button className="btn-secondary" onClick={() => elegir(1, mes)}>Año a la fecha</button><button className="btn-secondary" onClick={() => elegir(mes, mes)}>Solo {MESES[mes - 1]}</button>
      </div>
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
        <div className="flex flex-wrap items-center gap-3 px-4 pt-4"><p className="font-semibold text-slate-800 mr-auto">Pérdidas y ganancias · {periodo} (S/ sin IGV)</p>
          <select className="select w-auto" aria-label="Importes" value={acum ? '1' : '0'} onChange={e => setAcum(e.target.value === '1')}><option value="0">Importes de cada mes</option><option value="1">Importes acumulados</option></select>
          <button className="btn-secondary gap-1 text-sm" onClick={excel}><Download size={15} /> Excel</button></div>
        <table className="w-full text-xs mt-2" style={{ minWidth: 260 + cols.length * 78 }}>
          <thead><tr className="border-b border-surface-700 text-slate-500 uppercase"><th className="text-left px-4 py-2 sticky left-0 bg-white">Concepto</th>{cols.map((c, i) => <th key={c.t} className={`text-right px-2 ${i === 0 ? 'bg-surface-800' : ''}`}>{c.t}</th>)}</tr></thead>
          <tbody>{tabla.map((r, k) => (
            <tr key={r.t} className={`table-row ${r.fuerte ? 'font-semibold' : ''} ${k === RENGLONES.length ? 'border-t-2 border-surface-600' : ''}`}><td className="px-4 py-2 whitespace-nowrap sticky left-0 bg-white">{r.t}</td>
              {r.v.map((v, i) => <td key={cols[i].t} className={`px-2 text-right font-mono ${i === 0 ? 'bg-surface-800' : ''} ${cols[i].fuerte ? 'font-semibold' : ''} ${v != null && v < 0 ? 'text-red-600' : ''}`}>{celda(v, r.resta)}</td>)}</tr>))}</tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500 -mt-3">El inventario es el saldo contable de existencias (clase 2) al inicio y al cierre de cada columna. Se muestra como referencia y no cambia el resultado.</p>
      <p className="text-xs text-slate-500">Sale de la contabilidad. Un mes sin su planilla o sus gastos registrados muestra un costo fijo menor y una ganancia mayor a la real. Un egreso pagado por las cajas internas solo aparece aquí si se contabilizó.</p>
    </div>
  );
}

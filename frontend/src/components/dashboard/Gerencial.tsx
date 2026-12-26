import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, Cell,
} from 'recharts';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { rpc, leerSetting, Metas, METAS_DEFECTO } from '@/lib/db';
import { Tabla, Empty, Field, Badge, NumeroAnimado } from '@/components/ui/kit';

// Paleta validada (dataviz/validate_palette.js, modo claro): azul · naranja · aqua.
// El color sigue a la serie en todos los gráficos: ventas azul, costo variable naranja, costo fijo aqua.
export const C = { ventas: '#257de0', variable: '#f47230', fijo: '#00b894', negativo: '#ec4647', meta: '#666666', grid: '#ececec', texto: '#666666' };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];

export const soles = (n: number | null | undefined, dec = 0) =>
  `S/ ${Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
export const miles = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toLocaleString('es-PE', { maximumFractionDigits: 0 })}k` : String(Math.round(n)));
export const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);
export const fmtPct = (n: number) => `${n.toLocaleString('es-PE', { maximumFractionDigits: 1 })}%`;

type FilaMes = {
  mes: number; ventas: number; costo_variable: number; costo_fijo: number; ebitda: number; depreciacion: number;
  financiero: number; otros_ingresos: number; resultado: number; compras: number; facturas: number; fuente: string | null;
};

function useMetas() {
  return useQuery({ queryKey: ['metas'], queryFn: async () => ({ ...METAS_DEFECTO, ...(await leerSetting<Metas>('metas', METAS_DEFECTO)) }) });
}

/** Indicador con meta: valor, referencia y si cumple (icono + texto, nunca solo color). */
export function Kpi({ titulo, valor, detalle, cumple, avance }: { titulo: string; valor: React.ReactNode; detalle?: string; cumple?: boolean | null; avance?: number }) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wider text-slate-500">{titulo}</p>
        {cumple != null && (
          <span className={`flex items-center gap-1 text-[11px] font-semibold ${cumple ? 'text-green-700' : 'text-amber-700'}`}>
            {cumple ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{cumple ? 'Cumple' : 'Fuera de meta'}
          </span>
        )}
      </div>
      <p className="text-2xl font-bold text-slate-800 mt-1 font-mono whitespace-nowrap">{valor}</p>
      {avance != null && (
        <div className="h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden" aria-hidden>
          <div className="h-full rounded-full transition-[width] duration-1000 ease-out" style={{ width: `${Math.min(100, Math.max(0, avance))}%`, background: C.ventas }} />
        </div>
      )}
      {detalle && <p className="text-xs text-slate-500 mt-1.5">{detalle}</p>}
    </div>
  );
}

export function TooltipSoles({ active, payload, label, extra }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-surface-700 rounded-lg shadow-sm px-3 py-2 text-xs">
      <p className="font-semibold text-slate-800 mb-1">{label}</p>
      {payload.filter((p: any) => p.value != null).map((p: any) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-slate-700">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />{p.name}: <span className="font-mono">{soles(p.value)}</span>
        </p>
      ))}
      {extra?.(payload[0]?.payload)}
    </div>
  );
}

export function Finanzas() {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getMonth() === 0 ? hoy.getFullYear() - 1 : hoy.getFullYear());
  // null = automático: el último mes completo. 0 = año completo.
  const [mesElegido, setMes] = useState<number | null>(null);
  const { data: metas = METAS_DEFECTO } = useMetas();
  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['dash-finanzas', anio],
    queryFn: () => rpc<FilaMes[]>('dashboard_finanzas', { p_anio: anio }),
    staleTime: 5 * 60_000,
  });

  const { data: planilla = [] } = useQuery({
    queryKey: ['dash-planilla', anio],
    queryFn: () => rpc<{ mes: number; planilla: number }[]>('dashboard_planilla', { p_anio: anio }),
    staleTime: 5 * 60_000,
  });
  // Un mes está incompleto si es el mes en curso o si todavía no tiene su planilla registrada
  // (menos del 30% de la planilla promedio del año): el costo fijo sale bajo y el EBITDA, inflado.
  const incompletos = useMemo(() => {
    const conPla = planilla.filter(p => Number(p.planilla) > 0);
    const prom = conPla.reduce((a, p) => a + Number(p.planilla), 0) / Math.max(1, conPla.length);
    const set = new Set<number>();
    for (const f of filas) {
      if (!f.fuente) continue;
      const pl = Number(planilla.find(p => p.mes === f.mes)?.planilla ?? 0);
      if ((prom > 0 && pl < prom * 0.3) || (anio === hoy.getFullYear() && f.mes === hoy.getMonth() + 1)) set.add(f.mes);
    }
    return set;
  }, [filas, planilla, anio]); // eslint-disable-line react-hooks/exhaustive-deps
  const ultimoCompleto = [...filas].reverse().find(f => f.fuente && !incompletos.has(f.mes))?.mes ?? (hoy.getMonth() || 12);
  const mes = mesElegido ?? ultimoCompleto;
  const { data: detalle = [] } = useQuery({
    queryKey: ['dash-detalle', anio, mes], enabled: filas.length > 0,
    queryFn: () => rpc<any[]>('dashboard_detalle', { p_anio: anio, p_mes: mes || null }),
    staleTime: 5 * 60_000,
  });

  const datos = useMemo(() => filas.map(f => ({
    ...f, nombre: MESES[f.mes - 1] + (incompletos.has(f.mes) ? '*' : ''),
    ventas: Number(f.ventas), costo_variable: Number(f.costo_variable), costo_fijo: Number(f.costo_fijo), ebitda: Number(f.ebitda),
  })), [filas, incompletos]);
  const conDatos = datos.filter(d => d.fuente);
  const sel = mes ? datos.filter(d => d.mes === mes) : conDatos;
  const sum = (k: keyof FilaMes) => sel.reduce((a, d) => a + Number((d as any)[k] || 0), 0);
  const nMeses = Math.max(1, mes ? 1 : conDatos.length);
  const v = sum('ventas'), cv = sum('costo_variable'), cf = sum('costo_fijo'), e = sum('ebitda'), res = sum('resultado'), fac = sum('facturas'), comp = sum('compras');
  const metaVentas = metas.ventas_mes * nMeses, metaFijo = metas.costo_fijo_mes * nMeses, metaFac = metas.facturas_mes * nMeses;
  const margen = pct(e, v);
  const periodo = mes ? `${MESES[mes - 1]} ${anio}` : `${anio} (${conDatos.length} meses)`;
  const enCurso = mes ? incompletos.has(mes) : conDatos.some(d => incompletos.has(d.mes));
  const nombresIncompletos = [...incompletos].sort((a, b) => a - b).map(m => MESES[m - 1]).join(', ');

  const costos = detalle.filter(d => d.grupo !== 'PROVEEDOR').slice(0, 10).map(d => ({ ...d, monto: Number(d.monto), etiqueta: d.nombre.replace(/^(OPE|ADM|VTA)\s+/, '') }));
  const proveedores = detalle.filter(d => d.grupo === 'PROVEEDOR').slice(0, 10).map(d => ({ ...d, monto: Number(d.monto) }));
  const metaEbitdaMes = metas.ventas_mes * metas.ebitda_pct / 100;

  if (error) return <Empty>{(error as Error).message}</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Año"><input className="input w-24" type="number" value={anio} onChange={e2 => { setAnio(Number(e2.target.value)); setMes(null); }} /></Field>
        <Field label="Período">
          <select className="select w-44" value={mes} onChange={e2 => setMes(Number(e2.target.value))}>
            <option value={0}>Año completo</option>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}{incompletos.has(i + 1) ? ' (incompleto)' : ''}</option>)}
          </select>
        </Field>
        <p className="text-xs text-slate-500 pb-2 ml-auto max-w-md">
          Sin IGV. Hasta el corte se calcula con la contabilidad del sistema anterior; desde el corte, con el libro oficial.
          Un mes en curso está incompleto. Las metas se cambian en Configuración → Metas.
        </p>
      </div>

      {isLoading ? <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[...Array(8)].map((_, i) => <div key={i} className="card h-28 animate-pulse bg-surface-800" />)}</div> : (
        <>
          {enCurso && (
            <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              {mes ? `${MESES[mes - 1]} está incompleto` : `Incluye meses incompletos (${nombresIncompletos})`}: todavía no tiene la planilla (u otros costos del mes) registrada en la contabilidad,
              por eso el costo fijo sale bajo y el EBITDA más alto de lo real. No se compara contra las metas hasta completarlo.
            </p>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi titulo={`Ventas · ${periodo}`} valor={<NumeroAnimado valor={v} formato={soles} />} cumple={enCurso ? null : v >= metaVentas} avance={pct(v, metaVentas)} detalle={`Meta ${soles(metaVentas)} · ${fmtPct(pct(v, metaVentas))} logrado`} />
            <Kpi titulo="EBITDA" valor={<NumeroAnimado valor={e} formato={soles} />} cumple={enCurso ? null : margen >= metas.ebitda_pct} detalle={`Margen ${fmtPct(margen)} · meta ${fmtPct(metas.ebitda_pct)}`} />
            <Kpi titulo="Costo variable" valor={<NumeroAnimado valor={cv} formato={soles} />} cumple={enCurso ? null : pct(cv, v) <= metas.costo_variable_pct} detalle={`${fmtPct(pct(cv, v))} de las ventas · máx. ${fmtPct(metas.costo_variable_pct)}`} />
            <Kpi titulo="Costo fijo" valor={<NumeroAnimado valor={cf} formato={soles} />} cumple={enCurso ? null : cf <= metaFijo} detalle={`Tope ${soles(metaFijo)} · ${fmtPct(pct(cf, v))} de las ventas`} />
            <Kpi titulo="Resultado (después de financieros)" valor={<NumeroAnimado valor={res} formato={soles} />} detalle="EBITDA − depreciación − gastos financieros + otros ingresos" />
            <Kpi titulo="Comprobantes emitidos" valor={<NumeroAnimado valor={fac} formato={x => Math.round(x).toLocaleString('es-PE')} />} cumple={enCurso ? null : fac >= metaFac} detalle={`Meta ${metaFac.toLocaleString('es-PE')} · ticket promedio ${soles(fac ? v / fac : 0)}`} />
            <Kpi titulo="Compras a proveedores" valor={<NumeroAnimado valor={comp} formato={soles} />} detalle="Con IGV, según el registro de compras" />
            <Kpi titulo="Punto de equilibrio" valor={soles(cv < v ? cf / (1 - cv / v) : 0)} detalle="Ventas necesarias para cubrir el costo fijo con el margen variable del período" />
          </div>

          <div className="card p-4">
            <p className="font-semibold text-slate-800">Ventas y costos por mes · {anio}</p>
            <p className="text-xs text-slate-500 mb-3">Barras: costo variable + costo fijo. Línea: ventas. Línea punteada: meta de ventas.{incompletos.size ? ` * Incompleto (sin planilla registrada): ${nombresIncompletos}.` : ''}</p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={datos} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={C.grid} />
                  <XAxis dataKey="nombre" tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={{ stroke: C.grid }} />
                  <YAxis tickFormatter={miles} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} width={44} />
                  <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">EBITDA {soles(d.ebitda)} · margen {fmtPct(pct(d.ebitda, d.ventas))}</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} iconType="square" />
                  <Bar dataKey="costo_variable" name="Costo variable" stackId="c" fill={C.variable} stroke="#fff" strokeWidth={2} barSize={22} />
                  <Bar dataKey="costo_fijo" name="Costo fijo" stackId="c" fill={C.fijo} stroke="#fff" strokeWidth={2} barSize={22} radius={[4, 4, 0, 0]} />
                  <Line dataKey="ventas" name="Ventas" type="linear" stroke={C.ventas} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: '#fff', fill: C.ventas }} activeDot={{ r: 5 }} />
                  <ReferenceLine y={metas.ventas_mes} stroke={C.meta} strokeDasharray="4 4" label={{ value: `Meta ${miles(metas.ventas_mes)}`, position: 'insideTopRight', fontSize: 11, fill: C.texto }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4">
              <p className="font-semibold text-slate-800">EBITDA por mes</p>
              <p className="text-xs text-slate-500 mb-3">Ventas − costo variable − costo fijo. En rojo los meses con pérdida. Punteada: meta ({fmtPct(metas.ebitda_pct)} de la meta de ventas).</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={datos} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="nombre" tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={{ stroke: C.grid }} />
                    <YAxis tickFormatter={miles} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} width={44} />
                    <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">Margen {fmtPct(pct(d.ebitda, d.ventas))}</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                    <ReferenceLine y={0} stroke="#999" />
                    <ReferenceLine y={metaEbitdaMes} stroke={C.meta} strokeDasharray="4 4" />
                    <Bar dataKey="ebitda" name="EBITDA" barSize={22} radius={[4, 4, 0, 0]}>
                      {datos.map(d => <Cell key={d.mes} fill={d.ebitda < 0 ? C.negativo : C.ventas} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card p-4">
              <p className="font-semibold text-slate-800">Principales costos · {periodo}</p>
              <p className="text-xs text-slate-500 mb-3">Por cuenta. Naranja: variable. Aqua: fijo.</p>
              {!costos.length ? <Empty>Sin costos en el período</Empty> : (
                <div style={{ height: Math.max(180, costos.length * 30) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={costos} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }}>
                      <CartesianGrid horizontal={false} stroke={C.grid} />
                      <XAxis type="number" tickFormatter={miles} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="etiqueta" width={170} tick={{ fontSize: 10, fill: '#333' }} tickLine={false} axisLine={false} />
                      <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">{d.clave} · {d.grupo === 'VARIABLE' ? 'variable' : 'fijo'}</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                      <Bar dataKey="monto" name="Costo" barSize={14} radius={[0, 4, 4, 0]}>
                        {costos.map(d => <Cell key={d.clave} fill={d.grupo === 'VARIABLE' ? C.variable : C.fijo} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="card p-4">
            <p className="font-semibold text-slate-800">Proveedores con más compras · {periodo}</p>
            <p className="text-xs text-slate-500 mb-3">Con IGV. Incluye bancos (leasing, préstamos) porque así están en el registro de compras.</p>
            {!proveedores.length ? <Empty>Sin compras en el período</Empty> : (
              <div style={{ height: Math.max(180, proveedores.length * 30) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={proveedores} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid horizontal={false} stroke={C.grid} />
                    <XAxis type="number" tickFormatter={miles} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="nombre" width={220} tick={{ fontSize: 10, fill: '#333' }} tickLine={false} axisLine={false} />
                    <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">RUC {d.clave} · {d.documentos} documentos</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                    <Bar dataKey="monto" name="Compras" fill={C.ventas} barSize={14} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div>
            <p className="font-semibold text-slate-800 mb-2">Detalle mensual · {anio}</p>
            <Tabla filas={datos} clave={d => String(d.mes)} vacio="Sin datos"
              columnas={[
                { titulo: 'Mes', celda: d => <span className="font-medium">{d.nombre}</span> },
                { titulo: 'Ventas', celda: d => <span className="font-mono text-xs whitespace-nowrap">{soles(d.ventas)}</span>, className: 'text-right' },
                { titulo: 'Variable', celda: d => <span className="font-mono text-xs whitespace-nowrap">{soles(d.costo_variable)}</span>, className: 'text-right' },
                { titulo: 'Fijo', celda: d => <span className="font-mono text-xs whitespace-nowrap">{soles(d.costo_fijo)}</span>, className: 'text-right' },
                { titulo: 'EBITDA', celda: d => <span className={`font-mono text-xs whitespace-nowrap font-semibold ${d.ebitda < 0 ? 'text-red-600' : ''}`}>{soles(d.ebitda)}</span>, className: 'text-right' },
                { titulo: 'Margen', celda: d => <span className="font-mono text-xs">{d.ventas ? fmtPct(pct(d.ebitda, d.ventas)) : '—'}</span>, className: 'text-right' },
                { titulo: 'Deprec.', celda: d => <span className="font-mono text-xs whitespace-nowrap">{soles(d.depreciacion)}</span>, className: 'text-right' },
                { titulo: 'Financ. neto', celda: d => <span className="font-mono text-xs whitespace-nowrap">{soles(Number(d.financiero) - Number(d.otros_ingresos))}</span>, className: 'text-right' },
                { titulo: 'Resultado', celda: d => <span className={`font-mono text-xs whitespace-nowrap ${Number(d.resultado) < 0 ? 'text-red-600' : ''}`}>{soles(d.resultado)}</span>, className: 'text-right' },
                { titulo: 'Comprob.', celda: d => <span className="font-mono text-xs">{d.facturas}</span>, className: 'text-right' },
                { titulo: 'Fuente', celda: d => incompletos.has(d.mes) ? <Badge tono="ambar">Incompleto</Badge> : d.fuente ? <Badge tono={d.fuente === 'OFICIAL' ? 'verde' : 'gris'}>{d.fuente === 'OFICIAL' ? 'Libro oficial' : 'Sistema anterior'}</Badge> : <span className="text-xs text-slate-400">—</span> },
              ]} />
          </div>
        </>
      )}
    </div>
  );
}

export function Personal() {
  const hoy = new Date();
  const [desde, setDesde] = useState(`${hoy.getFullYear()}-01-01`);
  const [hasta, setHasta] = useState(hoy.toISOString().slice(0, 10));
  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['dash-personal', desde, hasta],
    queryFn: () => rpc<any[]>('dashboard_personal', { p_desde: desde, p_hasta: hasta }),
  });
  const conEtapas = filas.filter(f => Number(f.etapas_terminadas) + Number(f.etapas_rechazadas) > 0);
  const conMaterial = [...filas].filter(f => Number(f.materiales) > 0).sort((a, b) => Number(b.materiales) - Number(a.materiales)).slice(0, 10)
    .map(f => ({ ...f, materiales: Number(f.materiales), etiqueta: String(f.nombres).replace(/\s*\(\d+\)$/, '') }));
  const totalEtapas = conEtapas.reduce((a, f) => a + Number(f.etapas_terminadas), 0);
  const totalRech = conEtapas.reduce((a, f) => a + Number(f.etapas_rechazadas), 0);
  const fichas = filas.filter(f => f.area !== 'SIN FICHA');
  const planta = fichas.filter(f => f.area === 'PLANTA').length;

  if (error) return <Empty>{(error as Error).message}</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Desde"><input className="input" type="date" value={desde} onChange={e => setDesde(e.target.value)} /></Field>
        <Field label="Hasta"><input className="input" type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></Field>
        <p className="text-xs text-slate-500 pb-2 ml-auto max-w-md">
          Producción y calidad salen de las etapas que se registran en cada orden (Órdenes → Producción). Materiales: vales de salida del almacén.
        </p>
      </div>
      {isLoading ? <div className="card h-40 animate-pulse bg-surface-800" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi titulo="Personal activo" valor={String(fichas.length)} detalle={`${planta} en planta · ${fichas.length - planta} administración y ventas`} />
            <Kpi titulo="Etapas terminadas" valor={totalEtapas.toLocaleString('es-PE')} detalle={conEtapas.length ? `${conEtapas.length} técnicos con producción` : 'Aún sin etapas registradas'} />
            <Kpi titulo="Calidad (aprobadas a la primera)" valor={totalEtapas + totalRech ? fmtPct(pct(totalEtapas, totalEtapas + totalRech)) : '—'} detalle={`${totalRech} rechazadas en control de calidad`} />
            <Kpi titulo="Materiales retirados" valor={soles(filas.reduce((a, f) => a + Number(f.materiales), 0))} detalle={`${filas.reduce((a, f) => a + Number(f.vales), 0)} vales de salida`} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4">
              <p className="font-semibold text-slate-800">Etapas terminadas por técnico</p>
              <p className="text-xs text-slate-500 mb-3">Se llena a medida que se mueven las órdenes por producción.</p>
              {!conEtapas.length ? <Empty>Todavía no hay etapas de producción registradas en el período</Empty> : (
                <div style={{ height: Math.max(180, conEtapas.slice(0, 12).length * 30) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={conEtapas.slice(0, 12).map(f => ({ ...f, t: Number(f.etapas_terminadas), r: Number(f.etapas_rechazadas) }))} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }}>
                      <CartesianGrid horizontal={false} stroke={C.grid} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="nombres" width={170} tick={{ fontSize: 10, fill: '#333' }} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} iconType="square" />
                      <Bar dataKey="t" name="Terminadas" stackId="e" fill={C.ventas} stroke="#fff" strokeWidth={2} barSize={14} />
                      <Bar dataKey="r" name="Rechazadas" stackId="e" fill={C.variable} stroke="#fff" strokeWidth={2} barSize={14} radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="card p-4">
              <p className="font-semibold text-slate-800">Materiales retirados del almacén</p>
              <p className="text-xs text-slate-500 mb-3">A costo promedio. Los del sistema anterior figuran con su DNI.</p>
              {!conMaterial.length ? <Empty>Sin vales de salida en el período</Empty> : (
                <div style={{ height: Math.max(180, conMaterial.length * 30) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={conMaterial} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }}>
                      <CartesianGrid horizontal={false} stroke={C.grid} />
                      <XAxis type="number" tickFormatter={miles} tick={{ fontSize: 11, fill: C.texto }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="etiqueta" width={170} tick={{ fontSize: 10, fill: '#333' }} tickLine={false} axisLine={false} />
                      <Tooltip content={<TooltipSoles extra={(d: any) => d && <p className="text-slate-500 mt-1">{d.vales} vales</p>} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                      <Bar dataKey="materiales" name="Materiales" fill={C.ventas} barSize={14} radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <Tabla filas={filas} clave={(f: any) => f.empleado_id ?? f.nombres} vacio="Sin personal"
            columnas={[
              { titulo: 'Trabajador', celda: (f: any) => <span className={f.area === 'SIN FICHA' ? 'text-slate-500' : 'font-medium'}>{f.nombres}</span> },
              { titulo: 'Área / cargo', celda: (f: any) => <span className="text-xs">{f.area === 'SIN FICHA' ? <Badge>Sin ficha</Badge> : `${f.area ?? '—'} · ${f.cargo ?? ''}`}</span> },
              { titulo: 'Terminadas', celda: (f: any) => <span className="font-mono">{f.etapas_terminadas}</span>, className: 'text-right' },
              { titulo: 'Rechazadas', celda: (f: any) => <span className="font-mono">{f.etapas_rechazadas}</span>, className: 'text-right' },
              { titulo: 'Calidad', celda: (f: any) => { const t = Number(f.etapas_terminadas) + Number(f.etapas_rechazadas); return <span className="font-mono text-xs">{t ? fmtPct(pct(Number(f.etapas_terminadas), t)) : '—'}</span>; }, className: 'text-right' },
              { titulo: 'O.T.', celda: (f: any) => <span className="font-mono">{f.ots}</span>, className: 'text-right' },
              { titulo: 'Horas / etapa', celda: (f: any) => <span className="font-mono text-xs">{Number(f.horas_promedio) ? Number(f.horas_promedio).toFixed(1) : '—'}</span>, className: 'text-right' },
              { titulo: 'Materiales', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{Number(f.materiales) ? soles(f.materiales, 2) : '—'}</span>, className: 'text-right' },
            ]} />
        </>
      )}
    </div>
  );
}

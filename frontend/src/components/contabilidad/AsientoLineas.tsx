import React, { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { rpc } from '@/lib/db';
import { Autocompletar, BuscadorCuenta, BuscadorTercero, NombreCuenta, type ClaseCuenta, type Cuenta } from '@/components/ui/Buscador';

export interface LineaAsiento {
  lado: 'D' | 'H'; cuenta: string; importe: string; glosa?: string;
  tercero_doc?: string; tercero_nombre?: string; doc_tipo?: string; doc_serie?: string; doc_numero?: string; saldo?: number | null;
}
export const lineaVacia = (lado: 'D' | 'H' = 'D'): LineaAsiento => ({ lado, cuenta: '', importe: '' });
export const f2 = (v: any) => Number(v || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const totales = (ls: LineaAsiento[]) => {
  const s = (l: 'D' | 'H') => r2(ls.filter(x => x.lado === l).reduce((a, x) => a + (Number(x.importe) || 0), 0));
  const debe = s('D'), haber = s('H');
  return { debe, haber, dif: r2(debe - haber) };
};
export const TIPOS_DOC: [string, string][] = [['01', '01 Factura'], ['02', '02 Recibo por honorarios'], ['03', '03 Boleta'], ['07', '07 Nota de crédito'], ['08', '08 Nota de débito'], ['12', '12 Ticket'], ['14', '14 Recibo de servicios'], ['00', '00 Otros']];

interface Doc { cuenta: string; tercero_doc: string; tercero_nombre: string | null; doc_tipo: string; serie: string; numero: string; fecha: string; saldo: number }

/** Líneas Debe/Haber editables. Con `conTercero` agrega RUC/DNI y documento con su saldo. */
export function AsientoLineas({ lineas, onChange, anio, conTercero, activa, onActiva }: {
  lineas: LineaAsiento[]; onChange: (l: LineaAsiento[]) => void; anio: number; conTercero?: boolean; activa: number; onActiva: (i: number) => void;
}) {
  const set = (i: number, c: Partial<LineaAsiento>) => onChange(lineas.map((l, j) => (j === i ? { ...l, ...c } : l)));
  const t = totales(lineas);
  return (
    <div>
      {lineas.map((l, i) => (
        <div key={i} className={clsx('rounded-lg border p-2 mb-2', activa === i ? 'border-brand-500/50 bg-brand-500/5' : 'border-surface-700')} onFocus={() => onActiva(i)}>
          <div className="grid grid-cols-12 gap-2 items-start">
            <select className="select col-span-5 sm:col-span-2 text-xs" value={l.lado} aria-label="Debe o Haber" onChange={e => set(i, { lado: e.target.value as 'D' | 'H' })}><option value="D">Debe</option><option value="H">Haber</option></select>
            <div className="col-span-12 sm:col-span-6 order-3 sm:order-none">
              <BuscadorCuenta valor={l.cuenta} anio={anio} ariaLabel="Cuenta" onTexto={v => set(i, { cuenta: v })} onElegir={c => set(i, { cuenta: c.codigo })} />
              <NombreCuenta codigo={l.cuenta} anio={anio} />
            </div>
            <input className="input col-span-5 sm:col-span-3 text-right font-mono" type="number" step="0.01" min="0" placeholder="Importe" aria-label="Importe" value={l.importe} onChange={e => set(i, { importe: e.target.value })} />
            <button type="button" className="col-span-2 sm:col-span-1 min-h-[40px] flex items-center justify-center text-red-500 disabled:opacity-30" disabled={lineas.length <= 2} onClick={() => onChange(lineas.filter((_, j) => j !== i))} aria-label="Quitar línea"><Trash2 size={15} /></button>
          </div>
          {conTercero && (
            <div className="grid grid-cols-12 gap-2 mt-2 items-start">
              <div className="col-span-12 sm:col-span-5">
                <BuscadorTercero valor={l.tercero_doc ?? ''} placeholder="RUC / DNI o nombre" ariaLabel="RUC o DNI" onTexto={v => set(i, { tercero_doc: v, tercero_nombre: '' })} onElegir={x => set(i, { tercero_doc: x.doc, tercero_nombre: x.nombre })} />
                {l.tercero_nombre && <span className="block text-[11px] text-slate-500 truncate">{l.tercero_nombre}</span>}
              </div>
              <select className="select col-span-4 sm:col-span-2 text-xs" value={l.doc_tipo ?? ''} aria-label="Tipo de documento" onChange={e => set(i, { doc_tipo: e.target.value })}><option value="">Doc.</option>{TIPOS_DOC.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input className="input col-span-3 sm:col-span-2 text-xs font-mono uppercase" placeholder="Serie" aria-label="Serie" value={l.doc_serie ?? ''} onChange={e => set(i, { doc_serie: e.target.value.toUpperCase() })} />
              <div className="col-span-5 sm:col-span-3">
                <Autocompletar<Doc> valor={l.doc_numero ?? ''} onTexto={v => set(i, { doc_numero: v, saldo: null })} placeholder="Número" ariaLabel="Número de documento" min={l.tercero_nombre ? 0 : 3}
                  clave={['documentos', l.tercero_nombre ? l.tercero_doc : '']} buscar={x => rpc<Doc[]>('buscar_documentos', { p_doc: l.tercero_nombre ? l.tercero_doc : null, p_texto: x })}
                  id={d => `${d.cuenta}|${d.tercero_doc}|${d.doc_tipo}|${d.serie}|${d.numero}`} vacio="Sin documentos con saldo"
                  fila={d => <span className="flex justify-between gap-3"><span className="font-mono text-xs">{d.doc_tipo} {d.serie}-{d.numero}<span className="block text-slate-500">{d.cuenta}</span></span><span className="font-mono text-xs whitespace-nowrap">Saldo {f2(Math.abs(d.saldo))}</span></span>}
                  onElegir={d => set(i, { doc_tipo: d.doc_tipo, doc_serie: d.serie ?? '', doc_numero: d.numero, saldo: Number(d.saldo), cuenta: l.cuenta || d.cuenta, tercero_doc: d.tercero_doc ?? l.tercero_doc,
                    tercero_nombre: d.tercero_nombre ?? l.tercero_nombre, lado: l.importe ? l.lado : d.saldo > 0 ? 'H' : 'D', importe: l.importe || String(Math.abs(Number(d.saldo))) })} />
                {l.saldo != null && <span className="block text-[11px] text-slate-500">Saldo {f2(Math.abs(l.saldo))}</span>}
              </div>
            </div>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="btn-secondary text-xs gap-1" onClick={() => { onChange([...lineas, { ...lineaVacia(t.dif > 0 ? 'H' : 'D'), importe: t.dif ? String(Math.abs(t.dif)) : '' }]); onActiva(lineas.length); }}><Plus size={14} /> Agregar</button>
        <TotalesAsiento lineas={lineas} />
      </div>
    </div>
  );
}

export function TotalesAsiento({ lineas }: { lineas: LineaAsiento[] }) {
  const t = totales(lineas);
  return (
    <dl className="grid grid-cols-3 gap-3 text-sm text-right" aria-live="polite">
      <div><dt className="label mb-0">Debe</dt><dd className="font-mono font-semibold">{f2(t.debe)}</dd></div>
      <div><dt className="label mb-0">Haber</dt><dd className="font-mono font-semibold">{f2(t.haber)}</dd></div>
      <div><dt className="label mb-0">Diferencia</dt><dd className={clsx('font-mono font-semibold', t.dif ? 'text-red-600' : 'text-green-700')}>{f2(t.dif)}</dd></div>
    </dl>
  );
}

/** Panel lateral con el plan de cuentas: al tocar una, va a la línea activa. */
export function PanelCuentas({ anio, clase, onElegir }: { anio: number; clase?: ClaseCuenta; onElegir: (c: Cuenta) => void }) {
  const [t, setT] = useState(''); const [q, setQ] = useState('');
  const [solo, setSolo] = useState(!!clase);
  React.useEffect(() => { const x = setTimeout(() => setQ(t.trim()), 250); return () => clearTimeout(x); }, [t]);
  const { data = [], isFetching } = useQuery({ queryKey: ['panel-cuentas', anio, solo ? clase : '', q], staleTime: 60_000,
    queryFn: () => rpc<Cuenta[]>('buscar_cuentas', { p_anio: anio, p_texto: q, p_clase: solo ? clase : null, p_limite: 100 }) });
  return (
    <div className="rounded-xl border border-surface-700 p-3 flex flex-col min-h-0">
      <p className="label">Plan de cuentas</p>
      <div className="relative mb-2"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-8" value={t} onChange={e => setT(e.target.value)} placeholder="Buscar cuenta" aria-label="Buscar en el plan de cuentas" /></div>
      {clase && <label className="flex items-center gap-2 text-xs mb-2 min-h-[28px]"><input type="checkbox" checked={!solo} onChange={e => setSolo(!e.target.checked)} /> Ver todo el plan</label>}
      <ul className="overflow-y-auto max-h-72 lg:max-h-[420px] text-xs divide-y divide-surface-750">
        {data.map(c => <li key={c.codigo}><button type="button" className="w-full text-left px-2 py-2 hover:bg-surface-800" onClick={() => onElegir(c)}><span className="font-mono font-semibold">{c.codigo}</span><span className="block text-slate-600">{c.nombre}</span></button></li>)}
        {!data.length && <li className="px-2 py-3 text-slate-500">{isFetching ? 'Buscando…' : 'Ninguna cuenta coincide'}</li>}
      </ul>
    </div>
  );
}

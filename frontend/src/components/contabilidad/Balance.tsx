import { Cargando } from '@/components/ui/Cargando';
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '@/lib/db';
import { Badge, Empty, Field, Tabs } from '@/components/ui/kit';
import { MESES, SelectorNivel, TablaReporte, f2, num, r2, type Col } from '@/components/contabilidad/TablaReporte';

interface Fila { cuenta: string; nombre: string; inicial: number; debe: number; haber: number }
type Vista = 'comprobacion' | 'hoja' | 'situacion' | 'resultados';
const final = (f: Fila) => r2(num(f.inicial) + num(f.debe) - num(f.haber));
const pos = (v: number) => (v > 0 ? v : 0), neg = (v: number) => (v < 0 ? -v : 0);
const c2 = (f: Fila) => f.cuenta.replace(/\D/g, '').slice(0, 2);
// Por naturaleza: clases 6 y 7 sin el costo de ventas (69) ni la contrapartida de los destinos (79). Por función: 69, clase 9 y los ingresos.
const naturaleza = (c: string) => (/^[67]/.test(c) && !['69', '79'].includes(c)) || ['87', '88'].includes(c);
const funcion = (c: string) => c === '69' || /^9/.test(c) || (/^7/.test(c) && !['71', '72', '79'].includes(c)) || ['87', '88'].includes(c);

type Renglon = { t: string; v: number; nivel: 'grupo' | 'cuenta' | 'total'; cuenta?: string };
/** Renglones de un grupo de cuentas, con su subtotal. signo −1 = saldo acreedor en positivo. */
const grupo = (t: string, filas: Fila[], signo: 1 | -1): { r: Renglon[]; total: number } => {
  const xs = filas.filter(f => final(f)), total = r2(xs.reduce((a, f) => a + final(f), 0) * signo);
  return { total, r: xs.length ? [{ t, v: total, nivel: 'grupo' }, ...xs.map(f => ({ t: f.nombre, cuenta: f.cuenta, v: r2(final(f) * signo), nivel: 'cuenta' as const }))] : [] };
};
const tot = (t: string, v: number): Renglon => ({ t, v: r2(v), nivel: 'total' });

function Estado({ titulo, archivo, lados }: { titulo: string; archivo: string; lados: { t: string; r: Renglon[] }[] }) {
  const filas = lados.flatMap(l => [...(lados.length > 1 ? [{ t: l.t, v: null as any, nivel: 'grupo' as const }] : []), ...l.r]);
  const [excel, setExcel] = useState(false);
  return (
    <>
      <div className="flex mb-2"><button className="btn-secondary ml-auto" onClick={() => setExcel(x => !x)}>{excel ? 'Ver como estado financiero' : 'Ver como tabla y Excel'}</button></div>
      {excel ? <TablaReporte titulo={titulo} archivo={archivo} filas={filas} clave={(_, i) => String(i)} sinTotales
        cols={[{ t: 'Cuenta', v: f => (f as Renglon).cuenta ?? '', mono: true, ancho: 13 }, { t: 'Concepto', v: f => f.t, ancho: 52 }, { t: 'Importe S/', v: f => f.v, num: true }]} /> : (
        <div className={`grid gap-4 items-start ${lados.length > 1 ? 'lg:grid-cols-2' : ''}`}>
          {lados.map(l => (
            <div key={l.t} className="card p-4 overflow-x-auto"><p className="font-semibold text-slate-800 mb-2">{l.t}</p>
              <table className="w-full text-sm"><tbody>{l.r.map((x, i) => (
                <tr key={i} className={x.nivel === 'cuenta' ? 'text-slate-700' : x.nivel === 'grupo' ? 'font-semibold border-t border-surface-700' : 'font-bold border-t-2 border-surface-600 text-slate-900'}>
                  <td className={`py-1.5 pr-2 ${x.nivel === 'cuenta' ? 'pl-3 text-xs' : ''}`}>{x.cuenta && <span className="font-mono text-slate-500 mr-2">{x.cuenta}</span>}{x.t}</td>
                  <td className={`text-right font-mono whitespace-nowrap ${x.nivel === 'cuenta' ? 'text-xs' : ''} ${x.v < 0 ? 'text-red-600' : ''}`}>{x.v < 0 ? `(${f2(-x.v)})` : f2(x.v)}</td></tr>))}</tbody></table></div>))}
        </div>)}
    </>
  );
}

export default function Balance({ anio, mes }: { anio: number; mes: number }) {
  const [desde, setDesde] = useState(1), [hasta, setHasta] = useState(mes), [nivel, setNivel] = useState(1);
  const [vista, setVista] = useState<Vista>('comprobacion');
  const { data = [], isLoading, error } = useQuery({ queryKey: ['balance', anio, desde, hasta, nivel], enabled: hasta >= desde,
    queryFn: () => rpc<Fila[]>('conta_balance', { p_anio: anio, p_desde: desde, p_hasta: hasta, p_nivel: nivel }) });
  const t = useMemo(() => {
    const s = (fn: (f: Fila) => number, si: (c: string) => boolean = () => true) => r2(data.filter(f => si(c2(f))).reduce((a, f) => a + fn(f), 0));
    return { debe: s(f => num(f.debe)), haber: s(f => num(f.haber)), final: s(final), nat: -s(final, naturaleza), fun: -s(final, funcion), destinos: s(final, c => /^9/.test(c)), abonos: -s(final, c => c === '79') };
  }, [data]);
  const cuadra = Math.abs(t.debe - t.haber) < 0.01 && Math.abs(t.final) < 0.01;
  const periodo = desde === hasta ? `${MESES[hasta - 1]} ${anio}` : `${MESES[desde - 1]} a ${MESES[hasta - 1].toLowerCase()} ${anio}`;
  const base: Col<Fila>[] = [{ t: 'Cuenta', v: f => f.cuenta, mono: true, ancho: 13 }, { t: 'Nombre', v: f => f.nombre, ancho: 44 },
    { t: 'Inicial deudor', v: f => pos(num(f.inicial)), num: true, total: true }, { t: 'Inicial acreedor', v: f => neg(num(f.inicial)), num: true, total: true },
    { t: 'Debe', v: f => num(f.debe), num: true, total: true }, { t: 'Haber', v: f => num(f.haber), num: true, total: true },
    { t: 'Saldo deudor', v: f => pos(final(f)), num: true, total: true }, { t: 'Saldo acreedor', v: f => neg(final(f)), num: true, total: true }];
  const si = (fn: (c: string) => boolean, lado: (v: number) => number) => (f: Fila) => (fn(c2(f)) ? lado(final(f)) : 0);
  const hoja: Col<Fila>[] = [...base,
    { t: 'Activo', v: si(c => /^[1-5]/.test(c), pos), num: true, total: true }, { t: 'Pasivo y patrim.', v: si(c => /^[1-5]/.test(c), neg), num: true, total: true },
    { t: 'Pérdida (nat.)', v: si(naturaleza, pos), num: true, total: true }, { t: 'Ganancia (nat.)', v: si(naturaleza, neg), num: true, total: true },
    { t: 'Pérdida (func.)', v: si(funcion, pos), num: true, total: true }, { t: 'Ganancia (func.)', v: si(funcion, neg), num: true, total: true }];

  const de = (fn: (c: string) => boolean) => data.filter(f => fn(c2(f)));
  const en = (...xs: string[]) => (c: string) => xs.includes(c);
  const situacion = () => {
    const ac = grupo('Activo corriente', de(c => /^[12]/.test(c)), 1), an = grupo('Activo no corriente', de(c => /^3/.test(c)), 1), pa = grupo('Pasivo', de(c => /^4/.test(c)), -1), pt = grupo('Patrimonio', de(c => /^5/.test(c)), -1);
    const res = -r2(de(c => /^[6-9]/.test(c)).reduce((a, f) => a + final(f), 0));
    return [{ t: 'Activo', r: [...ac.r, ...an.r, tot('Total activo', ac.total + an.total)] },
      { t: 'Pasivo y patrimonio', r: [...pa.r, ...pt.r, tot('Resultado del período', res), tot('Total pasivo y patrimonio', pa.total + pt.total + res)] }];
  };
  const resultados = () => {
    const v = grupo('Ventas', de(en('70', '74')), -1), cv = grupo('Costo de ventas y de operación', de(en('69', '90', '91', '92', '93')), -1), ad = grupo('Gastos de administración', de(en('94')), -1), ve = grupo('Gastos de ventas', de(en('95')), -1);
    const ot = grupo('Otros ingresos', de(en('73', '75', '76', '78')), -1), og = grupo('Otros gastos', de(en('96', '98', '99')), -1), fi = grupo('Ingresos financieros', de(en('77')), -1), gf = grupo('Gastos financieros', de(en('97')), -1), im = grupo('Participación e impuesto a la renta', de(en('87', '88')), -1);
    const bruta = v.total + cv.total, oper = bruta + ad.total + ve.total + ot.total + og.total, antes = oper + fi.total + gf.total;
    const ing = grupo('Ingresos', de(c => /^7/.test(c) && c !== '79'), -1), gas = grupo('Gastos', de(c => /^6/.test(c) && c !== '69'), -1);
    return [{ t: 'Por función', r: [...v.r, ...cv.r, tot('Resultado bruto', bruta), ...ad.r, ...ve.r, ...ot.r, ...og.r, tot('Resultado de operación', oper), ...fi.r, ...gf.r, tot('Resultado antes de impuestos', antes), ...im.r, tot('Resultado del período', antes + im.total)] },
      { t: 'Por naturaleza', r: [...ing.r, ...gas.r, tot('Resultado antes de impuestos', ing.total + gas.total), ...im.r, tot('Resultado del período', ing.total + gas.total + im.total)] }];
  };
  const sel = (v: number, set: (x: number) => void) => <select className="select" value={v} onChange={e => set(Number(e.target.value))}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>;
  return (
    <>
      <Tabs value={vista} onChange={setVista} opciones={[{ id: 'comprobacion', label: 'Balance de comprobación' }, { id: 'hoja', label: 'Hoja de trabajo' }, { id: 'situacion', label: 'Situación financiera' }, { id: 'resultados', label: 'Estado de resultados' }]} />
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-3 mb-3 items-end">
        <Field label="Desde">{sel(desde, setDesde)}</Field><Field label="Hasta">{sel(hasta, setHasta)}</Field>
        <Field label="Nivel de cuenta" className="col-span-2"><SelectorNivel valor={nivel} onChange={setNivel} /></Field>
        {!isLoading && data.length > 0 && <span className="pb-2.5 flex flex-wrap gap-2"><Badge tono={cuadra ? 'verde' : 'rojo'}>{cuadra ? 'Cuadrado' : `No cuadra por ${f2(Math.abs(t.debe - t.haber) || Math.abs(t.final))}`}</Badge>
          <Badge tono={t.nat >= 0 ? 'azul' : 'ambar'}>{t.nat >= 0 ? 'Utilidad' : 'Pérdida'} {f2(Math.abs(t.nat))}</Badge></span>}
      </div>
      {hasta < desde ? <Empty>El mes final es anterior al inicial</Empty> : error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : !data.length ? <Empty>Sin asientos en el período</Empty> : (
        <>
          {Math.abs(t.destinos - t.abonos) > 0.01 && <p className="rounded-lg border border-amber-300 bg-amber-50 text-amber-800 p-3 text-sm mb-3">La clase 9 suma {f2(t.destinos)} y la cuenta 79 suma {f2(t.abonos)}: hay {f2(Math.abs(t.destinos - t.abonos))} sin su destino. Por eso el resultado por función y por naturaleza no coinciden.</p>}
          {vista === 'comprobacion' && <TablaReporte titulo={`Balance de comprobación · ${periodo}`} archivo={`Balance de comprobacion ${anio} ${desde}-${hasta}`} filas={data} clave={f => f.cuenta} cols={base} />}
          {vista === 'hoja' && <TablaReporte titulo={`Hoja de trabajo · ${periodo}`} archivo={`Hoja de trabajo ${anio} ${desde}-${hasta}`} filas={data} clave={f => f.cuenta} cols={hoja}
            extra={<span>Resultado por naturaleza <b className="font-mono">{f2(t.nat)}</b> · por función <b className="font-mono">{f2(t.fun)}</b></span>} />}
          {vista === 'situacion' && <><p className="text-sm text-slate-600 mb-2">Al cierre de {MESES[hasta - 1].toLowerCase()} {anio}, en soles.</p><Estado titulo={`Estado de situación financiera · ${MESES[hasta - 1]} ${anio}`} archivo={`Situacion financiera ${anio}-${hasta}`} lados={situacion()} /></>}
          {vista === 'resultados' && <><p className="text-sm text-slate-600 mb-2">Acumulado de enero a {MESES[hasta - 1].toLowerCase()} {anio}, en soles sin IGV.</p><Estado titulo={`Estado de resultados · enero a ${MESES[hasta - 1].toLowerCase()} ${anio}`} archivo={`Estado de resultados ${anio}-${hasta}`} lados={resultados()} /></>}
        </>
      )}
      <p className="text-xs text-slate-500 mt-3">El saldo inicial es la apertura del año más los meses anteriores al rango. Los niveles siguen la estructura del plan de cuentas (99.9.9.999), la misma de los libros PLE.</p>
    </>
  );
}

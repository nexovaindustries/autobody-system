import { Cargando } from '@/components/ui/Cargando';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calculator } from 'lucide-react';
import { rpc, dinero, fecha, hoyLima } from '@/lib/db';
import { Badge, Empty, Field } from '@/components/ui/kit';
import { Arqueo, CAJAS, monedaDe, type Caja } from '@/components/caja/LibroCaja';
import { TablaReporte } from '@/components/contabilidad/TablaReporte';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const n = (v: any) => Number(v) || 0;
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
interface Res { caja: Caja; inicial: number; cobranzas: number; otros_ingresos: number; gastos: number; entregas: number; transferencias: number; sin_comprobante: number; por_rendir: number; arqueo: { fecha: string; contado: number; saldo_sistema: number; diferencia: number; cuadrado: boolean } | null }
const CLASE: Record<string, string> = { COBRO: 'Cobranza', MOVIMIENTO: 'Movimiento', TRANSFERENCIA: 'Entre cajas', ENTREGA: 'Entrega a rendir', DEVOLUCION: 'Devolución', REEMBOLSO: 'Reembolso', RENDICION: 'Gasto rendido' };
const RENGLONES: [string, (x: Res) => number][] = [['Saldo inicial', x => n(x.inicial)], ['Cobranzas', x => n(x.cobranzas)], ['Otros ingresos', x => n(x.otros_ingresos)], ['Gastos', x => -n(x.gastos)], ['Entregas a rendir', x => -n(x.entregas)], ['Entre cajas', x => n(x.transferencias)]];

/** Arqueo general: todas las cajas en una sola vista, con sus ingresos, gastos, rendiciones y último conteo. */
export default function MovimientoCaja() {
  const rol = useAuthStore(s => s.user?.role);
  const [f, setF] = useState({ desde: `${hoyLima().slice(0, 8)}01`, hasta: hoyLima(), caja: '', solo: '' }), [arqueo, setArqueo] = useState<Caja | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ['caja', 'resumen', f.desde, f.hasta], enabled: !!f.desde && !!f.hasta, queryFn: () => rpc<{ cajas: Res[]; movimientos: any[] }>('caja_resumen', { p_desde: f.desde, p_hasta: f.hasta }) });
  const cajas = data?.cajas ?? [], saldo = (x: Res) => r2(RENGLONES.reduce((a, [, v]) => a + v(x), 0));
  const filas = (data?.movimientos ?? []).filter(m => (!f.caja || m.caja === f.caja) && (!f.solo || (f.solo === 'SIN' ? m.sin_comprobante : f.solo === 'I' ? n(m.ingreso) > 0 : f.solo === 'E' ? n(m.egreso) > 0 : ['ENTREGA', 'RENDICION', 'DEVOLUCION', 'REEMBOLSO'].includes(m.clase))));
  const edita = (c: Caja) => puede(rol, c === 'CHICA' ? ['CONTABILIDAD'] : ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA']);
  const enSoles = (m: any, k: string) => (monedaDe(m.caja) === 'PEN' ? n(m[k]) : 0), enUsd = (m: any, k: string) => (monedaDe(m.caja) === 'USD' ? n(m[k]) : 0);
  return (
    <>
      <div className="flex flex-wrap gap-2 items-end mb-4"><Field label="Desde"><input type="date" className="input" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></Field><Field label="Hasta"><input type="date" className="input" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></Field></div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <Cargando /> : <>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 mb-5">{cajas.map(x => { const mon = monedaDe(x.caja), a = x.arqueo; return (
          <section key={x.caja} className="card p-4 text-sm">
            <div className="flex items-start justify-between gap-2 mb-2"><h2 className="font-semibold text-slate-800">{CAJAS[x.caja]}</h2>
              {!a ? <Badge>Sin arqueo</Badge> : <Badge tono={a.cuadrado ? 'verde' : 'rojo'}>{a.cuadrado ? `Cuadrada al ${fecha(a.fecha)}` : `Diferencia ${dinero(a.diferencia, mon)}`}</Badge>}</div>
            <dl className="grid grid-cols-2 gap-y-1">{RENGLONES.map(([t, v]) => <React.Fragment key={t}><dt className="text-slate-600">{t}</dt><dd className={`text-right font-mono ${v(x) < 0 ? 'text-red-600' : ''}`}>{dinero(v(x), mon)}</dd></React.Fragment>)}
              <dt className="font-semibold border-t border-surface-700 pt-1">Saldo del sistema</dt><dd className="text-right font-mono font-bold border-t border-surface-700 pt-1">{dinero(saldo(x), mon)}</dd>
              {a && <><dt className="text-slate-600">Contado el {fecha(a.fecha)}</dt><dd className="text-right font-mono">{dinero(a.contado, mon)}</dd></>}</dl>
            {n(x.por_rendir) > 0 && <p className="text-xs text-amber-700 mt-2">Falta rendir {dinero(x.por_rendir)}</p>}
            {n(x.sin_comprobante) > 0 && <p className="text-xs text-amber-700 mt-2">{dinero(x.sin_comprobante, mon)} de ingresos todavía sin comprobante emitido</p>}
            <button className="btn-secondary gap-1 mt-3 w-full" onClick={() => setArqueo(x.caja)}><Calculator size={15} /> Arqueo</button>
          </section>); })}</div>
        <div className="flex flex-wrap gap-2 mb-2"><select className="select w-auto" aria-label="Caja" value={f.caja} onChange={e => setF({ ...f, caja: e.target.value })}><option value="">Todas las cajas</option>{cajas.map(x => <option key={x.caja} value={x.caja}>{CAJAS[x.caja]}</option>)}</select>
          <select className="select w-auto" aria-label="Movimientos" value={f.solo} onChange={e => setF({ ...f, solo: e.target.value })}><option value="">Todos los movimientos</option><option value="I">Solo ingresos</option><option value="E">Solo gastos y salidas</option><option value="R">Solo rendiciones</option><option value="SIN">Ingresos sin comprobante</option></select></div>
        <TablaReporte titulo={`Movimiento de caja del ${fecha(f.desde)} al ${fecha(f.hasta)}`} archivo={`Movimiento de caja ${f.desde} a ${f.hasta}`} filas={filas} clave={m => `${m.clase}-${m.id}`} vacio="Sin movimientos en el rango"
          cols={[{ t: 'Fecha', v: m => fecha(m.fecha), mono: true, ancho: 11 }, { t: 'Caja', v: m => CAJAS[m.caja as Caja], ancho: 20 }, { t: 'Tipo', v: m => CLASE[m.clase] ?? m.clase, ancho: 16, ver: m => <>{CLASE[m.clase] ?? m.clase}{m.sin_comprobante && <> <Badge tono="ambar">Sin comprobante</Badge></>}</> },
            { t: 'Documento', v: m => [m.serie, m.numero].filter(Boolean).join('-'), mono: true, ancho: 15 }, { t: 'Persona', v: m => m.persona ?? '', ancho: 28 }, { t: 'Placa', v: m => m.placa ?? '', mono: true, ancho: 10 }, { t: 'Descripción', v: m => m.descripcion, ancho: 38 },
            { t: 'Ingreso S/', v: m => enSoles(m, 'ingreso'), num: true, total: true }, { t: 'Egreso S/', v: m => enSoles(m, 'egreso'), num: true, total: true }, { t: 'Ingreso US$', v: m => enUsd(m, 'ingreso'), num: true, total: true }, { t: 'Egreso US$', v: m => enUsd(m, 'egreso'), num: true, total: true }, { t: 'Gasto rendido', v: m => n(m.rendido), num: true, total: true }]} />
        <p className="text-xs text-slate-500 mt-2">El gasto rendido no vuelve a salir de la caja: ya salió cuando se entregó el dinero.</p>
      </>}
      {arqueo && <Arqueo caja={arqueo} edita={edita(arqueo)} onClose={() => setArqueo(null)} />}
    </>
  );
}

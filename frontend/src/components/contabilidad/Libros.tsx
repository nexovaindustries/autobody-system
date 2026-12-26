import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc, hoyLima } from '@/lib/db';
import { Badge, Field, Modal } from '@/components/ui/kit';
import { BuscadorCuenta } from '@/components/ui/Buscador';
import { MESES, TablaReporte, dma, f2, num, r2, type Col } from '@/components/contabilidad/TablaReporte';

/** El texto de un filtro, medio segundo después de dejar de escribir. */
export function useEspera(v: string, ms = 400) {
  const [x, setX] = useState(v.trim());
  useEffect(() => { const t = setTimeout(() => setX(v.trim()), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}
const Mes = ({ v, onChange }: { v: number; onChange: (m: number) => void }) => <select className="select" value={v} onChange={e => onChange(Number(e.target.value))}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>;
const filtros = 'grid grid-cols-2 lg:flex lg:flex-wrap gap-3 mb-3 items-end';

/** Mayor analítico de una cuenta o grupo de cuentas, con o sin separar por RUC, y el detalle con saldo corrido. */
export function Analitico({ anio, mes }: { anio: number; mes: number }) {
  const [f, setF] = useState({ cuenta: '10', ruc: '', desde: mes, hasta: mes, porRuc: false });
  const cuenta = useEspera(f.cuenta), ruc = useEspera(f.ruc);
  const [det, setDet] = useState<any | null>(null);
  const args = { p_anio: anio, p_desde: f.desde, p_hasta: f.hasta, p_cuenta: cuenta || null, p_por_ruc: f.porRuc, p_ruc: ruc || null };
  const listo = f.hasta >= f.desde;
  const { data, isFetching, error } = useQuery({ queryKey: ['analitico', args], enabled: listo, queryFn: () => rpc<any>('conta_analitico', { ...args, p_detalle: false }) });
  // El detalle respeta el filtro de RUC aunque el resumen no esté separado
  const d = useQuery({ queryKey: ['analitico-detalle', args, det?.cuenta, det?.ruc, det?.todo], enabled: !!det, queryFn: async () => {
    const r = await rpc<any>('conta_analitico', { ...args, p_cuenta: det.todo ? args.p_cuenta : det.cuenta, p_ruc: det.ruc || args.p_ruc, p_detalle: true });
    return det.todo ? r : { ...r, detalle: r.detalle.filter((x: any) => x.cuenta === det.cuenta && x.rr === det.ruc) };
  } });
  const cols: Col<any>[] = [{ t: 'Cuenta', v: x => x.cuenta, mono: true, ancho: 13 }, { t: 'Nombre de la cuenta', v: x => x.nombre, ancho: 38 },
    ...(f.porRuc ? [{ t: 'RUC', v: (x: any) => x.ruc, mono: true, ancho: 13 }, { t: 'Razón social', v: (x: any) => x.razon ?? (x.ruc ? '' : 'Sin RUC'), ancho: 38 }] : []),
    { t: 'Saldo inicial', v: x => x.inicial, num: true, total: true }, { t: 'Debe', v: x => x.debe, num: true, total: true }, { t: 'Haber', v: x => x.haber, num: true, total: true }, { t: 'Saldo final', v: x => x.saldo, num: true, total: true }, { t: 'Saldo US$', v: x => x.saldo_me, num: true }];
  return (
    <>
      <div className={filtros}>
        <Field label="Cuenta (número o nombre)" className="col-span-2 lg:w-64"><BuscadorCuenta valor={f.cuenta} anio={anio} placeholder="10, 42.1, caja…" onTexto={v => setF({ ...f, cuenta: v })} onElegir={c => setF({ ...f, cuenta: c.codigo })} /></Field>
        <Field label="Desde"><Mes v={f.desde} onChange={v => setF({ ...f, desde: v })} /></Field><Field label="Hasta"><Mes v={f.hasta} onChange={v => setF({ ...f, hasta: v })} /></Field>
        <Field label="RUC o razón social" className="col-span-2 lg:w-56"><input className="input" value={f.ruc} onChange={e => setF({ ...f, ruc: e.target.value })} placeholder="Todos" /></Field>
        <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={f.porRuc} onChange={e => setF({ ...f, porRuc: e.target.checked })} /> Separar por RUC</label>
        <button className="btn-secondary" disabled={!data?.resumen?.length || num(data?.lineas) > 20000} title={num(data?.lineas) > 20000 ? 'Son más de 20 000 movimientos: acote la cuenta o los meses' : ''} onClick={() => setDet({ todo: true })}>Ver todos los movimientos</button>
      </div>
      {!listo ? <p className="text-sm text-slate-500">El mes final es anterior al inicial.</p> : <TablaReporte titulo={`Analítico de cuentas ${cuenta || ''} · ${MESES[f.desde - 1]} a ${MESES[f.hasta - 1]} ${anio}`} archivo={`Analitico ${cuenta || 'todas'} ${anio} ${f.desde}-${f.hasta}`}
        filas={data?.resumen ?? []} cargando={isFetching} error={error} clave={x => `${x.cuenta}|${x.ruc}`} cols={cols} onFila={x => setDet(x)} extra={<span className="text-xs">{num(data?.lineas).toLocaleString('es-PE')} movimientos. Toque una fila para verlos.</span>} />}
      {det && <Modal title={det.todo ? 'Movimientos' : `${det.cuenta} ${det.nombre}${det.razon ? ` · ${det.razon}` : ''}`} onClose={() => setDet(null)} ancho="max-w-6xl">
        <TablaReporte titulo={`Movimientos ${det.todo ? cuenta : det.cuenta} · ${MESES[f.desde - 1]} a ${MESES[f.hasta - 1]} ${anio}`} archivo={`Movimientos ${det.todo ? cuenta || 'todas' : det.cuenta} ${anio} ${f.desde}-${f.hasta}`} filas={d.data?.detalle ?? []} cargando={d.isFetching} error={d.error} clave={(_, i) => String(i)}
          extra={!det.todo && <span>Saldo inicial <b className="font-mono">{f2(det.inicial)}</b></span>}
          cols={[...(det.todo ? [{ t: 'Cuenta', v: (x: any) => x.cuenta, mono: true, ancho: 13 }] : []), { t: 'Fecha', v: x => dma(x.fecha), mono: true, ancho: 11 }, { t: 'Voucher', v: x => x.voucher, mono: true, ancho: 11 }, { t: 'RUC', v: x => x.ruc ?? '', mono: true, ancho: 13 }, { t: 'Razón social', v: x => x.razon ?? '', ancho: 34 },
            { t: 'Documento', v: x => x.documento ?? '', mono: true, ancho: 18 }, { t: 'Glosa', v: x => x.glosa ?? '', ancho: 44 }, { t: 'Debe', v: x => x.debe, num: true, total: true }, { t: 'Haber', v: x => x.haber, num: true, total: true }, { t: 'Saldo', v: x => x.saldo, num: true }]} />
      </Modal>}
    </>
  );
}

/** Cuentas por cobrar o por pagar, documento por documento, a una fecha. */
export function PorDocumento({ lado }: { lado: 'COBRAR' | 'PAGAR' }) {
  const [fecha, setFecha] = useState(hoyLima()), [texto, setTexto] = useState(''), [mon, setMon] = useState(''), [agrupar, setAgrupar] = useState(false);
  const buscar = useEspera(texto);
  const { data = [], isFetching, error } = useQuery({ queryKey: ['por-documento', lado, fecha, buscar], enabled: !!fecha, queryFn: () => rpc<any[]>('conta_documentos', { p_lado: lado, p_fecha: fecha, p_buscar: buscar || null }) });
  const filas = data.filter(x => !mon || x.moneda === mon);
  const dias = (v: string | null) => (v ? Math.round((Date.parse(fecha) - Date.parse(v)) / 86400000) : null);
  const porTercero = Object.values(filas.reduce<Record<string, any>>((a, x) => { const k = x.ruc || '—', y = (a[k] ??= { ruc: x.ruc, razon: x.razon || 'Sin RUC', n: 0, pen: 0, usd: 0, saldo: 0 }); y.n++; y.saldo = r2(y.saldo + num(x.saldo)); if (x.moneda === 'USD') y.usd = r2(y.usd + num(x.saldo_me)); else y.pen = r2(y.pen + num(x.saldo)); return a; }, {})).sort((a, z) => z.saldo - a.saldo);
  const titulo = `Cuentas por ${lado === 'COBRAR' ? 'cobrar' : 'pagar'} al ${dma(fecha)}`;
  return (
    <>
      <div className={filtros}>
        <Field label="A la fecha"><input className="input" type="date" value={fecha} onChange={e => setFecha(e.target.value)} /></Field>
        <Field label="Moneda"><select className="select" value={mon} onChange={e => setMon(e.target.value)}><option value="">Soles y dólares</option><option value="PEN">Solo soles</option><option value="USD">Solo dólares</option></select></Field>
        <Field label="RUC, razón social o número" className="col-span-2 lg:w-72"><input className="input" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Todos" /></Field>
        <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={agrupar} onChange={e => setAgrupar(e.target.checked)} /> Un total por {lado === 'COBRAR' ? 'cliente' : 'proveedor'}</label>
      </div>
      {agrupar ? <TablaReporte titulo={titulo} archivo={titulo.replace(/\//g, '-')} filas={porTercero} cargando={isFetching} error={error} clave={x => x.ruc || 'sin'}
        cols={[{ t: 'RUC', v: x => x.ruc, mono: true, ancho: 13 }, { t: 'Razón social', v: x => x.razon, ancho: 44 }, { t: 'Documentos', v: x => String(x.n), ancho: 11 }, { t: 'En soles', v: x => x.pen, num: true, total: true }, { t: 'En dólares US$', v: x => x.usd, num: true, total: true }, { t: 'Total S/', v: x => x.saldo, num: true, total: true }]} />
        : <TablaReporte titulo={titulo} archivo={titulo.replace(/\//g, '-')} filas={filas} cargando={isFetching} error={error} clave={(x, i) => `${x.cuenta}|${x.ruc}|${x.tdoc}|${x.serie}|${x.documento}|${i}`} vacio="No hay saldos pendientes a esa fecha"
          cols={[{ t: 'Cuenta', v: x => x.cuenta, mono: true, ancho: 13 }, { t: 'RUC', v: x => x.ruc, mono: true, ancho: 13 }, { t: 'Razón social', v: x => x.razon || 'Sin RUC', ancho: 40 },
            { t: 'Documento', v: x => [x.tdoc, [x.serie, x.documento].filter(Boolean).join('-')].filter(Boolean).join(' ') || 'Sin documento', mono: true, ancho: 18 }, { t: 'Fecha', v: x => dma(x.fecha), mono: true, ancho: 11 }, { t: 'Vence', v: x => dma(x.vence), mono: true, ancho: 11 },
            { t: 'Días vencido', v: x => { const d = dias(x.vence); return d != null && d > 0 ? String(d) : ''; }, ancho: 9 }, { t: 'Moneda', v: x => (x.moneda === 'USD' ? 'US$' : 'S/'), ancho: 8 },
            { t: 'Saldo US$', v: x => x.saldo_me, num: true, total: true }, { t: 'Saldo S/', v: x => x.saldo, num: true, total: true },
            { t: 'Nota', v: x => (x.moneda === 'USD' && !num(x.saldo_me) ? 'Solo diferencia de cambio' : num(x.saldo) < 0 ? 'Saldo a favor / anticipo' : ''), ancho: 24 }]} />}
    </>
  );
}

/** Registro de ventas o de compras con búsqueda: no hace falta exportar todo para encontrar a uno. */
export function Registro({ lado, anio, mes }: { lado: 'VENTA' | 'COMPRA'; anio: number; mes: number }) {
  const p2 = (m: number) => String(m).padStart(2, '0');
  const [f, setF] = useState({ desde: `${anio}-${p2(mes)}`, hasta: `${anio}-${p2(mes)}` }), [texto, setTexto] = useState('');
  const buscar = useEspera(texto), per = (s: string) => Number(s.replace('-', '')), listo = !!f.desde && !!f.hasta && f.hasta >= f.desde;
  const { data = [], isFetching, error } = useQuery({ queryKey: ['registro', lado, f, buscar], enabled: listo, queryFn: () => rpc<any[]>('conta_registro', { p_lado: lado, p_desde: per(f.desde), p_hasta: per(f.hasta), p_buscar: buscar || null }) });
  const titulo = `Registro de ${lado === 'VENTA' ? 'ventas' : 'compras'} ${f.desde} a ${f.hasta}`;
  return (
    <>
      <div className={filtros}>
        <Field label="RUC, razón social o número" className="col-span-2 lg:w-80"><input className="input" value={texto} autoFocus onChange={e => setTexto(e.target.value)} placeholder={lado === 'VENTA' ? 'Cliente o comprobante' : 'Proveedor o comprobante'} /></Field>
        <Field label="Desde"><input className="input" type="month" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></Field><Field label="Hasta"><input className="input" type="month" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></Field>
      </div>
      {!listo ? <p className="text-sm text-slate-500">Elija los dos meses, el final no antes del inicial.</p> : <TablaReporte titulo={titulo + (buscar ? ` · ${buscar}` : '')} archivo={titulo} filas={data} cargando={isFetching} error={error} clave={(x, i) => `${x.periodo}|${x.voucher}|${x.documento}|${i}`} vacio="Ningún comprobante coincide"
        cols={[{ t: 'Período', v: x => `${String(x.periodo).slice(4)}/${String(x.periodo).slice(0, 4)}`, mono: true, ancho: 9 }, { t: 'Fecha', v: x => dma(x.fecha), mono: true, ancho: 11 }, { t: 'Voucher', v: x => x.voucher, mono: true, ancho: 9 }, { t: 'T.D.', v: x => x.tdoc ?? '', mono: true, ancho: 6 }, { t: 'Comprobante', v: x => [x.serie, x.documento].filter(Boolean).join('-'), mono: true, ancho: 17 },
          { t: 'RUC / DNI', v: x => x.ruc, mono: true, ancho: 13 }, { t: 'Razón social', v: x => x.razon, ancho: 42 }, { t: 'Base S/', v: x => x.base, num: true, total: true }, { t: 'IGV S/', v: x => x.igv, num: true, total: true }, { t: 'Total S/', v: x => x.total, num: true, total: true }, { t: 'Total US$', v: x => x.total_me, num: true, total: true }, { t: 'T.C.', v: x => (x.tc ? Number(x.tc).toFixed(3) : ''), mono: true, ancho: 8 }]} />}
    </>
  );
}

export function Detracciones() {
  const [antes, setAntes] = useState(false), anio = Number(hoyLima().slice(0, 4));
  const { data = [], isFetching, error } = useQuery({ queryKey: ['pendientes', 'detracciones'], queryFn: () => rpc<any[]>('detracciones_por_pagar') });
  const viejas = data.filter(x => x.origen === 'ANTERIOR' && Number(String(x.fecha).slice(0, 4)) < anio).length;
  const filas = data.filter(x => antes || x.origen !== 'ANTERIOR' || Number(String(x.fecha).slice(0, 4)) >= anio);
  return (
    <>
      {viejas > 0 && <label className="flex items-center gap-2 text-sm mb-3 min-h-[36px] w-fit"><input type="checkbox" className="w-4 h-4" checked={antes} onChange={e => setAntes(e.target.checked)} /> Incluir {viejas} de años anteriores que el sistema antiguo dejó como pendientes</label>}
      <TablaReporte titulo="Detracciones por pagar" archivo="Detracciones por pagar" filas={filas} cargando={isFetching} error={error} clave={(x, i) => `${x.ruc}|${x.serie}|${x.documento}|${i}`} vacio="No hay detracciones pendientes"
        cols={[{ t: 'Fecha', v: x => dma(x.fecha), mono: true, ancho: 11 }, { t: 'RUC', v: x => x.ruc, mono: true, ancho: 13 }, { t: 'Proveedor', v: x => x.razon ?? '', ancho: 42 }, { t: 'Comprobante', v: x => `${x.tdoc ?? ''} ${x.serie ?? ''}-${x.documento ?? ''}`, mono: true, ancho: 18 },
          { t: 'Moneda', v: x => (x.moneda === 'USD' ? 'US$' : 'S/'), ancho: 8 }, { t: 'Total comprobante', v: x => x.total, num: true }, { t: 'Detracción S/', v: x => x.detraccion, num: true, total: true }, { t: 'Pendiente S/', v: x => x.pendiente, num: true, total: true },
          { t: 'Origen', v: x => (x.origen === 'NUEVO' ? 'Nuevo' : 'Sistema anterior'), ancho: 16, ver: x => <Badge tono={x.origen === 'NUEVO' ? 'verde' : 'gris'}>{x.origen === 'NUEVO' ? 'Nuevo' : 'Anterior'}</Badge> }]} />
      <p className="text-xs text-slate-500 mt-3">Las nuevas se pagan en Libro caja y bancos › Detracción y salen solas de esta lista. Las del sistema anterior son las que allá figuraban sin pagar.</p>
    </>
  );
}

export function Kardex({ anio, mes }: { anio: number; mes: number }) {
  const p2 = (x: number) => String(x).padStart(2, '0');
  const [f, setF] = useState({ desde: `${anio}-${p2(mes)}-01`, hasta: `${anio}-${p2(mes)}-${p2(new Date(Date.UTC(anio, mes, 0)).getUTCDate())}` }), [texto, setTexto] = useState(''), [prod, setProd] = useState<any | null>(null);
  const listo = !!f.desde && f.hasta >= f.desde;
  const { data, isFetching, error } = useQuery({ queryKey: ['kardex-val', f], enabled: listo, queryFn: () => rpc<any>('kardex_valorizado', { p_desde: f.desde, p_hasta: f.hasta }) });
  const d = useQuery({ queryKey: ['kardex-val', f, prod?.id], enabled: !!prod, queryFn: () => rpc<any>('kardex_valorizado', { p_desde: f.desde, p_hasta: f.hasta, p_part: prod.id }) });
  const b = texto.trim().toUpperCase(), filas = ((data?.resumen ?? []) as any[]).filter(x => !b || `${x.codigo ?? ''} ${x.descripcion} ${x.grupo ?? ''}`.toUpperCase().includes(b)).sort((a, z) => String(a.descripcion).localeCompare(z.descripcion));
  const cant = (v: any) => (num(v) ? num(v).toLocaleString('es-PE', { maximumFractionDigits: 3 }) : '–');
  const q = (t: string, k: string): Col<any> => ({ t, v: x => num(x[k]), num: true, ver: x => cant(x[k]) });
  return (
    <>
      <div className={filtros}>
        <Field label="Desde"><input className="input" type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></Field><Field label="Hasta"><input className="input" type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></Field>
        <Field label="Producto o grupo" className="col-span-2 lg:w-72"><input className="input" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Todos" /></Field>
      </div>
      <TablaReporte titulo={`Kardex valorizado del ${dma(f.desde)} al ${dma(f.hasta)}`} archivo={`Kardex ${f.desde} a ${f.hasta}`} filas={filas} cargando={isFetching} error={error} clave={x => x.id} onFila={setProd} vacio="Sin movimientos de almacén"
        cols={[{ t: 'Código', v: x => x.codigo ?? '', mono: true, ancho: 11 }, { t: 'Producto', v: x => x.descripcion, ancho: 40 }, { t: 'Unidad', v: x => x.unidad, ancho: 8 }, q('Cant. inicial', 'q_ini'), { t: 'Valor inicial', v: x => x.v_ini, num: true, total: true }, q('Entradas', 'q_ent'), { t: 'Valor entradas', v: x => x.v_ent, num: true, total: true },
          q('Salidas', 'q_sal'), { t: 'Valor salidas', v: x => x.v_sal, num: true, total: true }, q('Cant. final', 'q_fin'), { t: 'Costo promedio', v: x => x.costo, num: true }, { t: 'Valor final', v: x => x.v_fin, num: true, total: true }]} />
      <p className="text-xs text-slate-500 mt-3">Método: costo promedio móvil. Un ingreso sin costo toma el promedio vigente. Toque un producto para ver su kardex.</p>
      {prod && <Modal title={`Kardex · ${prod.codigo ? `${prod.codigo} · ` : ''}${prod.descripcion}`} onClose={() => setProd(null)} ancho="max-w-5xl">
        <TablaReporte titulo={`Kardex ${prod.descripcion}`} archivo={`Kardex ${prod.codigo ?? prod.descripcion}`.replace(/[\\/?*[\]:]/g, ' ')} filas={d.data?.detalle ?? []} cargando={d.isFetching} error={d.error} clave={(_, i) => String(i)} extra={<span>Saldo inicial <b className="font-mono">{cant(prod.q_ini)}</b> · S/ <b className="font-mono">{f2(prod.v_ini)}</b></span>}
          cols={[{ t: 'Fecha', v: x => dma(x.fecha), mono: true, ancho: 11 }, { t: 'Movimiento', v: x => ({ ENTRADA: 'Entrada', SALIDA: 'Salida', AJUSTE: 'Ajuste' } as any)[x.tipo] ?? x.tipo }, { t: 'Documento', v: x => x.documento ?? '', mono: true }, { t: 'Placa', v: x => x.placa ?? '', mono: true }, { t: 'Nota', v: x => x.nota ?? '', ancho: 30 },
            q('Cantidad', 'cantidad'), { t: 'Costo', v: x => x.costo, num: true }, { t: 'Valor', v: x => x.valor, num: true, total: true }, q('Saldo cant.', 'q'), { t: 'Costo prom.', v: x => x.cu, num: true }, { t: 'Saldo S/', v: x => x.v, num: true }]} /></Modal>}
    </>
  );
}

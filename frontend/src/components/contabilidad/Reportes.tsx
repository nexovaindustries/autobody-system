import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Download, FileUp, Search, CheckCircle2, AlertTriangle } from 'lucide-react';
import { rpc } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { Tabs, Field, Empty, Badge } from '@/components/ui/kit';
import { NIVELES, SelectorNivel, TablaReporte } from '@/components/contabilidad/TablaReporte';
import { Analitico, Detracciones, Kardex, PorDocumento, Registro } from '@/components/contabilidad/Libros';

// Reportes como los del sistema anterior: Explorador, Movimiento anual y Movimiento mensual (+ exportar a Excel),
// y la carga del Explorador del sistema anterior para mantener los datos al día hasta el corte.

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const f2 = (v: any) => Number(v || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n = (v: any) => Number(v || 0);
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fechaCorta = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

// ───────────────────────── Explorador ─────────────────────────
const POR_PAGINA = 200;
function Explorador({ anio, mes }: { anio: number; mes: number }) {
  const [f, setF] = useState(() => ({
    desde: iso(new Date(anio, mes - 1, 1)), hasta: iso(new Date(anio, mes, 0)), tipo: '', cuenta: '', buscar: '',
  }));
  const [aplicado, setAplicado] = useState(f);
  const [pagina, setPagina] = useState(0);
  // 0 = asiento por asiento; de 1 a 4 = totales al nivel de cuenta elegido
  const [nivel, setNivel] = useState(0);
  const [exportando, setExportando] = useState(false);
  const args = (lim: number, off: number) => ({
    p_desde: aplicado.desde, p_hasta: aplicado.hasta, p_tipo: aplicado.tipo || null, p_cuenta: aplicado.cuenta.trim() || null,
    p_buscar: aplicado.buscar.trim() || null, p_limite: lim, p_offset: off,
  });
  const { data: filas = [], isFetching, error } = useQuery({
    queryKey: ['conta-explorador', aplicado, pagina], enabled: !nivel,
    queryFn: () => rpc<any[]>('conta_explorador', args(POR_PAGINA, pagina * POR_PAGINA)),
  });
  const grupos = useQuery({ queryKey: ['conta-explorador', 'nivel', aplicado, nivel], enabled: nivel > 0, queryFn: () => rpc<any[]>('conta_explorador_nivel', { p_desde: aplicado.desde, p_hasta: aplicado.hasta, p_nivel: nivel,
    p_tipo: aplicado.tipo || null, p_cuenta: aplicado.cuenta.trim() || null, p_buscar: aplicado.buscar.trim() || null }) });
  const total = Number(filas[0]?.total ?? 0);
  const buscar = () => { setPagina(0); setAplicado({ ...f }); };

  const exportar = async () => {
    setExportando(true);
    try {
      const todas: any[] = [];
      // La base entrega como máximo 1000 filas por llamada
      for (let off = 0; off < Math.max(total, 1); off += 1000) todas.push(...await rpc<any[]>('conta_explorador', args(1000, off)));
      if (todas.length !== total) throw new Error('Los asientos cambiaron mientras se exportaba: vuelva a intentarlo');
      const cab = ['TIPO', 'AREA', 'MES', 'VAUCHER', 'PLACA', 'CUENTA', 'RUC', 'RAZON SOCIAL', 'T.DOC.', 'SERIE', 'DOCUMENTO', 'FEC.DOC.',
        'DEBE S/.', 'HABE S/.', 'DEBE US$', 'HABE US$', 'GLOSA', 'MONEDA', 'T.CAMBIO', 'USUARIO', 'DESCRIPCION CUENTA'];
      await exportarExcel(`Explorador ${aplicado.desde} a ${aplicado.hasta}.xlsx`, [{
        nombre: 'Explorador', anchos: [5, 5, 4, 8, 9, 12, 12, 30, 6, 6, 12, 11, 12, 12, 11, 11, 40, 6, 7, 14, 32],
        filas: [['POR RANGO DE FECHAS, MUESTRA TODOS LOS ASIENTOS CONTABLES', '', '', '', '', '', '', `Del ${fechaCorta(aplicado.desde)} al ${fechaCorta(aplicado.hasta)}`], cab,
          ...todas.map(r => [r.tipo, r.area, String(r.mes).padStart(2, '0'), r.voucher, r.placa ?? '', r.cuenta, r.ruc ?? '', r.razon_social ?? '', r.tdoc ?? '',
            r.serie ?? '', r.documento ?? '', r.fecha, n(r.debe), n(r.haber), n(r.debe_me), n(r.haber_me), r.glosa ?? '', r.moneda ?? '', n(r.tc), r.usuario ?? '', r.cuenta_nombre ?? '']),
          ['', '', '', '', '', '', '', '', '', '', '', 'TOTAL', n(todas[0]?.total_debe), n(todas[0]?.total_haber)]],
      }]);
      toast.success(`Exportadas ${todas.length.toLocaleString('es-PE')} líneas`);
    } catch (e: any) { toast.error(e.message); }
    setExportando(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <form className="card p-3 grid grid-cols-2 lg:grid-cols-6 gap-2 items-end" onSubmit={e => { e.preventDefault(); buscar(); }}>
        <Field label="Desde"><input className="input" type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></Field>
        <Field label="Hasta"><input className="input" type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></Field>
        <Field label="Libro">
          <select className="select" value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}>
            <option value="">Todos</option><option value="II">II · Apertura</option><option value="RV">RV · Ventas</option><option value="RC">RC · Compras</option>
            <option value="CB">CB · Caja y bancos</option><option value="DI">DI · Diario</option><option value="RH">RH · Honorarios</option>
          </select>
        </Field>
        <Field label="Cuenta (empieza con)"><input className="input font-mono" value={f.cuenta} onChange={e => setF({ ...f, cuenta: e.target.value })} placeholder="42 · 90.5" /></Field>
        <Field label="Buscar"><input className="input" value={f.buscar} onChange={e => setF({ ...f, buscar: e.target.value })} placeholder="Glosa, RUC, razón social, placa…" /></Field>
        <div className="flex gap-2">
          <button className="btn-primary flex-1 gap-1" type="submit"><Search size={15} /> Buscar</button>
          <button className="btn-secondary gap-1" type="button" disabled={!total || exportando || nivel > 0} onClick={exportar} title="Exportar a Excel"><Download size={15} />{exportando ? '…' : ''}</button>
        </div>
        <Field label="Nivel de cuenta" className="col-span-2"><SelectorNivel valor={nivel} onChange={setNivel} conDetalle="Asiento por asiento" /></Field>
      </form>
      {nivel > 0 ? <TablaReporte titulo={`Explorador del ${fechaCorta(aplicado.desde)} al ${fechaCorta(aplicado.hasta)}`} archivo={`Explorador por nivel ${aplicado.desde} a ${aplicado.hasta}`} filas={grupos.data ?? []} cargando={grupos.isFetching} error={grupos.error} clave={x => x.cuenta}
        onFila={x => { setNivel(0); setPagina(0); setF({ ...aplicado, cuenta: x.cuenta }); setAplicado({ ...aplicado, cuenta: x.cuenta }); }} extra={<span className="text-xs">Toque una cuenta para ver sus asientos.</span>}
        cols={[{ t: 'Cuenta', v: x => x.cuenta, mono: true, ancho: 13 }, { t: 'Nombre', v: x => x.nombre, ancho: 44 }, { t: 'Líneas', v: x => String(x.lineas), ancho: 8 }, { t: 'Debe S/', v: x => x.debe, num: true, total: true }, { t: 'Haber S/', v: x => x.haber, num: true, total: true },
          { t: 'Diferencia S/', v: x => Number(x.debe) - Number(x.haber), num: true, total: true }, { t: 'Debe US$', v: x => x.debe_me, num: true, total: true }, { t: 'Haber US$', v: x => x.haber_me, num: true, total: true }]} />
      : error ? <Empty>{(error as Error).message}</Empty> : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <span><b>{total.toLocaleString('es-PE')}</b> líneas</span>
            {total > 0 && <span>Debe <b className="font-mono">S/ {f2(filas[0]?.total_debe)}</b> · Haber <b className="font-mono">S/ {f2(filas[0]?.total_haber)}</b></span>}
            {isFetching && <span className="text-slate-400">Cargando…</span>}
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-xs whitespace-nowrap">
              <thead><tr className="border-b border-surface-700 text-left text-[10px] uppercase text-slate-500">
                {['Libro', 'Mes', 'Voucher', 'Fecha', 'Cuenta', 'Descripción cuenta', 'RUC', 'Razón social', 'Documento', 'Placa', 'Debe S/', 'Haber S/', 'Debe US$', 'Haber US$', 'Glosa'].map(h =>
                  <th key={h} className={`px-2 py-2 ${h.startsWith('Debe') || h.startsWith('Haber') ? 'text-right' : ''}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {filas.map((r, i) => (
                  <tr key={i} className="table-row">
                    <td className="px-2 py-1.5"><Badge tono={r.fuente === 'OFICIAL' ? 'verde' : 'gris'}>{r.tipo}</Badge></td>
                    <td className="px-2 py-1.5 font-mono">{String(r.mes).padStart(2, '0')}</td>
                    <td className="px-2 py-1.5 font-mono">{r.voucher}</td>
                    <td className="px-2 py-1.5">{fechaCorta(r.fecha)}</td>
                    <td className="px-2 py-1.5 font-mono">{r.cuenta}</td>
                    <td className="px-2 py-1.5 max-w-[220px] truncate" title={r.cuenta_nombre}>{r.cuenta_nombre}</td>
                    <td className="px-2 py-1.5 font-mono">{r.ruc}</td>
                    <td className="px-2 py-1.5 max-w-[220px] truncate" title={r.razon_social}>{r.razon_social}</td>
                    <td className="px-2 py-1.5 font-mono">{[r.tdoc, [r.serie, r.documento].filter(Boolean).join('-')].filter(Boolean).join(' ')}</td>
                    <td className="px-2 py-1.5 font-mono">{r.placa}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{n(r.debe) ? f2(r.debe) : ''}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{n(r.haber) ? f2(r.haber) : ''}</td>
                    <td className="px-2 py-1.5 text-right font-mono text-slate-500">{n(r.debe_me) ? f2(r.debe_me) : ''}</td>
                    <td className="px-2 py-1.5 text-right font-mono text-slate-500">{n(r.haber_me) ? f2(r.haber_me) : ''}</td>
                    <td className="px-2 py-1.5 max-w-[320px] truncate" title={r.glosa}>{r.glosa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filas.length && !isFetching && <p className="p-6 text-center text-sm text-slate-500">Sin asientos en el rango</p>}
          </div>
          {total > POR_PAGINA && (
            <div className="flex justify-center items-center gap-3 text-sm">
              <button className="btn-secondary !min-h-[36px]" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button>
              <span>Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)}</span>
              <button className="btn-secondary !min-h-[36px]" disabled={(pagina + 1) * POR_PAGINA >= total} onClick={() => setPagina(p => p + 1)}>Siguiente</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ───────────────────────── Movimiento anual ─────────────────────────
function MovimientoAnual({ anio }: { anio: number }) {
  const [nivel, setNivel] = useState(1);
  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['conta-mov-anual', anio, nivel], queryFn: () => rpc<any[]>('conta_movimiento_anual', { p_anio: anio, p_nivel: nivel }),
  });
  const meses = Array.from({ length: 12 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`);
  const conAcum = useMemo(() => filas.map(r => {
    let ac = n(r.inicial); const acum = meses.map(m => (ac += n(r[m])));
    return { ...r, acum };
  }), [filas]); // eslint-disable-line react-hooks/exhaustive-deps
  const exportar = () => exportarExcel(`Movimiento anual ${anio}.xlsx`, [{
    nombre: 'Movimiento anual', anchos: [10, 40, 14, ...Array(24).fill(13)],
    filas: [[`MOVIMIENTO ANUAL ${anio}`], [],
      ['CUENTA', 'NOMBRE DE LA CUENTA', 'Inicial', ...MESES.flatMap(m => [m, `AC.${m}`])],
      ...conAcum.map(r => [r.cuenta, r.nombre, n(r.inicial), ...meses.flatMap((m, i) => [n(r[m]), r.acum[i]])])],
  }]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Nivel"><select className="select w-56" value={nivel} onChange={e => setNivel(Number(e.target.value))}>{NIVELES.map(x => <option key={x.v} value={x.v}>{x.t}</option>)}</select></Field>
        <button className="btn-secondary gap-1" disabled={!filas.length} onClick={exportar}><Download size={15} /> Exportar a Excel</button>
        <p className="text-xs text-slate-500 pb-2">Movimiento del mes (debe − haber) y acumulado desde el saldo inicial. {anio}.</p>
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <div className="card overflow-x-auto">
          <table className="text-xs whitespace-nowrap">
            <thead><tr className="border-b border-surface-700 text-[10px] uppercase text-slate-500">
              <th className="px-2 py-2 text-left sticky left-0 bg-white">Cuenta</th><th className="px-2 py-2 text-left">Nombre</th><th className="px-2 py-2 text-right">Inicial</th>
              {MESES.map(m => <React.Fragment key={m}><th className="px-2 py-2 text-right">{m}</th><th className="px-2 py-2 text-right text-slate-400">AC.{m.slice(0, 3)}</th></React.Fragment>)}
            </tr></thead>
            <tbody>
              {conAcum.map(r => (
                <tr key={r.cuenta} className="table-row">
                  <td className="px-2 py-1.5 font-mono font-semibold sticky left-0 bg-white">{r.cuenta}</td>
                  <td className="px-2 py-1.5 max-w-[240px] truncate" title={r.nombre}>{r.nombre}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{f2(r.inicial)}</td>
                  {meses.map((m, i) => <React.Fragment key={m}>
                    <td className="px-2 py-1.5 text-right font-mono">{n(r[m]) ? f2(r[m]) : '–'}</td>
                    <td className="px-2 py-1.5 text-right font-mono text-slate-500">{f2(r.acum[i])}</td>
                  </React.Fragment>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Movimiento mensual ─────────────────────────
function MovimientoMensual({ anio, mes }: { anio: number; mes: number }) {
  const [nivel, setNivel] = useState(1);
  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['conta-mov-mensual', anio, mes, nivel], queryFn: () => rpc<any[]>('conta_movimiento_mensual', { p_anio: anio, p_mes: mes, p_nivel: nivel }),
  });
  const tot = filas.reduce((a, r) => ({ ant: a.ant + n(r.saldo_anterior), d: a.d + n(r.debe), h: a.h + n(r.haber), s: a.s + n(r.saldo) }), { ant: 0, d: 0, h: 0, s: 0 });
  const exportar = () => exportarExcel(`Movimiento mensual ${MESES[mes - 1]} ${anio}.xlsx`, [{
    nombre: 'Movimiento mensual', anchos: [10, 40, 15, 15, 15, 15],
    filas: [[`MOVIMIENTO MENSUAL · ${MESES[mes - 1].toUpperCase()} ${anio}`], [],
      ['CUENTA', 'NOMBRE DE LA CUENTA', 'Saldo anterior', 'Debe', 'Haber', 'Saldo'],
      ...filas.map(r => [r.cuenta, r.nombre, n(r.saldo_anterior), n(r.debe), n(r.haber), n(r.saldo)]),
      ['', 'TOTAL', tot.ant, tot.d, tot.h, tot.s]],
  }]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Nivel"><select className="select w-56" value={nivel} onChange={e => setNivel(Number(e.target.value))}>{NIVELES.map(x => <option key={x.v} value={x.v}>{x.t}</option>)}</select></Field>
        <button className="btn-secondary gap-1" disabled={!filas.length} onClick={exportar}><Download size={15} /> Exportar a Excel</button>
        <p className="text-xs text-slate-500 pb-2">{MESES[mes - 1]} {anio}: saldo hasta el mes anterior, movimiento del mes y saldo final (el mes se cambia arriba).</p>
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-surface-700 text-[10px] uppercase text-slate-500">
              <th className="px-3 py-2 text-left">Cuenta</th><th className="px-3 py-2 text-left">Nombre</th>
              {['Saldo anterior', 'Debe', 'Haber', 'Saldo'].map(h => <th key={h} className="px-3 py-2 text-right">{h}</th>)}
            </tr></thead>
            <tbody>
              {filas.map(r => (
                <tr key={r.cuenta} className="table-row">
                  <td className="px-3 py-1.5 font-mono font-semibold">{r.cuenta}</td><td className="px-3 py-1.5">{r.nombre}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{f2(r.saldo_anterior)}</td><td className="px-3 py-1.5 text-right font-mono">{f2(r.debe)}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{f2(r.haber)}</td><td className="px-3 py-1.5 text-right font-mono font-semibold">{f2(r.saldo)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-surface-700 font-bold">
                <td /><td className="px-3 py-2">TOTAL</td>
                <td className="px-3 py-2 text-right font-mono">{f2(tot.ant)}</td><td className="px-3 py-2 text-right font-mono">{f2(tot.d)}</td>
                <td className="px-3 py-2 text-right font-mono">{f2(tot.h)}</td><td className="px-3 py-2 text-right font-mono">{f2(tot.s)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Carga del Explorador del sistema anterior ─────────────────────────
const COLUMNAS: Record<string, string> = {
  'TIPO': 'tipo', 'AREA': 'area', 'MES': 'mes', 'VAUCHER': 'codi', 'VOUCHER': 'codi', 'PLACA': 'plac', 'CUENTA': 'cuen', 'RUC': 'ruc',
  'RAZON SOCIAL': 'razo', 'T.DOC.': 'tdoc', 'SERIE': 'seri', 'DOCUMENTO': 'docu', 'FEC.DOC.': 'fdoc', 'DEBE S/.': 'sdeb', 'HABE S/.': 'shab',
  'HABER S/.': 'shab', 'DEBE US$': 'ddeb', 'HABE US$': 'dhab', 'HABER US$': 'dhab', 'GLOSA': 'glos', 'MONEDA': 'mone', 'T.CAMBIO': 'tc',
};
const aNumero = (v: any) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '').trim()) || 0);
const aFecha = (v: any): string => {
  if (v instanceof Date) return iso(v);
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
};

function CargarExplorador({ anio: anioInicial }: { anio: number }) {
  const qc = useQueryClient();
  const [archivo, setArchivo] = useState<string>('');
  const [filas, setFilas] = useState<any[]>([]);
  const [anio, setAnio] = useState(anioInicial);
  const [progreso, setProgreso] = useState(0);
  const [resultado, setResultado] = useState<any>(null);

  const leer = async (file: File) => {
    setResultado(null); setFilas([]); setArchivo(file.name);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const hoja = wb.Sheets[wb.SheetNames.find(s => /explorador/i.test(s)) ?? wb.SheetNames[0]];
      const grid: any[][] = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null });
      const iCab = grid.findIndex(r => r?.some(c => String(c ?? '').trim().toUpperCase() === 'TIPO') && r?.some(c => String(c ?? '').trim().toUpperCase() === 'CUENTA'));
      if (iCab < 0) throw new Error('No encuentro la fila de títulos (TIPO, CUENTA…): ¿es el reporte Explorador?');
      const mapa = grid[iCab].map(c => COLUMNAS[String(c ?? '').trim().toUpperCase()] ?? null);
      const out: any[] = [];
      for (const r of grid.slice(iCab + 1)) {
        if (!r || !r[0] || String(r[0]).trim().toUpperCase() === 'TIPO') continue;
        const o: any = {};
        mapa.forEach((k, i) => { if (k) o[k] = r[i]; });
        for (const k of ['sdeb', 'shab', 'ddeb', 'dhab', 'tc']) o[k] = aNumero(o[k]);
        o.fdoc = aFecha(o.fdoc);
        for (const k of ['tipo', 'area', 'mes', 'codi', 'plac', 'cuen', 'ruc', 'razo', 'tdoc', 'seri', 'docu', 'glos', 'mone']) o[k] = o[k] == null ? '' : String(o[k]).trim();
        if (o.tipo && o.codi) out.push(o);
      }
      if (!out.length) throw new Error('El archivo no trae asientos');
      // año: el más frecuente en las fechas de documento de los asientos que no son de apertura
      const cuenta: Record<string, number> = {};
      for (const o of out) if (o.mes !== '00' && o.fdoc) cuenta[o.fdoc.slice(0, 4)] = (cuenta[o.fdoc.slice(0, 4)] || 0) + 1;
      const masComun = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (masComun) setAnio(Number(masComun));
      setFilas(out);
    } catch (e: any) { toast.error(e.message); }
  };

  const resumen = useMemo(() => {
    const porMes: Record<string, { n: number; d: number; h: number }> = {};
    for (const o of filas) { const m = (porMes[String(o.mes).padStart(2, '0')] ??= { n: 0, d: 0, h: 0 }); m.n++; m.d += o.sdeb; m.h += o.shab; }
    return Object.entries(porMes).sort();
  }, [filas]);
  const cuadra = resumen.every(([, x]) => Math.abs(x.d - x.h) < 0.05);

  const cargar = useMutation({
    mutationFn: async () => {
      const carga = crypto.randomUUID();
      const lote = 2000;
      for (let i = 0; i < filas.length; i += lote) {
        await rpc('legado_explorador_subir', { p_carga: carga, p_desde: i + 1, p_filas: filas.slice(i, i + lote) });
        setProgreso(Math.min(100, Math.round(((i + lote) / filas.length) * 90)));
      }
      const r = await rpc('legado_explorador_aplicar', { p_carga: carga, p_anio: anio });
      setProgreso(100);
      return r;
    },
    onSuccess: (r: any) => {
      setResultado(r); toast.success('Datos del sistema anterior actualizados');
      qc.invalidateQueries({ queryKey: ['conta-explorador'] }); qc.invalidateQueries({ queryKey: ['conta-mov-anual'] });
      qc.invalidateQueries({ queryKey: ['conta-mov-mensual'] }); qc.invalidateQueries({ queryKey: ['dash-finanzas'] });
    },
    onError: (e: any) => { setProgreso(0); toast.error(e.message); },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="card p-5 flex flex-col gap-3">
        <p className="label">Actualizar con el sistema anterior</p>
        <p className="text-sm text-slate-600">
          Hasta el corte, el sistema anterior sigue registrando. Exporta su reporte <b>Explorador</b> (todo el año) y súbelo aquí:
          se comparan los asientos uno por uno, se agregan los nuevos y se reemplazan los que cambiaron. El dashboard y estos reportes quedan al día.
        </p>
        <label className="btn-secondary gap-2 cursor-pointer w-fit">
          <FileUp size={16} /> Elegir archivo .xls / .xlsx
          <input type="file" accept=".xls,.xlsx" className="hidden" onChange={e => { const fl = e.target.files?.[0]; if (fl) leer(fl); e.target.value = ''; }} />
        </label>
        {archivo && <p className="text-xs text-slate-500">{archivo}</p>}
        {filas.length > 0 && (
          <>
            <div className="flex flex-wrap gap-3 items-end">
              <Field label="Año de los asientos"><input className="input w-28" type="number" value={anio} onChange={e => setAnio(Number(e.target.value))} /></Field>
              <p className="text-sm pb-2"><b>{filas.length.toLocaleString('es-PE')}</b> líneas · {resumen.length} meses</p>
            </div>
            <p className={`text-sm flex items-center gap-1.5 ${cuadra ? 'text-green-700' : 'text-amber-700'}`}>
              {cuadra ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}{cuadra ? 'Cada mes cuadra (debe = haber).' : 'Algún mes no cuadra: revisa el archivo antes de cargarlo.'}
            </p>
            {cargar.isPending && <div className="h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-brand-500 transition-[width] duration-300" style={{ width: `${progreso}%` }} /></div>}
            <button className="btn-primary" disabled={cargar.isPending} onClick={() => cargar.mutate()}>{cargar.isPending ? `Cargando… ${progreso}%` : `Cargar ${filas.length.toLocaleString('es-PE')} líneas de ${anio}`}</button>
          </>
        )}
        {resultado && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
            <p className="font-semibold">Listo: {Number(resultado.lineas).toLocaleString('es-PE')} líneas de {resultado.anio} revisadas</p>
            <p>Asientos nuevos {resultado.asientos?.NUEVO ?? 0} · cambiados {resultado.asientos?.CAMBIADO ?? 0} · quitados {resultado.asientos?.QUITADO ?? 0} · sin cambios {resultado.asientos?.IGUAL ?? 0}</p>
          </div>
        )}
      </div>
      {filas.length > 0 && (
        <div className="card p-4">
          <p className="label">Lo que trae el archivo</p>
          <table className="w-full text-xs">
            <thead><tr className="text-[10px] uppercase text-slate-500"><th className="text-left py-1">Mes</th><th className="text-right">Líneas</th><th className="text-right">Debe S/</th><th className="text-right">Haber S/</th></tr></thead>
            <tbody>{resumen.map(([m, x]) => (
              <tr key={m} className="border-t border-surface-700"><td className="py-1">{m === '00' ? 'Apertura' : MESES[Number(m) - 1]}</td>
                <td className="text-right font-mono">{x.n.toLocaleString('es-PE')}</td><td className="text-right font-mono">{f2(x.d)}</td>
                <td className={`text-right font-mono ${Math.abs(x.d - x.h) < 0.05 ? '' : 'text-red-600'}`}>{f2(x.h)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const REPORTES = [
  { id: 'explorador', label: 'Explorador' }, { id: 'analitico', label: 'Mayor analítico' }, { id: 'cobrar', label: 'Por cobrar' }, { id: 'pagar', label: 'Por pagar' }, { id: 'detracciones', label: 'Detracciones' },
  { id: 'ventas', label: 'Registro de ventas' }, { id: 'compras', label: 'Registro de compras' }, { id: 'kardex', label: 'Kardex' }, { id: 'anual', label: 'Movimiento anual' }, { id: 'mensual', label: 'Movimiento mensual' }, { id: 'cargar', label: 'Actualizar desde el sistema anterior' },
] as const;
export default function ReportesContables({ anio, mes }: { anio: number; mes: number }) {
  const [tab, setTab] = useState<(typeof REPORTES)[number]['id']>('explorador');
  const k = `${anio}-${mes}`;
  return (
    <div>
      <Tabs value={tab} onChange={setTab} opciones={[...REPORTES]} />
      {tab === 'explorador' && <Explorador key={k} anio={anio} mes={mes} />}
      {tab === 'analitico' && <Analitico key={k} anio={anio} mes={mes} />}
      {tab === 'cobrar' && <PorDocumento key="c" lado="COBRAR" />}
      {tab === 'pagar' && <PorDocumento key="p" lado="PAGAR" />}
      {tab === 'detracciones' && <Detracciones />}
      {tab === 'ventas' && <Registro key={`v${k}`} lado="VENTA" anio={anio} mes={mes} />}
      {tab === 'compras' && <Registro key={`c${k}`} lado="COMPRA" anio={anio} mes={mes} />}
      {tab === 'kardex' && <Kardex key={k} anio={anio} mes={mes} />}
      {tab === 'anual' && <MovimientoAnual anio={anio} />}
      {tab === 'mensual' && <MovimientoMensual anio={anio} mes={mes} />}
      {tab === 'cargar' && <CargarExplorador anio={anio} />}
    </div>
  );
}

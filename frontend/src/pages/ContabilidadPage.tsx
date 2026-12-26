import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { ChevronDown, ChevronRight, Lock, Download } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, fecha, leerSetting } from '@/lib/db';
import { Page, PageHeader, Tabs, Badge, Field, Empty, SelectorMes } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';
import ReportesContables from '@/components/contabilidad/Reportes';
import Desempeno from '@/components/contabilidad/Desempeno';
import LibroCajaBancos from '@/components/contabilidad/CajaBancos';
import { AsientosDiarios, DiarioSimplificado } from '@/components/contabilidad/Asientos';
import Daot from '@/components/contabilidad/Daot';

const LIBROS: Record<string, string> = { RV: 'Ventas', RC: 'Compras', CB: 'Caja y bancos', DI: 'Diario', AP: 'Apertura', CI: 'Cierre' };
const f2 = (v: any) => Number(v || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Diario({ anio, mes }: { anio: number; mes: number }) {
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const [libro, setLibro] = useState('');
  const [abierto, setAbierto] = useState<number | null>(null);
  const { data: asientos = [] } = useQuery({
    queryKey: ['diario', anio, mes, libro],
    queryFn: async () => {
      let q = supabase.from('journal').select('*, lineas:journal_lines(*)').eq('anio', anio).eq('mes', mes).order('libro').order('numero');
      if (libro) q = q.eq('libro', libro);
      return (await q).data ?? [];
    },
  });
  const anular = useMutation({
    mutationFn: (id: number) => { const m = window.prompt('Motivo de la anulación'); if (!m) throw new Error('Cancelado'); return rpc('anular_asiento', { p_id: id, p_motivo: m }); },
    onSuccess: () => { toast.success('Asiento anulado con su reversión'); qc.invalidateQueries({ queryKey: ['diario'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const tot = (asientos as any[]).flatMap(a => a.lineas).reduce((a, l) => ({ d: a.d + Number(l.debe), h: a.h + Number(l.haber) }), { d: 0, h: 0 });
  return (
    <>
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <select className="select w-48" value={libro} onChange={e => setLibro(e.target.value)}><option value="">Todos los libros</option>{Object.entries(LIBROS).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
        <span className="text-sm text-slate-600">Debe <b className="font-mono">{f2(tot.d)}</b> · Haber <b className="font-mono">{f2(tot.h)}</b></span>
      </div>
      {!asientos.length ? <Empty>Sin asientos en el período</Empty> : (
        <div className="card divide-y divide-surface-750">
          {(asientos as any[]).map(a => (
            <div key={a.id}>
              <button className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm min-h-[48px]" onClick={() => setAbierto(abierto === a.id ? null : a.id)}>
                {abierto === a.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <span className="font-mono font-semibold w-20">{a.libro}-{String(a.numero).padStart(4, '0')}</span>
                <span className="w-20 text-xs">{fecha(a.fecha)}</span>
                <span className="flex-1 truncate">{a.glosa}</span>
                {a.moneda === 'USD' && <Badge tono="azul">US$ · TC {Number(a.tipo_cambio).toFixed(3)}</Badge>}
                {a.estado === 'ANULADO' && <Badge tono="rojo">Anulado</Badge>}
                {a.revierte_a && <Badge tono="violeta">Reversión</Badge>}
              </button>
              {abierto === a.id && (
                <div className="px-4 pb-3 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="text-slate-500"><th className="text-left py-1">Cuenta</th><th className="text-left">Tercero</th><th className="text-left">Documento</th><th className="text-right">Debe</th><th className="text-right">Haber</th></tr></thead>
                    <tbody>{a.lineas.sort((x: any, y: any) => x.item - y.item).map((l: any) => (
                      <tr key={l.id} className="border-t border-surface-750"><td className="py-1 font-mono">{l.cuenta}</td><td>{l.tercero_nombre ?? ''}</td>
                        <td className="font-mono">{l.doc_tipo ? `${l.doc_tipo} ${l.doc_serie ?? ''}-${l.doc_numero ?? ''}` : ''}</td>
                        <td className="text-right font-mono">{Number(l.debe) ? f2(l.debe) : ''}</td><td className="text-right font-mono">{Number(l.haber) ? f2(l.haber) : ''}</td></tr>
                    ))}</tbody>
                  </table>
                  {a.estado === 'REGISTRADO' && !a.revierte_a && puede(rol, ['CONTABILIDAD']) && (
                    <button className="btn-secondary text-xs mt-2 text-red-600" onClick={() => anular.mutate(a.id)}>Anular (asiento de reversión)</button>
                  )}
                  {a.motivo_anulacion && <p className="text-xs text-red-600 mt-1">Motivo: {a.motivo_anulacion}</p>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Balance({ anio }: { anio: number }) {
  const [desde, setDesde] = useState(1); const [hasta, setHasta] = useState(12);
  const { data: filas = [] } = useQuery({ queryKey: ['balance', anio, desde, hasta], queryFn: () => rpc<any[]>('balance_comprobacion', { p_anio: anio, p_mes_desde: desde, p_mes_hasta: hasta }) });
  const t = (filas as any[]).reduce((a, f) => ({ d: a.d + Number(f.debe), h: a.h + Number(f.haber), sd: a.sd + Number(f.saldo_deudor), sa: a.sa + Number(f.saldo_acreedor) }), { d: 0, h: 0, sd: 0, sa: 0 });
  return (
    <>
      <div className="flex gap-2 mb-3 items-end">
        <Field label="Desde mes"><input className="input w-24" type="number" min={1} max={12} value={desde} onChange={e => setDesde(Number(e.target.value))} /></Field>
        <Field label="Hasta mes"><input className="input w-24" type="number" min={1} max={12} value={hasta} onChange={e => setHasta(Number(e.target.value))} /></Field>
        <Badge tono={Math.abs(t.d - t.h) < 0.005 ? 'verde' : 'rojo'}>{Math.abs(t.d - t.h) < 0.005 ? 'Cuadrado' : 'Descuadrado'}</Badge>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-surface-700 text-xs text-slate-500 uppercase"><th className="text-left px-4 py-2">Cuenta</th><th className="text-left">Nombre</th><th className="text-right px-2">Debe</th><th className="text-right px-2">Haber</th><th className="text-right px-2">Saldo deudor</th><th className="text-right px-4">Saldo acreedor</th></tr></thead>
          <tbody>
            {(filas as any[]).map(f => (
              <tr key={f.cuenta} className="table-row"><td className="px-4 py-2 font-mono">{f.cuenta}</td><td className="text-xs">{f.nombre}</td>
                <td className="text-right font-mono px-2">{f2(f.debe)}</td><td className="text-right font-mono px-2">{f2(f.haber)}</td>
                <td className="text-right font-mono px-2">{f2(f.saldo_deudor)}</td><td className="text-right font-mono px-4">{f2(f.saldo_acreedor)}</td></tr>
            ))}
            <tr className="font-bold border-t-2 border-surface-600"><td className="px-4 py-2" colSpan={2}>Totales</td>
              <td className="text-right font-mono px-2">{f2(t.d)}</td><td className="text-right font-mono px-2">{f2(t.h)}</td>
              <td className="text-right font-mono px-2">{f2(t.sd)}</td><td className="text-right font-mono px-4">{f2(t.sa)}</td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function Plan({ anio }: { anio: number }) {
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const [n, setN] = useState({ codigo: '', nombre: '', tipo: 'GASTO', naturaleza: 'D' });
  const [buscar, setBuscar] = useState('');
  // El plan real tiene ~2.500 cuentas por año y la API entrega de a 1.000: se lee por páginas
  const { data: cuentas = [], isLoading } = useQuery({
    queryKey: ['plan', anio],
    queryFn: async () => {
      const todas: any[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await supabase.from('accounts').select('codigo, nombre, tipo, acepta_movimiento, activa, nivel, destino_cargo, destino_abono')
          .eq('anio', anio).eq('activa', true).order('codigo').range(desde, desde + 999);
        if (error) throw error;
        todas.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return todas;
    },
  });
  const nivelDe = (codigo: string) => codigo.includes('.') ? codigo.split('.').length : Math.min(4, Math.max(1, codigo.length - 1));
  const crear = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('accounts').insert({ ...n, anio, nivel: nivelDe(n.codigo), acepta_movimiento: nivelDe(n.codigo) >= 4 });
      if (error) throw error;
    },
    onSuccess: () => { toast.success('Cuenta creada'); setN({ codigo: '', nombre: '', tipo: 'GASTO', naturaleza: 'D' }); qc.invalidateQueries({ queryKey: ['plan'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const q = buscar.trim().toLowerCase();
  const visibles = (cuentas as any[]).filter(c => !q || c.codigo.startsWith(q) || c.nombre.toLowerCase().includes(q));
  return (
    <>
      {puede(rol, ['CONTABILIDAD']) && (
        <div className="card p-4 mb-3 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
          <Field label="Código"><input className="input font-mono" value={n.codigo} placeholder="65.6.1.002" onChange={e => setN({ ...n, codigo: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
          <Field label="Nombre" className="sm:col-span-2"><input className="input" value={n.nombre} onChange={e => setN({ ...n, nombre: e.target.value })} /></Field>
          <Field label="Tipo"><select className="select" value={n.tipo} onChange={e => setN({ ...n, tipo: e.target.value, naturaleza: ['PASIVO', 'PATRIMONIO', 'INGRESO'].includes(e.target.value) ? 'A' : 'D' })}>
            {['ACTIVO', 'PASIVO', 'PATRIMONIO', 'GASTO', 'INGRESO', 'RESULTADO', 'ORDEN'].map(t => <option key={t}>{t}</option>)}</select></Field>
          <button className="btn-primary" disabled={!n.codigo || !n.nombre || crear.isPending} onClick={() => crear.mutate()}>Agregar</button>
        </div>
      )}
      <div className="flex items-center gap-3 mb-3">
        <input className="input max-w-sm" placeholder="Buscar por código (65.6) o nombre…" value={buscar} onChange={e => setBuscar(e.target.value)} />
        <span className="text-xs text-slate-500">{isLoading ? 'Cargando…' : `${visibles.length} de ${cuentas.length} cuentas`}</span>
      </div>
      <div className="card overflow-x-auto"><table className="w-full text-sm"><tbody>
        {visibles.slice(0, 600).map(c => (
          <tr key={c.codigo} className="table-row"><td className="px-4 py-2 font-mono whitespace-nowrap" style={{ paddingLeft: 16 + ((c.nivel ?? nivelDe(c.codigo)) - 1) * 14 }}>{c.codigo}</td>
            <td className={c.acepta_movimiento ? '' : 'font-bold'}>{c.nombre}</td><td className="text-xs text-slate-500">{c.tipo}</td>
            <td className="text-xs text-slate-500 px-4 whitespace-nowrap">{c.destino_cargo ? `Destino: ${c.destino_cargo} / ${c.destino_abono ?? '79.1.0.001'}` : (c.acepta_movimiento ? 'Movimiento' : 'Título')}</td></tr>
        ))}
      </tbody></table></div>
      {visibles.length > 600 && <p className="text-xs text-slate-500 mt-2">Se muestran las primeras 600: escriba en el buscador para acotar.</p>}
      <p className="text-xs text-slate-500 mt-2">Plan de cuentas de M &amp; T AUTO BODY S.A.C., traído del sistema anterior. Las cuentas 9x con destino generan solas su cargo 6x y su abono 79.</p>
    </>
  );
}

function Periodos() {
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const { data: periodos = [] } = useQuery({ queryKey: ['periodos'], queryFn: async () => (await supabase.from('periodos').select('*').order('anio', { ascending: false }).order('mes', { ascending: false })).data ?? [] });
  const cerrar = useMutation({
    mutationFn: (p: any) => rpc('cerrar_periodo', { p_anio: p.anio, p_mes: p.mes }),
    onSuccess: () => { toast.success('Período cerrado'); qc.invalidateQueries({ queryKey: ['periodos'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  if (!periodos.length) return <Empty>Los períodos se abren solos con el primer asiento del mes.</Empty>;
  return (
    <div className="card divide-y divide-surface-750">
      {(periodos as any[]).map(p => (
        <div key={`${p.anio}-${p.mes}`} className="flex items-center gap-3 px-4 py-3 text-sm">
          <span className="font-mono font-semibold w-20">{p.anio}-{String(p.mes).padStart(2, '0')}</span>
          <Badge tono={p.estado === 'CERRADO' ? 'gris' : 'verde'}>{p.estado}</Badge>
          <span className="flex-1 text-xs text-slate-500">{p.cerrado_en ? `Cerrado el ${fecha(p.cerrado_en)}` : ''}</span>
          {p.estado === 'ABIERTO' && puede(rol, ['CONTABILIDAD', 'GERENCIA']) && (
            <button className="btn-secondary text-xs gap-1" onClick={() => window.confirm(`¿Cerrar ${p.anio}-${p.mes}? No se podrá registrar más en ese mes.`) && cerrar.mutate(p)}><Lock size={13} /> Cerrar</button>
          )}
        </div>
      ))}
    </div>
  );
}

const LIBROS_PLE: { codigo: string; nombre: string; detalle: string }[] = [
  { codigo: '050200', nombre: '5.2 Diario de Formato Simplificado', detalle: 'El que corresponde a una MYPE: reemplaza al 5.1 y al 6.1.' },
  { codigo: '050400', nombre: '5.4 Plan contable del simplificado', detalle: 'Acompaña al Diario Simplificado.' },
  { codigo: '050100', nombre: '5.1 Libro Diario', detalle: 'Todos los asientos del mes (enero incluye la apertura).' },
  { codigo: '050300', nombre: '5.3 Plan contable utilizado', detalle: 'Acompaña al Libro Diario.' },
  { codigo: '060100', nombre: '6.1 Libro Mayor', detalle: 'Movimientos del mes ordenados por cuenta.' },
];

/** Libros electrónicos que genera el sistema. Ventas y compras se llevan por SIRE (SUNAT los arma desde los comprobantes). */
function LibrosPle({ anio, mes }: { anio: number; mes: number }) {
  const [bajando, setBajando] = useState('');
  const { data: empresa } = useQuery({ queryKey: ['empresa'], queryFn: () => leerSetting<any>('empresa', {}) });
  const descargar = async (codigo: string) => {
    setBajando(codigo);
    try {
      const lineas: string[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await supabase.rpc('ple_libro', { p_anio: anio, p_mes: mes, p_libro: codigo }).order('orden').range(desde, desde + 999);
        if (error) throw error;
        lineas.push(...((data as any[]) ?? []).map(r => r.linea));
        if (!data || data.length < 1000) break;
      }
      // Sin tildes ni ñ: el validador PLE trabaja en ASCII
      const texto = lineas.map(l => l.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, ' ')).join('\r\n') + (lineas.length ? '\r\n' : '');
      const conDatos = lineas.length ? '1' : '0';
      const nombre = `LE${empresa?.ruc ?? '00000000000'}${anio}${String(mes).padStart(2, '0')}00${codigo}001${conDatos}11.txt`;
      const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
      const a = document.createElement('a'); a.href = url; a.download = nombre; a.click(); URL.revokeObjectURL(url);
      toast.success(`${nombre} · ${lineas.length} línea(s)`);
    } catch (e: any) {
      toast.error(e.message);
    } finally { setBajando(''); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="card p-4 text-sm text-slate-600">
        Período <b>{String(mes).padStart(2, '0')}/{anio}</b>. Archivos en el formato del PLE de SUNAT, listos para validar con el programa PLE antes de enviarlos.
        Los registros de ventas y compras <b>no</b> se generan aquí: se llevan por SIRE, que SUNAT arma desde los comprobantes electrónicos.
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {LIBROS_PLE.map(l => (
          <div key={l.codigo} className="card p-4 flex flex-col gap-2">
            <p className="font-semibold">{l.nombre}</p>
            <p className="text-xs text-slate-500 flex-1">{l.detalle}</p>
            <button className="btn-primary gap-2" disabled={!!bajando} onClick={() => descargar(l.codigo)}>
              <Download size={16} /> {bajando === l.codigo ? 'Generando…' : 'Descargar .txt'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const TABS = [
  { id: 'desempeno', label: 'Desempeño' }, { id: 'cajabancos', label: 'Libro caja y bancos' }, { id: 'asientos', label: 'Asientos diarios' }, { id: 'simplificado', label: 'Diario simplificado' },
  { id: 'diario', label: 'Todos los asientos' }, { id: 'reportes', label: 'Reportes' }, { id: 'daot', label: 'DAOT' }, { id: 'balance', label: 'Balance de comprobación' },
  { id: 'plan', label: 'Plan de cuentas' }, { id: 'periodos', label: 'Períodos' }, { id: 'ple', label: 'Libros PLE' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function ContabilidadPage() {
  const hoy = new Date();
  const [tab, setTab] = useState<Tab>('desempeno');
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  return (
    <Page>
      <PageHeader title="Contabilidad" subtitle="Desempeño, libros y reportes">
        <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />
      </PageHeader>
      <Tabs value={tab} onChange={setTab} opciones={[...TABS]} />
      {tab === 'desempeno' && <Desempeno anio={anio} mes={mes} />}
      {tab === 'cajabancos' && <LibroCajaBancos anio={anio} mes={mes} />}
      {tab === 'asientos' && <AsientosDiarios anio={anio} mes={mes} />}
      {tab === 'simplificado' && <DiarioSimplificado anio={anio} mes={mes} irA={setTab} />}
      {tab === 'daot' && <Daot anio={anio} />}
      {tab === 'diario' && <Diario anio={anio} mes={mes} />}
      {tab === 'reportes' && <ReportesContables anio={anio} mes={mes} />}
      {tab === 'balance' && <Balance anio={anio} />}
      {tab === 'plan' && <Plan anio={anio} />}
      {tab === 'periodos' && <Periodos />}
      {tab === 'ple' && <LibrosPle anio={anio} mes={mes} />}
    </Page>
  );
}

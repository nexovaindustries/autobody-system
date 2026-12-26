import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { FileUp } from 'lucide-react';
import { rpc, dinero, hoyLima } from '@/lib/db';
import { detectarBanco, leerExcel, movimientosBanco, type ColBanco, type MovBanco } from '@/lib/importar';
import { Badge, Field, Modal } from '@/components/ui/kit';
import { BuscadorCuenta, BuscadorTercero, NombreCuenta } from '@/components/ui/Buscador';
import AvisoAnterior from '@/components/contabilidad/AvisoAnterior';
import { dma } from '@/components/contabilidad/TablaReporte';
import { refrescarLibros } from '@/components/contabilidad/Asientos';

type Fila = MovBanco & { contra: string; doc: string; nombre: string; usar: boolean; estado: string; mensaje: string | null };
interface Resp { lote: string | null; registrados: number; filas: { i: number; estado: string; mensaje: string | null; contra: string }[] }
const COLS: [ColBanco, string][] = [['fecha', 'Fecha'], ['concepto', 'Concepto'], ['debe', 'Debe / cargo'], ['haber', 'Haber / abono'], ['importe', 'Importe con signo'], ['operacion', 'N° de operación']];
const TONO: Record<string, 'verde' | 'gris' | 'ambar' | 'rojo' | 'azul'> = { NUEVO: 'azul', REPETIDO: 'gris', POSIBLE: 'ambar', ERROR: 'rojo', REGISTRADO: 'verde' };
const TEXTO: Record<string, string> = { NUEVO: 'Nuevo', REPETIDO: 'Ya registrado', POSIBLE: 'Quizá repetido', ERROR: 'No se puede', REGISTRADO: 'Registrado' };

/** Movimientos del banco desde Excel: abonos a 12.2 anticipos de clientes y cargos a 42.2 anticipos a proveedores, para conciliar después. */
export default function ImportarBanco({ anio, onClose }: { anio: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [cuenta, setCuenta] = useState(''), [moneda, setMoneda] = useState('PEN'), [invertido, setInvertido] = useState(false);
  const [hoja, setHoja] = useState<{ nombre: string; g: any[][]; cab: number } | null>(null), [col, setCol] = useState<Record<ColBanco, number> | null>(null);
  const [filas, setFilas] = useState<Fila[]>([]), [lote, setLote] = useState<string | null>(null);
  const leer = async (fl: File) => { try { const g = await leerExcel(fl), d = detectarBanco(g); setHoja({ nombre: fl.name, g, cab: d.cab }); setCol(d.col); setFilas([]); setLote(null); } catch (e: any) { toast.error(e.message); } };
  const movs = hoja && col ? movimientosBanco(hoja.g, hoja.cab, col, invertido) : [];
  const enviar = (fs: Fila[], simular: boolean) => rpc<Resp>('importar_banco', { p: { cuenta, moneda, simular, filas: fs.map(x => ({ fecha: x.fecha, tipo: x.tipo, monto: x.monto, concepto: x.concepto, operacion: x.operacion, contra: x.contra || null, tercero_doc: x.doc || null, tercero_nombre: x.nombre || null, forzar: x.estado === 'POSIBLE' && x.usar })) } });
  const revisar = useMutation({
    mutationFn: async () => { const fs: Fila[] = movs.map(x => ({ ...x, contra: '', doc: '', nombre: '', usar: true, estado: '', mensaje: null })); const r = await enviar(fs, true); return fs.map((x, i) => ({ ...x, contra: r.filas[i].contra, estado: r.filas[i].estado, mensaje: r.filas[i].mensaje, usar: r.filas[i].estado === 'NUEVO' })); },
    onSuccess: setFilas, onError: (e: any) => toast.error(e.message),
  });
  const grabar = useMutation({
    mutationFn: async () => { const ix = filas.map((x, i) => (x.usar ? i : -1)).filter(i => i >= 0); return { ix, r: await enviar(ix.map(i => filas[i]), false) }; },
    onSuccess: ({ ix, r }) => {
      setLote(r.lote); setFilas(fs => fs.map((x, i) => { const k = ix.indexOf(i); return k < 0 ? x : { ...x, estado: r.filas[k].estado, mensaje: r.filas[k].mensaje, usar: false }; })); refrescarLibros(qc); qc.invalidateQueries({ queryKey: ['meses-anterior'] });
      const mal = ix.length - r.registrados; if (r.registrados) toast.success(`${r.registrados} movimiento(s) registrados${mal ? `; ${mal} no se pudo` : ''}`); else toast.error('No se registró ninguno: revise el motivo en cada fila');
    }, onError: (e: any) => toast.error(e.message),
  });
  const deshacer = useMutation({ mutationFn: (m: string) => rpc<number>('anular_lote_banco', { p_lote: lote, p_motivo: m }), onSuccess: k => { toast.success(`${k} movimiento(s) anulados con su reversión`); refrescarLibros(qc); onClose(); }, onError: (e: any) => toast.error(e.message) });
  const set = (i: number, c: Partial<Fila>) => setFilas(fs => fs.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const sel = filas.filter(x => x.usar), suma = (t: string, fs: MovBanco[]) => fs.filter(x => x.tipo === t).reduce((a, x) => a + x.monto, 0);
  const titulos = hoja?.g[hoja.cab] ?? [], ancho = Math.max(0, ...(hoja?.g.slice(0, 60).map(r => r.length) ?? [])), listo = /^10\..*\d{3}$/.test(cuenta) && movs.length > 0;
  return (
    <Modal title="Importar movimientos del banco" onClose={onClose} ancho="max-w-6xl">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <Field label="Cuenta del banco" className="col-span-2"><BuscadorCuenta valor={cuenta} anio={anio} clase="CAJA" disabled={filas.length > 0} onTexto={setCuenta} onElegir={c => { setCuenta(c.codigo); if (/M\/?E|DOLAR|US\$/i.test(c.nombre)) setMoneda('USD'); }} /><NombreCuenta codigo={cuenta} anio={anio} /></Field>
        <Field label="Moneda"><select className="select" value={moneda} disabled={filas.length > 0} onChange={e => setMoneda(e.target.value)}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        <label className="btn-secondary gap-2 cursor-pointer"><FileUp size={16} /> {hoja ? 'Cambiar archivo' : 'Elegir Excel'}<input type="file" accept=".xls,.xlsx,.csv" className="hidden" onChange={e => { const fl = e.target.files?.[0]; if (fl) leer(fl); e.target.value = ''; }} /></label>
      </div>
      {hoja && col && !filas.length && <>
        <p className="label mt-4">Columnas del archivo · {hoja.nombre}</p>
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">{COLS.map(([k, t]) => <Field key={k} label={t}><select className="select text-xs" value={col[k]} onChange={e => setCol({ ...col, [k]: Number(e.target.value) })}><option value={-1}>(no tiene)</option>{Array.from({ length: ancho }, (_, i) => <option key={i} value={i}>{String(titulos[i] ?? '').slice(0, 30) || `Columna ${i + 1}`}</option>)}</select></Field>)}</div>
        <label className="flex items-center gap-2 text-sm min-h-[44px] mt-1"><input type="checkbox" className="w-5 h-5" checked={invertido} onChange={e => setInvertido(e.target.checked)} /> En este archivo el dinero que entra está en la columna Debe</label>
        {movs.length > 0 ? <>
          <p className="text-sm">Encontré <b>{movs.length}</b> movimientos, del {dma(movs.reduce((a, x) => (x.fecha < a ? x.fecha : a), movs[0].fecha))} al {dma(movs.reduce((a, x) => (x.fecha > a ? x.fecha : a), movs[0].fecha))}: <b className="text-green-700">entran {dinero(suma('INGRESO', movs), moneda)}</b> y <b className="text-red-700">salen {dinero(suma('EGRESO', movs), moneda)}</b>. Compruébelo con el banco antes de seguir; si están al revés, marque la casilla.</p>
          <ul className="text-xs mt-2 divide-y divide-surface-750 card px-3">{movs.slice(0, 4).map((x, i) => <li key={i} className="py-1.5 flex gap-3"><span className="font-mono">{dma(x.fecha)}</span><span className="flex-1 truncate">{x.concepto}</span><span className="font-mono text-slate-500">{x.operacion}</span><span className={`font-mono font-semibold ${x.tipo === 'INGRESO' ? 'text-green-700' : 'text-red-700'}`}>{x.tipo === 'INGRESO' ? '+' : '−'}{dinero(x.monto, moneda)}</span></li>)}</ul></>
          : <p className="text-sm text-amber-700">No encuentro movimientos: indique arriba qué columna es la fecha y cuáles los importes.</p>}
      </>}
      {filas.length > 0 && <>
        <AvisoAnterior periodos={(lote ? [] : sel).map(x => x.fecha.slice(0, 7).replace('-', ''))} />
        <p className="text-xs text-slate-500 my-3">Los ingresos van a anticipos de clientes (12.2) y los egresos a anticipos a proveedores (42.2), para cruzarlos después con sus facturas. Puede cambiar la cuenta de una comisión o un impuesto, e indicar el RUC si ya lo sabe.</p>
        <div className="card overflow-auto max-h-[46vh]"><table className="w-full text-xs min-w-[980px]">
          <thead className="sticky top-0 bg-white z-[1]"><tr className="text-[10px] uppercase text-slate-500 border-b border-surface-700 text-left"><th className="p-2"><input type="checkbox" className="w-4 h-4" aria-label="Marcar todos los nuevos" checked={sel.length > 0 && filas.every(x => x.usar || x.estado !== 'NUEVO')} onChange={e => setFilas(fs => fs.map(x => (x.estado === 'NUEVO' ? { ...x, usar: e.target.checked } : x)))} /></th><th>Fecha</th><th>Concepto</th><th>Operación</th><th className="text-right pr-3">Importe</th><th className="w-44">Cuenta contable</th><th className="w-60">Cliente o proveedor</th><th className="px-2">Estado</th></tr></thead>
          <tbody>{filas.map((x, i) => { const fijo = ['REGISTRADO', 'REPETIDO'].includes(x.estado); return (
            <tr key={i} className={`table-row ${fijo ? 'opacity-60' : ''}`}><td className="p-2"><input type="checkbox" className="w-4 h-4" checked={x.usar} disabled={fijo} aria-label={`Importar ${x.concepto}`} onChange={e => set(i, { usar: e.target.checked })} /></td>
              <td className="font-mono whitespace-nowrap">{dma(x.fecha)}</td><td className="max-w-[240px]">{x.concepto}</td><td className="font-mono">{x.operacion}</td><td className={`text-right pr-3 font-mono font-semibold whitespace-nowrap ${x.tipo === 'INGRESO' ? 'text-green-700' : 'text-red-700'}`}>{x.tipo === 'INGRESO' ? '+' : '−'}{dinero(x.monto, moneda)}</td>
              <td className="py-1 pr-2">{fijo ? <span className="font-mono">{x.contra}</span> : <BuscadorCuenta valor={x.contra} anio={Number(x.fecha.slice(0, 4))} onTexto={v => set(i, { contra: v })} onElegir={c => set(i, { contra: c.codigo })} />}</td>
              <td className="py-1">{fijo ? x.nombre : <BuscadorTercero valor={x.nombre} ambito={x.tipo === 'INGRESO' ? 'CLIENTE' : 'PROVEEDOR'} placeholder="Opcional" onTexto={v => set(i, { nombre: v, doc: '' })} onElegir={t => set(i, { nombre: t.nombre, doc: t.doc })} />}</td>
              <td className="px-2"><Badge tono={TONO[x.estado]}>{TEXTO[x.estado]}</Badge>{x.mensaje && <span className="block text-[11px] text-slate-500 max-w-[190px]">{x.mensaje}</span>}</td></tr>); })}</tbody></table></div>
      </>}
      <div className="flex flex-wrap items-center justify-end gap-2 mt-4 border-t border-surface-700 pt-4">
        {filas.length > 0 && !lote && <p className="mr-auto text-sm">{sel.length} de {filas.length} marcados · entran <b className="font-mono">{dinero(suma('INGRESO', sel), moneda)}</b> · salen <b className="font-mono">{dinero(suma('EGRESO', sel), moneda)}</b></p>}
        {lote && <button className="btn-secondary text-red-600 mr-auto" disabled={deshacer.isPending} onClick={() => { const m = window.prompt('Motivo para deshacer toda esta importación'); if (m?.trim()) deshacer.mutate(m); }}>Deshacer esta importación</button>}
        {filas.length > 0 && !lote && <button className="btn-secondary" onClick={() => setFilas([])}>Volver</button>}
        <button className="btn-secondary" onClick={onClose}>{lote ? 'Cerrar' : 'Cancelar'}</button>
        {!filas.length ? <button className="btn-primary" disabled={!listo || revisar.isPending} onClick={() => revisar.mutate()}>{revisar.isPending ? 'Revisando…' : 'Revisar'}</button>
          : !lote && <button className="btn-primary" disabled={!sel.length || grabar.isPending} onClick={() => (sel.some(x => x.fecha > hoyLima()) ? toast.error('Hay movimientos con fecha futura') : grabar.mutate())}>{grabar.isPending ? 'Registrando…' : `Registrar ${sel.length}`}</button>}
      </div>
    </Modal>
  );
}

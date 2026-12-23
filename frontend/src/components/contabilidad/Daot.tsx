import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Download } from 'lucide-react';
import { rpc, fecha } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { Tabs, Field, Empty, Tabla, Modal } from '@/components/ui/kit';
import { f2 } from '@/components/contabilidad/AsientoLineas';

type Reporte = 'CR' | 'CD' | 'VR' | 'VD';
const REPORTES: Record<Reporte, string> = { CR: 'Compras resumen', CD: 'Compras por proveedor', VR: 'Ventas resumen', VD: 'Ventas por cliente' };
const n = (v: any) => Number(v) || 0;
// Mínimo = 2 UIT del ejercicio. Se puede cambiar en pantalla
const UIT: Record<number, number> = { 2024: 5150, 2025: 5350, 2026: 5500 };
const minimoDe = (anio: number) => String(2 * (UIT[anio] ?? (anio > 2026 ? UIT[2026] : UIT[2024])));

export default function Daot({ anio: anioInicial }: { anio: number }) {
  const [rep, setRep] = useState<Reporte>('CR');
  const [anio, setAnio] = useState(anioInicial);
  const [minimo, setMinimo] = useState(minimoDe(anioInicial));
  const [aplicado, setAplicado] = useState({ anio, minimo: n(minimo) });
  const [ver, setVer] = useState<any | null>(null);
  useEffect(() => { const t = setTimeout(() => { if (anio > 2000) setAplicado({ anio, minimo: n(minimo) }); }, 500); return () => clearTimeout(t); }, [anio, minimo]);
  const tipo = rep[0] === 'C' ? 'COMPRAS' : 'VENTAS', resumen = rep[1] === 'R', quien = tipo === 'COMPRAS' ? 'Proveedor' : 'Cliente';
  const args = { p_anio: aplicado.anio, p_tipo: tipo, p_minimo: aplicado.minimo };
  const { data = [], isFetching, error } = useQuery({ queryKey: ['daot', rep, aplicado], queryFn: () => rpc<any[]>(resumen ? 'daot_resumen' : 'daot_detalle', args) });
  const { data: detalle = [], isFetching: cargando } = useQuery({ queryKey: ['daot', 'doc', tipo, aplicado, ver?.doc], enabled: !!ver, queryFn: () => rpc<any[]>('daot_detalle', { ...args, p_doc: ver.doc }) });
  const t = data.reduce((a, x) => ({ base: a.base + n(x.base), igv: a.igv + n(x.igv), total: a.total + n(x.total) }), { base: 0, igv: 0, total: 0 });
  const monto = (k: string) => (x: any) => <span className="font-mono whitespace-nowrap">{f2(x[k])}</span>;
  const montos = [{ titulo: 'Base sin IGV', celda: monto('base'), className: 'text-right' }, { titulo: 'IGV', celda: monto('igv'), className: 'text-right' }, { titulo: 'Total', celda: monto('total'), className: 'text-right' }];
  const docs = [{ titulo: 'Fecha', celda: (x: any) => fecha(x.fecha) }, { titulo: 'Comprobante', celda: (x: any) => <span className="font-mono text-xs">{x.comprobante}</span> }, { titulo: 'Voucher', celda: (x: any) => <span className="font-mono text-xs">{x.voucher}</span> }];
  const excel = () => exportarExcel(`DAOT ${REPORTES[rep]} ${aplicado.anio}.xlsx`, [{ nombre: REPORTES[rep], anchos: resumen ? [14, 44, 14, 15, 15, 15] : [14, 44, 11, 20, 12, 15, 15, 15], filas: [
    [`DAOT ${aplicado.anio} · ${REPORTES[rep].toUpperCase()} · más de S/ ${f2(aplicado.minimo)} sin IGV`],
    resumen ? ['Documento', quien, 'Comprobantes', 'Base sin IGV', 'IGV', 'Total'] : ['Documento', quien, 'Fecha', 'Comprobante', 'Voucher', 'Base sin IGV', 'IGV', 'Total'],
    ...data.map(x => resumen ? [x.doc ?? '', x.nombre ?? '', String(x.comprobantes), n(x.base), n(x.igv), n(x.total)] : [x.doc ?? '', x.nombre ?? '', fecha(x.fecha), x.comprobante, x.voucher, n(x.base), n(x.igv), n(x.total)]),
    [...(resumen ? ['', 'TOTAL', ''] : ['', 'TOTAL', '', '', '']), t.base, t.igv, t.total]] }]).catch(e => toast.error(e.message));
  return (
    <>
      <Tabs value={rep} onChange={setRep} opciones={(Object.keys(REPORTES) as Reporte[]).map(id => ({ id, label: REPORTES[id] }))} />
      <div className="flex flex-wrap gap-3 items-end mb-3">
        <Field label="Ejercicio"><input className="input w-28" type="number" value={anio} onChange={e => { const a = Number(e.target.value); setAnio(a); setMinimo(minimoDe(a)); }} /></Field>
        <Field label="Más de (S/, sin IGV)"><input className="input w-36 text-right font-mono" type="number" value={minimo} onChange={e => setMinimo(e.target.value)} /></Field>
        <p className="text-sm text-slate-600 min-h-[44px] flex items-center">Base {f2(t.base)} · IGV {f2(t.igv)} · Total {f2(t.total)}</p>
        <button className="btn-secondary gap-1 ml-auto" disabled={!data.length} onClick={excel}><Download size={16} /> Excel</button>
      </div>
      <p className="text-xs text-slate-500 mb-3">El mínimo propuesto son 2 UIT por tercero al año: confírmelo con la norma vigente antes de declarar. Los recibos por honorarios no están separados. Las notas de crédito restan.</p>
      {error ? <Empty>{(error as Error).message}</Empty> : isFetching ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={data.map((x, i) => ({ ...x, i }))} clave={(x: any) => String(x.i)} vacio={`Ningún ${quien.toLowerCase()} supera el mínimo`} onFila={resumen ? (x: any) => setVer(x) : undefined}
          columnas={[
            { titulo: 'Documento', celda: (x: any) => <span className="font-mono text-xs">{x.doc ?? '—'}</span> },
            { titulo: quien, celda: (x: any) => <span className="text-xs font-medium">{x.nombre ?? 'Sin nombre'}</span> },
            ...(resumen ? [{ titulo: 'Comprobantes', celda: (x: any) => x.comprobantes, className: 'text-right' }] : docs), ...montos]} />
      )}
      {ver && <Modal title={`${ver.nombre ?? ver.doc} · ${aplicado.anio}`} onClose={() => setVer(null)} ancho="max-w-4xl">{cargando ? <p className="text-sm text-slate-500">Cargando…</p> : <Tabla filas={detalle.map((x, i) => ({ ...x, i }))} clave={(x: any) => String(x.i)} columnas={[...docs, ...montos]} />}</Modal>}
    </>
  );
}

import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { FileUp } from 'lucide-react';
import { rpc, dinero } from '@/lib/db';
import { leerSire, leerTextos, type CompraSire } from '@/lib/importar';
import { Badge, Field, Modal } from '@/components/ui/kit';
import { BuscadorCuenta } from '@/components/ui/Buscador';
import AvisoAnterior from '@/components/contabilidad/AvisoAnterior';
import { MESES, dma } from '@/components/contabilidad/TablaReporte';
import { refrescarLibros } from '@/components/contabilidad/Asientos';

type Fila = CompraSire & { cuenta: string; usar: boolean; estado: string; mensaje: string };
const TONO: Record<string, 'verde' | 'gris' | 'ambar' | 'rojo' | 'azul'> = { NUEVA: 'azul', REGISTRADA: 'gris', ANTERIOR: 'gris', REPETIDA: 'ambar', ERROR: 'rojo', OK: 'verde' };
const TEXTO: Record<string, string> = { NUEVA: 'Nueva', REGISTRADA: 'Ya registrada', ANTERIOR: 'En el sistema anterior', REPETIDA: 'Repetida en el archivo', ERROR: 'No se registró', OK: 'Registrada' };
const LOTE = 50;
const claseDe = (c: string) => (/^(2[0-9]|60)/.test(c) ? 'ALMACEN' : /^3/.test(c) ? 'ACTIVO' : 'GASTO');
const pct = (x: CompraSire) => [18, 10.5, 10, 8].find(p => Math.abs(p - x.igv_pct) < 0.4) ?? (x.igv_pct || 18);

/** Compras desde la propuesta o el registro del SIRE (txt o zip de SUNAT). */
export default function ImportarSire({ anio, mes, onClose }: { anio: number; mes: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [filas, setFilas] = useState<Fila[]>([]), [per, setPer] = useState({ anio, mes }), [comun, setComun] = useState('90.5.1.023'), [avance, setAvance] = useState(0), [hecho, setHecho] = useState(false);
  const leer = useMutation({
    mutationFn: async (fs: File[]) => {
      const xs = leerSire((await Promise.all(fs.map(leerTextos))).flat());
      const r = await rpc<{ i: number; estado: string; cuenta: string | null }[]>('compras_revisar', { p_filas: xs.map(x => ({ ruc: x.ruc, doc_tipo: x.doc_tipo, serie: x.serie, numero: x.numero })) });
      return xs.map((x, i) => ({ ...x, cuenta: r[i].cuenta ?? '', estado: r[i].estado, mensaje: '', usar: r[i].estado === 'NUEVA' && !x.aviso }));
    },
    onSuccess: xs => { setFilas(xs); setHecho(false); const p = xs[0].periodo; if (/^\d{6}$/.test(p)) setPer({ anio: Number(p.slice(0, 4)), mes: Number(p.slice(4)) }); },
    onError: (e: any) => toast.error(e.message),
  });
  const cuerpo = (x: Fila) => {
    const cuenta = x.cuenta || comun, gravada = x.base > 0;
    return { periodo_anio: per.anio, periodo_mes: per.mes, clase: claseDe(cuenta), igv_pct: gravada ? pct(x) : 0, fecha_emision: x.fecha, fecha_vencimiento: x.vence && x.vence >= x.fecha ? x.vence : null, moneda: x.moneda, tipo_cambio: x.moneda === 'USD' ? x.tc : null,
      proveedor: { ruc: x.ruc, razon_social: x.razon, tipo_doc: x.tipo_doc }, afectacion: !gravada ? 'NO_GRAVADA' : x.no_gravado > 0 ? 'MIXTA' : 'GRAVADA', doc_tipo: x.doc_tipo, serie: x.serie, numero: x.numero,
      ...(x.ref_numero ? { ref_doc_tipo: x.ref_tipo, ref_serie: x.ref_serie, ref_numero: x.ref_numero, ref_fecha: x.ref_fecha || null } : {}), cuenta_gasto: cuenta, base: x.base, no_gravado: x.no_gravado, igv: x.igv, total: x.total, items: [] };
  };
  const grabar = useMutation({
    mutationFn: async () => {
      // Las notas de crédito al final: así su factura ya está registrada
      const ix = filas.map((x, i) => (x.usar ? i : -1)).filter(i => i >= 0).sort((a, z) => Number(filas[a].doc_tipo === '07') - Number(filas[z].doc_tipo === '07') || a - z);
      let ok = 0; setAvance(0);
      for (let k = 0; k < ix.length; k += LOTE) {
        const parte = ix.slice(k, k + LOTE), r = await rpc<{ i: number; ok: boolean; voucher?: string; mensaje?: string }[]>('importar_compras', { p_filas: parte.map(i => cuerpo(filas[i])) });
        ok += r.filter(x => x.ok).length; setAvance(k + parte.length);
        setFilas(fs => fs.map((x, i) => { const j = parte.indexOf(i); return j < 0 ? x : { ...x, usar: false, estado: r[j].ok ? 'OK' : 'ERROR', mensaje: r[j].ok ? `RC-${r[j].voucher}` : r[j].mensaje ?? '' }; }));
      }
      return { ok, mal: ix.length - ok };
    },
    onSuccess: r => { setHecho(true); if (r.ok) toast.success(`${r.ok} compra(s) registradas${r.mal ? `; ${r.mal} con error` : ''}`); else toast.error('No se registró ninguna: revise el motivo en cada fila'); },
    onError: (e: any) => toast.error(`Se interrumpió: ${e.message}. Vuelva a leer el archivo: lo ya registrado no se repite.`),
    onSettled: () => { refrescarLibros(qc); qc.invalidateQueries({ queryKey: ['proveedores'] }); },
  });
  const set = (i: number, c: Partial<Fila>) => setFilas(fs => fs.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const sel = filas.filter(x => x.usar), suma = (k: 'base' | 'igv' | 'total') => sel.reduce((a, x) => a + (x.doc_tipo === '07' ? -1 : 1) * (x[k] as number) * (x.moneda === 'USD' ? x.tc : 1), 0), sinCuenta = sel.filter(x => !x.cuenta).length;
  return (
    <Modal title="Importar compras del SIRE" onClose={onClose} ancho="max-w-6xl">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <label className="btn-secondary gap-2 cursor-pointer col-span-2 lg:col-span-1"><FileUp size={16} /> {leer.isPending ? 'Leyendo…' : filas.length ? 'Otro archivo' : 'Elegir .txt o .zip'}<input type="file" multiple accept=".txt,.zip,.csv" className="hidden" onChange={e => { const fs = [...(e.target.files ?? [])]; if (fs.length) leer.mutate(fs); e.target.value = ''; }} /></label>
        {filas.length > 0 && <><Field label="Registrar en el mes"><select className="select" value={per.mes} onChange={e => setPer({ ...per, mes: Number(e.target.value) })}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field><Field label="Año"><input className="input" type="number" value={per.anio} onChange={e => setPer({ ...per, anio: Number(e.target.value) })} /></Field>
          <Field label="Cuenta para las que no tienen" className="col-span-2"><BuscadorCuenta valor={comun} anio={per.anio} onTexto={setComun} onElegir={c => setComun(c.codigo)} /></Field></>}
      </div>
      {!filas.length ? <p className="text-sm text-slate-600 mt-4 max-w-2xl">En SUNAT, dentro del SIRE, descargue la propuesta o el registro de compras (RCE) del mes y súbalo aquí tal como viene. Antes de grabar verá cada comprobante, cuáles ya están registrados y qué cuenta de gasto usa siempre ese proveedor.</p> : <>
        {!hecho && <AvisoAnterior periodos={sel.length ? [`${per.anio}${String(per.mes).padStart(2, '0')}`] : []} />}
        <div className="card overflow-auto max-h-[52vh] mt-3"><table className="w-full text-xs min-w-[1040px]">
          <thead className="sticky top-0 bg-white z-[1]"><tr className="text-[10px] uppercase text-slate-500 border-b border-surface-700 text-left"><th className="p-2"><input type="checkbox" className="w-4 h-4" aria-label="Marcar todas las nuevas" checked={sel.length > 0} onChange={e => setFilas(fs => fs.map(x => ({ ...x, usar: e.target.checked && x.estado === 'NUEVA' && !x.aviso })))} /></th><th>Fecha</th><th>Comprobante</th><th>Proveedor</th><th className="text-right">Base</th><th className="text-right pl-3">No gravado</th><th className="text-right">IGV</th><th className="text-right pr-3">Total</th><th className="w-44">Cuenta de gasto</th><th className="px-2">Estado</th></tr></thead>
          <tbody>{filas.map((x, i) => { const libre = ['NUEVA', 'ERROR'].includes(x.estado) && !x.aviso, m = (v: number) => (v ? dinero(v, x.moneda) : '–'); return (
            <tr key={i} className={`table-row ${libre ? '' : 'opacity-60'}`}><td className="p-2"><input type="checkbox" className="w-4 h-4" checked={x.usar} disabled={!libre} aria-label={`Importar ${x.serie}-${x.numero}`} onChange={e => set(i, { usar: e.target.checked })} /></td>
              <td className="font-mono whitespace-nowrap pr-2">{dma(x.fecha)}</td><td className="font-mono whitespace-nowrap pr-2">{x.doc_tipo} {x.serie}-{x.numero}</td><td className="max-w-[230px] py-1">{x.razon}<span className="block text-slate-500 font-mono">{x.ruc}</span></td>
              <td className="text-right pl-3 font-mono whitespace-nowrap">{m(x.base)}</td><td className="text-right pl-3 font-mono whitespace-nowrap">{m(x.no_gravado)}</td><td className="text-right pl-3 font-mono whitespace-nowrap">{m(x.igv)}</td><td className="text-right px-3 font-mono font-semibold whitespace-nowrap">{m(x.total)}{x.moneda === 'USD' && <span className="block font-normal text-slate-500">T.C. {x.tc}</span>}</td>
              <td className="py-1">{libre && <BuscadorCuenta valor={x.cuenta} anio={per.anio} placeholder={comun} onTexto={v => set(i, { cuenta: v })} onElegir={c => set(i, { cuenta: c.codigo })} />}</td>
              <td className="px-2"><Badge tono={x.aviso ? 'rojo' : TONO[x.estado]}>{x.aviso ? 'Revisar' : TEXTO[x.estado]}</Badge>{(x.aviso || x.mensaje || x.detraccion) && <span className="block text-[11px] text-slate-500 max-w-[200px]">{[x.aviso, x.mensaje, x.detraccion && 'Lleva detracción: complétela en la compra'].filter(Boolean).join(' · ')}</span>}</td></tr>); })}</tbody></table></div>
      </>}
      <div className="flex flex-wrap items-center justify-end gap-2 mt-4 border-t border-surface-700 pt-4">
        {sel.length > 0 && <p className="mr-auto text-sm">{sel.length} de {filas.length} · base <b className="font-mono">{dinero(suma('base'))}</b> · IGV <b className="font-mono">{dinero(suma('igv'))}</b> · total <b className="font-mono">{dinero(suma('total'))}</b>{sinCuenta > 0 && <span className="block text-xs text-slate-500">{sinCuenta} irá(n) a la cuenta común {comun}</span>}</p>}
        <button className="btn-secondary" onClick={onClose}>{hecho ? 'Cerrar' : 'Cancelar'}</button>
        {filas.length > 0 && <button className="btn-primary" disabled={!sel.length || (sinCuenta > 0 && !comun) || grabar.isPending} onClick={() => grabar.mutate()}>{grabar.isPending ? `Registrando ${avance} de ${sel.length + avance}…` : `Registrar ${sel.length} compra(s)`}</button>}
      </div>
    </Modal>
  );
}

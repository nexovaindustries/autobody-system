import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { CalendarClock, FileUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima, leerSetting } from '@/lib/db';
import { TIPOS_DOC_ID } from '@/lib/documentos';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Page, PageHeader, Modal, Tabla, Badge, Field, SelectorMes } from '@/components/ui/kit';
import { CampoTC } from '@/components/ui/TipoCambio';
import ImportarSire from '@/components/contabilidad/ImportarSire';
import { BuscadorCuenta, BuscadorTercero, NombreCuenta, type ClaseCuenta, type Tercero } from '@/components/ui/Buscador';
import { AsientoLineas, PanelCuentas, r2, totales, TIPOS_DOC, type LineaAsiento } from '@/components/contabilidad/AsientoLineas';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Item = { part_id: string; descripcion: string; cantidad: string; costo_unitario: string };
const n = (v: any) => Number(v) || 0;
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CLASES: [ClaseCuenta, string][] = [['GASTO', 'Gastos'], ['ALMACEN', 'Almacén'], ['ACTIVO', 'Activos']];
const AFECTACIONES = [['GRAVADA', 'Gravada con IGV'], ['MIXTA', 'Gravada y no gravada'], ['NO_GRAVADA', 'No gravada / inafecta'], ['EXONERADA', 'Exonerada']];
const GASTO_DEFECTO = '90.5.1.023';
const masDias = (f: string, d: number) => { const x = new Date(`${f}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const entreDias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const nueva = (anio?: number, mes?: number) => {
  const hoy = hoyLima();
  return {
    periodo_anio: anio ?? Number(hoy.slice(0, 4)), periodo_mes: mes ?? Number(hoy.slice(5, 7)), clase: 'GASTO' as ClaseCuenta, igv_pct: '18',
    fecha_emision: hoy, plazo_dias: '', fecha_vencimiento: '', tipo_cambio: '', moneda: 'PEN', prov_tipo: '6', ruc: '', razon_social: '', glosa: '', afectacion: 'GRAVADA',
    doc_tipo: '01', serie: '', numero: '', ref_doc_tipo: '01', ref_serie: '', ref_numero: '', ref_fecha: '', placa: '', cuenta_gasto: GASTO_DEFECTO,
    base: '', no_gravado: '', igv: '', total: '', con_detraccion: false, detraccion: '', con_retencion: false, retencion: '', con_percepcion: false, percepcion: '',
    afecta_caja: false, cuenta_caja: '',
  };
};
type Form = ReturnType<typeof nueva>;

/** Asiento que corresponde a lo escrito arriba. Se puede cambiar a mano. */
function proponer(f: Form, ctas: any): LineaAsiento[] {
  const nc = f.doc_tipo === '07', dd = nc ? 'H' : 'D', hh = nc ? 'D' : 'H';
  const perc = f.con_percepcion ? n(f.percepcion) : 0, neto = r2(n(f.base) + (f.afectacion === 'MIXTA' ? n(f.no_gravado) : 0));
  const s = (v: number) => (v ? v.toFixed(2) : '');
  return [
    { lado: dd, cuenta: f.cuenta_gasto, importe: s(neto) },
    ...(n(f.igv) ? [{ lado: dd, cuenta: ctas?.igv ?? '40.1.1.001', importe: s(n(f.igv)) } as LineaAsiento] : []),
    ...(perc ? [{ lado: dd, cuenta: '40.1.1.003', importe: s(perc) } as LineaAsiento] : []),
    { lado: hh, cuenta: ctas?.por_pagar ?? '42.1.2.001', importe: s(r2(n(f.total) + perc)) },
  ];
}

/** La cuenta por pagar del proveedor (relacionada, honorarios…) manda sobre la general. */
const conAmarre = (ctas: any, amarre?: string | null) => (amarre ? { ...ctas, por_pagar: amarre } : ctas);

function VentanaCompra({ compra, anio, mes, onClose, onNueva }: { compra: any | null; anio: number; mes: number; onClose: () => void; onNueva: () => void }) {
  const qc = useQueryClient();
  const editando = !!compra;
  const [f, setF] = useState<Form>(() => {
    const hoy = hoyLima(), actual = anio === Number(hoy.slice(0, 4)) && mes === Number(hoy.slice(5, 7));
    if (!compra) return actual ? nueva() : nueva(anio, mes);
    const c = compra, sinIgv = ['NO_GRAVADA', 'EXONERADA'].includes(c.afectacion), s = (v: any) => (v == null ? '' : String(v));
    return { ...nueva(c.periodo_anio, c.periodo_mes), clase: c.clase, igv_pct: s(c.igv_pct), fecha_emision: c.fecha_emision, plazo_dias: s(c.plazo_dias),
      fecha_vencimiento: s(c.fecha_vencimiento), tipo_cambio: s(c.tipo_cambio), moneda: c.moneda, prov_tipo: c.proveedor?.tipo_doc ?? '6', ruc: s(c.proveedor?.ruc), razon_social: s(c.proveedor?.razon_social),
      glosa: s(c.glosa), afectacion: c.afectacion, doc_tipo: c.doc_tipo, serie: c.serie, numero: c.numero, ref_doc_tipo: c.ref_doc_tipo ?? '01', ref_serie: s(c.ref_serie), ref_numero: s(c.ref_numero),
      ref_fecha: s(c.ref_fecha), placa: s(c.placa), cuenta_gasto: c.cuenta_gasto ?? GASTO_DEFECTO, base: s(sinIgv ? c.no_gravado : c.base), no_gravado: s(sinIgv ? '' : n(c.no_gravado) || ''), igv: s(c.igv), total: s(c.total),
      con_detraccion: !!c.detraccion, detraccion: s(c.detraccion), con_retencion: !!c.retencion, retencion: s(c.retencion), con_percepcion: !!c.percepcion, percepcion: s(c.percepcion),
      afecta_caja: c.afecta_caja, cuenta_caja: s(c.cuenta_caja) };
  });
  const [periodoManual, setPeriodoManual] = useState(editando || f.periodo_mes !== Number(f.fecha_emision.slice(5, 7)));
  const [items, setItems] = useState<Item[]>(() => (compra?.items ?? []).map((i: any) => ({ part_id: i.part_id ?? '', descripcion: i.descripcion, cantidad: String(Number(i.cantidad)), costo_unitario: String(Number(i.costo_unitario)) })));
  // null = asiento propuesto (sigue a los campos); con líneas = lo cambió el usuario
  const [manual, setManual] = useState<LineaAsiento[] | null>(() => {
    const e: any[] | undefined = compra?.asiento?.entrada; if (!e) return null;
    // Si el asiento grabado es el que se propone solo, sigue enlazado a los campos
    const p = proponer(f, conAmarre(qc.getQueryData(['cfg-cuentas']), compra.proveedor?.cuenta_contable));
    const igual = p.length === e.length && p.every((l, i) => l.lado === e[i].lado && l.cuenta === e[i].cuenta && n(l.importe) === n(e[i].importe));
    return igual ? null : e.map(l => ({ lado: l.lado, cuenta: l.cuenta, importe: String(l.importe), glosa: l.glosa }));
  });
  const [activa, setActiva] = useState(0);
  const b = useBorrador(editando ? `compra-${compra.id}` : 'compra', { f, items, manual, periodoManual }, v => { setF(v.f); setItems(v.items); setManual(v.manual); setPeriodoManual(v.periodoManual); });

  const { data: ctasBase } = useQuery({ queryKey: ['cfg-cuentas'], staleTime: 600_000, queryFn: () => leerSetting<any>('cuentas_contables', {}) });
  const rucProv = f.ruc.trim();
  const { data: amarre, isFetching: buscandoAmarre } = useQuery({ queryKey: ['proveedores', 'amarre', rucProv], enabled: rucProv.length >= 8,
    queryFn: async () => (await q<any[]>(supabase.from('suppliers').select('cuenta_contable').eq('ruc', rucProv).limit(1)))[0]?.cuenta_contable ?? null });
  const ctas = conAmarre(ctasBase, amarre);
  const { data: cfgSunat } = useQuery({ queryKey: ['cfg-sunat'], queryFn: () => leerSetting<any>('sunat', {}) });
  const { data: partes = [] } = useQuery({ queryKey: ['partes'], queryFn: async () => (await supabase.from('parts').select('id, codigo, descripcion').eq('activo', true).order('descripcion')).data ?? [] });
  const lineas = manual ?? proponer(f, ctas);
  const t = totales(lineas);

  const sinIgv = ['NO_GRAVADA', 'EXONERADA'].includes(f.afectacion);
  const pctDetr = n(cfgSunat?.detraccion?.porcentaje ?? 12);
  const propuestas = (x: Form) => {
    const pen = n(x.total) * (x.moneda === 'USD' ? n(x.tipo_cambio) : 1);
    return { detraccion: String(Math.round(pen * pctDetr / 100) || ''), retencion: String(r2(pen * 0.03) || ''), percepcion: String(r2(n(x.total) * 0.02) || '') };
  };
  /** La detracción, retención y percepción siguen al total mientras no se hayan escrito a mano. */
  const conTributos = (antes: Form, x: Form): Form => {
    const a = propuestas(antes), d = propuestas(x), y = { ...x };
    (['detraccion', 'retencion', 'percepcion'] as const).forEach(k => { if (y[`con_${k}`] && antes[k] === a[k]) y[k] = d[k]; });
    return y;
  };
  /** Recalcula los otros dos importes según el que se escribió. */
  const importes = (c: Partial<Form>, desde: 'base' | 'igv' | 'total') => setF(p => conTributos(p, calcular({ ...p, ...c }, desde)));
  const calcular = (x: Form, desde: 'base' | 'igv' | 'total'): Form => {
    const sin = ['NO_GRAVADA', 'EXONERADA'].includes(x.afectacion), pct = sin ? 0 : n(x.igv_pct) / 100, ng = x.afectacion === 'MIXTA' ? n(x.no_gravado) : 0;
    if (desde === 'total') { const g = r2(n(x.total) - ng), bs = r2(g / (1 + pct)); return { ...x, base: x.total === '' ? '' : String(bs), igv: x.total === '' ? '' : String(r2(g - bs)) }; }
    const igv = desde === 'base' ? r2(n(x.base) * pct) : n(x.igv);
    return { ...x, igv: desde === 'base' ? (x.base === '' ? '' : String(igv)) : x.igv, total: x.base === '' && x.igv === '' ? '' : String(r2(n(x.base) + ng + igv)) };
  };
  const cambiarFecha = (v: string) => setF(p => ({ ...p, fecha_emision: v, ...(v && !periodoManual ? { periodo_anio: Number(v.slice(0, 4)), periodo_mes: Number(v.slice(5, 7)) } : {}),
    ...(v && p.plazo_dias !== '' ? { fecha_vencimiento: masDias(v, n(p.plazo_dias)) } : {}) }));
  const usarProveedor = (x: Tercero) => setF(p => ({ ...p, ruc: x.doc, razon_social: x.nombre, prov_tipo: x.tipo_doc || p.prov_tipo }));
  const porPagar = r2(n(f.total) + (f.con_percepcion ? n(f.percepcion) : 0));

  const hh = f.doc_tipo === '07' ? 'D' : 'H';
  const por42 = r2(lineas.filter(l => /^4[2-6]/.test(l.cuenta)).reduce((a, l) => a + (l.lado === hh ? 1 : -1) * n(l.importe), 0));

  const cuerpo = () => ({
    ...(compra ? { id: compra.id } : {}), periodo_anio: f.periodo_anio, periodo_mes: f.periodo_mes, clase: f.clase, igv_pct: f.igv_pct || 0,
    fecha_emision: f.fecha_emision, plazo_dias: f.plazo_dias, fecha_vencimiento: f.fecha_vencimiento || null, moneda: f.moneda, tipo_cambio: f.tipo_cambio || null,
    proveedor: { ruc: f.ruc.trim(), razon_social: f.razon_social, tipo_doc: f.prov_tipo }, glosa: f.glosa, afectacion: f.afectacion, doc_tipo: f.doc_tipo, serie: f.serie, numero: f.numero,
    ...(f.ref_numero ? { ref_doc_tipo: f.ref_doc_tipo, ref_serie: f.ref_serie, ref_numero: f.ref_numero, ref_fecha: f.ref_fecha || null } : {}), placa: f.placa, cuenta_gasto: f.cuenta_gasto,
    base: sinIgv ? 0 : n(f.base), no_gravado: sinIgv ? n(f.base) : f.afectacion === 'MIXTA' ? n(f.no_gravado) : 0, igv: sinIgv ? 0 : n(f.igv), total: n(f.total),
    detraccion: f.con_detraccion ? f.detraccion : null, retencion: f.con_retencion ? f.retencion : null, percepcion: f.con_percepcion ? f.percepcion : null,
    afecta_caja: f.afecta_caja, cuenta_caja: f.cuenta_caja || null, lineas: lineas.filter(l => l.cuenta && n(l.importe) > 0),
    items: items.filter(i => i.descripcion && n(i.cantidad) > 0).map(i => ({ ...i, part_id: i.part_id || null })),
  });
  const listo = () => { b.limpiar(); ['compras', 'inventario', 'proveedor-historial', 'diario', 'caja-bancos'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); };
  const grabar = useMutation({
    mutationFn: () => rpc<any>('guardar_compra', { p: cuerpo() }),
    onSuccess: r => { toast.success(`${editando ? 'Compra actualizada' : 'Compra registrada'} · voucher RC-${r.voucher} de ${MESES[f.periodo_mes - 1]}`); listo(); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const eliminar = useMutation({
    mutationFn: (motivo: string) => rpc('anular_compra', { p_id: compra.id, p_motivo: motivo }),
    onSuccess: () => { toast.success('Compra eliminada: quedó anulada con su reversión'); listo(); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const ocupado = grabar.isPending || eliminar.isPending;
  const falta = !f.ruc.trim() || !f.razon_social.trim() ? 'Elija el proveedor' : !f.serie || !f.numero ? 'Falta la serie o el número' : !(n(f.total) > 0) ? 'Faltan los importes'
    : t.dif ? 'El asiento no cuadra' : por42 !== porPagar ? `La cuenta por pagar (42) debe sumar ${porPagar.toFixed(2)}` : f.moneda === 'USD' && !(n(f.tipo_cambio) > 0) ? 'Falta el tipo de cambio' : f.afecta_caja && !f.cuenta_caja ? 'Elija la cuenta de caja' : '';
  const nota = ['07', '08'].includes(f.doc_tipo);
  const siNo = (campo: 'detraccion' | 'retencion' | 'percepcion', etiqueta: string, moneda: string) => {
    const con = `con_${campo}` as 'con_detraccion';
    return (
      <Field label={etiqueta}>
        <div className="flex gap-2">
          <select className="select w-20" value={f[con] ? '1' : '0'} aria-label={etiqueta} onChange={e => setF(p => ({ ...p, [con]: e.target.value === '1', [campo]: e.target.value === '1' ? (p[campo] || propuestas(p)[campo]) : '' }))}><option value="0">No</option><option value="1">Sí</option></select>
          <input className="input text-right font-mono" type="number" step="0.01" min="0" disabled={!f[con]} value={f[campo]} placeholder={moneda} aria-label={`Monto de ${etiqueta.toLowerCase()}`} onChange={e => setF(p => ({ ...p, [campo]: e.target.value }))} />
        </div>
      </Field>
    );
  };

  return (
    <Modal title={editando ? `Compra ${compra.serie}-${compra.numero}` : 'Registrar compra · voucher automático'} onClose={onClose} ancho="max-w-6xl">
      <AvisoBorrador b={b} />
      <div className="grid lg:grid-cols-[1fr_270px] gap-5">
        <div className="min-w-0">
          <fieldset className="rounded-lg border border-surface-700 p-3 mb-3">
            <legend className="label px-1 mb-0">Proveedor</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Doc. proveedor"><select className="select" value={f.prov_tipo} onChange={e => setF({ ...f, prov_tipo: e.target.value })}>{TIPOS_DOC_ID.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Número de documento"><BuscadorTercero valor={f.ruc} placeholder="RUC o nombre" onTexto={v => setF({ ...f, ruc: v })} onElegir={usarProveedor} /></Field>
            <Field label="Proveedor / razón social" className="col-span-2"><BuscadorTercero valor={f.razon_social} placeholder="Buscar en el padrón" onTexto={v => setF({ ...f, razon_social: v })} onElegir={usarProveedor} /></Field>
            </div>
          </fieldset>
          <fieldset className="rounded-lg border border-surface-700 p-3 mb-3">
            <legend className="label px-1 mb-0">Comprobante</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="T. documento"><select className="select" value={f.doc_tipo} onChange={e => setF({ ...f, doc_tipo: e.target.value })}>{TIPOS_DOC.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Serie"><input className="input font-mono uppercase" value={f.serie} placeholder="F001" onChange={e => setF({ ...f, serie: e.target.value.toUpperCase() })} /></Field>
            <Field label="Número"><input className="input font-mono" value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} /></Field>
            <Field label="Placa de vehículo"><input className="input font-mono uppercase" value={f.placa} placeholder="Si es para una unidad" onChange={e => setF({ ...f, placa: e.target.value.toUpperCase() })} /></Field>
            <Field label="Fecha de compra"><input className="input" type="date" value={f.fecha_emision} onChange={e => cambiarFecha(e.target.value)} /></Field>
            <Field label="Plazo (días)"><input className="input" type="number" min="0" value={f.plazo_dias} onChange={e => setF({ ...f, plazo_dias: e.target.value, fecha_vencimiento: e.target.value !== '' && f.fecha_emision ? masDias(f.fecha_emision, n(e.target.value)) : f.fecha_vencimiento })} /></Field>
            <Field label="Fecha venc."><input className="input" type="date" value={f.fecha_vencimiento} onChange={e => setF({ ...f, fecha_vencimiento: e.target.value, plazo_dias: e.target.value && f.fecha_emision ? String(Math.max(0, entreDias(f.fecha_emision, e.target.value))) : '' })} /></Field>
            <Field label="Tipo"><select className="select" value={f.clase} onChange={e => setF({ ...f, clase: e.target.value as ClaseCuenta, cuenta_gasto: e.target.value === 'GASTO' ? GASTO_DEFECTO : '' })}>{CLASES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Período (año)"><input className="input" type="number" value={f.periodo_anio} onChange={e => { setPeriodoManual(true); setF({ ...f, periodo_anio: Number(e.target.value) }); }} /></Field>
            <Field label="Mes"><select className="select" value={f.periodo_mes} onChange={e => { setPeriodoManual(true); setF({ ...f, periodo_mes: Number(e.target.value) }); }}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
            <Field label="Glosa" className="col-span-2 sm:col-span-2"><input className="input" value={f.glosa} placeholder="Si queda vacía se arma con el documento y el proveedor" onChange={e => setF({ ...f, glosa: e.target.value })} /></Field>
            </div>
          </fieldset>
          <fieldset className="rounded-lg border border-surface-700 p-3 mb-3">
            <legend className="label px-1 mb-0">Importes</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Moneda"><select className="select" value={f.moneda} onChange={e => setF(p => conTributos(p, { ...p, moneda: e.target.value }))}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
            <CampoTC fecha={f.fecha_emision} valor={f.tipo_cambio} activo={f.moneda === 'USD'} onChange={v => setF(p => conTributos(p, { ...p, tipo_cambio: v }))} />
            <Field label="Afectación"><select className="select" value={f.afectacion} onChange={e => importes({ afectacion: e.target.value }, 'total')}>{AFECTACIONES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="IGV %"><input className="input text-right" type="number" step="0.01" value={sinIgv ? '0' : f.igv_pct} disabled={sinIgv} onChange={e => importes({ igv_pct: e.target.value }, 'base')} /></Field>
            <Field label="Base imponible"><input className="input text-right font-mono" type="number" step="0.01" value={f.base} onChange={e => importes({ base: e.target.value }, 'base')} /></Field>
            {f.afectacion === 'MIXTA' && <Field label="No gravado"><input className="input text-right font-mono" type="number" step="0.01" value={f.no_gravado} onChange={e => importes({ no_gravado: e.target.value }, 'base')} /></Field>}
            <Field label="IGV"><input className="input text-right font-mono" type="number" step="0.01" value={f.igv} disabled={sinIgv} onChange={e => importes({ igv: e.target.value }, 'igv')} /></Field>
            <Field label="Total"><input className="input text-right font-mono font-semibold" type="number" step="0.01" value={f.total} onChange={e => importes({ total: e.target.value }, 'total')} /></Field>
            <Field label={`Cuenta de ${f.clase === 'GASTO' ? 'gasto' : f.clase === 'ALMACEN' ? 'almacén' : 'activo'}`} className="col-span-2">
              <BuscadorCuenta valor={f.cuenta_gasto} anio={f.periodo_anio} clase={f.clase} onTexto={v => setF({ ...f, cuenta_gasto: v })} onElegir={c => setF({ ...f, cuenta_gasto: c.codigo })} />
              <NombreCuenta codigo={f.cuenta_gasto} anio={f.periodo_anio} />
            </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-lg border border-surface-700 p-3">
            <legend className="label px-1 mb-0">Documento afecto {nota ? '(obligatorio en notas)' : '(si corresponde)'}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Field label="Tipo"><select className="select" value={f.ref_doc_tipo} onChange={e => setF({ ...f, ref_doc_tipo: e.target.value })}>{TIPOS_DOC.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Serie"><input className="input font-mono uppercase" value={f.ref_serie} onChange={e => setF({ ...f, ref_serie: e.target.value.toUpperCase() })} /></Field>
              <Field label="Número"><input className="input font-mono" value={f.ref_numero} onChange={e => setF({ ...f, ref_numero: e.target.value })} /></Field>
              <Field label="Fecha"><input className="input" type="date" value={f.ref_fecha} onChange={e => setF({ ...f, ref_fecha: e.target.value })} /></Field>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
            {siNo('detraccion', 'Detracción (S/)', 'Soles')}
            {siNo('retencion', 'Retención (S/)', 'Soles')}
            {siNo('percepcion', 'Percepción', f.moneda === 'USD' ? 'Dólares' : 'Soles')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 items-start">
            <Field label="Afecta reg. caja"><select className="select" value={f.afecta_caja ? '1' : '0'} onChange={e => setF({ ...f, afecta_caja: e.target.value === '1' })}><option value="0">No</option><option value="1">Sí: se pagó al comprar</option></select></Field>
            {f.afecta_caja && <Field label="Cuenta de caja o banco" className="sm:col-span-2">
              <BuscadorCuenta valor={f.cuenta_caja} anio={f.periodo_anio} clase="CAJA" onTexto={v => setF({ ...f, cuenta_caja: v })} onElegir={c => setF({ ...f, cuenta_caja: c.codigo })} />
              <NombreCuenta codigo={f.cuenta_caja} anio={f.periodo_anio} />
            </Field>}
          </div>

          <div className="mt-5">
            <div className="flex justify-between items-center mb-2">
              <p className="label mb-0">Asiento contable</p>
              {manual && <button type="button" className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]" onClick={() => setManual(null)}><RotateCcw size={13} /> Volver al asiento propuesto</button>}
            </div>
            <AsientoLineas lineas={lineas} onChange={setManual} anio={f.periodo_anio} activa={activa} onActiva={setActiva} />
            <p className="text-xs text-slate-500 mt-1">Los destinos (9x/79 y 2x/61) se agregan solos al grabar.</p>
          </div>

          <div className="mt-5">
            <div className="flex justify-between items-center mb-2"><p className="label mb-0">Ítems (los que tengan producto entran al almacén)</p>
              <button type="button" className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]" onClick={() => setItems(p => [...p, { part_id: '', descripcion: '', cantidad: '1', costo_unitario: '' }])}><Plus size={14} /> Ítem</button></div>
            {items.map((it, i) => {
              const set = (c: Partial<Item>) => setItems(a => a.map((x, j) => (j === i ? { ...x, ...c } : x)));
              return (
                <div key={i} className="grid grid-cols-12 gap-2 mb-2">
                  <select className="select col-span-12 sm:col-span-4 text-xs" value={it.part_id} aria-label="Producto" onChange={e => { const p: any = partes.find((x: any) => x.id === e.target.value); set({ part_id: e.target.value, descripcion: p?.descripcion ?? it.descripcion }); }}>
                    <option value="">(sin inventario)</option>{partes.map((p: any) => <option key={p.id} value={p.id}>{p.codigo ? `${p.codigo} · ` : ''}{p.descripcion}</option>)}</select>
                  <input className="input col-span-12 sm:col-span-4 text-xs" value={it.descripcion} placeholder="Descripción" onChange={e => set({ descripcion: e.target.value })} />
                  <input className="input col-span-4 sm:col-span-1 text-xs text-right" type="number" step="any" value={it.cantidad} aria-label="Cantidad" onChange={e => set({ cantidad: e.target.value })} />
                  <input className="input col-span-6 sm:col-span-2 text-xs text-right" type="number" step="any" value={it.costo_unitario} placeholder="Costo sin IGV" onChange={e => set({ costo_unitario: e.target.value })} />
                  <button type="button" className="col-span-2 sm:col-span-1 text-red-500 flex items-center justify-center" onClick={() => setItems(a => a.filter((_, j) => j !== i))} aria-label="Quitar ítem"><Trash2 size={15} /></button>
                </div>
              );
            })}
          </div>
        </div>
        <PanelCuentas key={f.clase} anio={f.periodo_anio} clase={f.clase} onElegir={c => {
          // Sin tocar el asiento, la cuenta elegida es la del gasto; si ya se editó, va a la línea activa
          if (!manual && activa === 0) setF({ ...f, cuenta_gasto: c.codigo });
          else setManual(lineas.map((l, j) => (j === Math.min(activa, lineas.length - 1) ? { ...l, cuenta: c.codigo } : l)));
        }} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 mt-5 border-t border-surface-700 pt-4">
        {falta && <span className="text-xs text-slate-500 mr-auto">{falta}</span>}
        <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => (editando ? onNueva() : b.descartar())}>Nuevo</button>
        <button type="button" className="btn-primary" disabled={ocupado || editando || buscandoAmarre || !!falta} onClick={() => grabar.mutate()}>{grabar.isPending && !editando ? 'Grabando…' : 'Grabar'}</button>
        <button type="button" className="btn-primary" disabled={ocupado || !editando || buscandoAmarre || !!falta} onClick={() => grabar.mutate()}>{grabar.isPending && editando ? 'Actualizando…' : 'Actualizar'}</button>
        <button type="button" className="btn-secondary text-red-600" disabled={ocupado || !editando} onClick={() => { const m = window.prompt('Motivo para eliminar esta compra (quedará anulada, con su asiento revertido)'); if (m?.trim()) eliminar.mutate(m); }}>Eliminar</button>
        <button type="button" className="btn-secondary" onClick={onClose}>Salir</button>
      </div>
    </Modal>
  );
}

function CambiarPeriodo({ compra, onClose }: { compra: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState({ anio: compra.periodo_anio, mes: compra.periodo_mes });
  const m = useMutation({
    mutationFn: () => rpc<any>('compra_cambiar_periodo', { p_id: compra.id, p_anio: p.anio, p_mes: p.mes }),
    onSuccess: r => { toast.success(`Compra movida a ${MESES[p.mes - 1]} ${p.anio} · voucher RC-${r.voucher}`); qc.invalidateQueries({ queryKey: ['compras'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Cambiar de período" onClose={onClose} ancho="max-w-md">
      <p className="text-sm text-slate-600 mb-3">{compra.proveedor?.razon_social} · <span className="font-mono">{compra.serie}-{compra.numero}</span> del {fecha(compra.fecha_emision)}. Hoy está en <b>{MESES[compra.periodo_mes - 1]} {compra.periodo_anio}</b>.</p>
      <SelectorMes anio={p.anio} mes={p.mes} onChange={(anio, mes) => setP({ anio, mes })} />
      <p className="text-xs text-slate-500 mt-3">El asiento se anula en el mes anterior y se registra en el nuevo. El período no puede ser anterior a la fecha del comprobante.</p>
      <div className="flex justify-end gap-2 mt-4"><button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending || (p.anio === compra.periodo_anio && p.mes === compra.periodo_mes)} onClick={() => m.mutate()}>{m.isPending ? 'Moviendo…' : 'Mover compra'}</button></div>
    </Modal>
  );
}

export default function ComprasPage() {
  const hoy = hoyLima();
  const [anio, setAnio] = useState(Number(hoy.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoy.slice(5, 7)));
  const [ventana, setVentana] = useState<any | null | undefined>(undefined);
  const [mover, setMover] = useState<any | null>(null);
  const [anuladas, setAnuladas] = useState(false);
  const [sire, setSire] = useState(false);
  const rol = useAuthStore(s => s.user?.role);
  const edita = puede(rol, ['CONTABILIDAD']);
  const { data: filas = [], error, isLoading } = useQuery({
    queryKey: ['compras', anio, mes],
    queryFn: () => q<any[]>(supabase.from('purchases')
      .select('*, proveedor:suppliers(ruc, razon_social, tipo_doc, cuenta_contable), items:purchase_items(*), asiento:journal(numero, entrada)')
      .eq('periodo_anio', anio).eq('periodo_mes', mes).order('fecha_emision', { ascending: false }).order('created_at', { ascending: false })),
  });
  const visibles = filas.filter(c => anuladas || c.estado !== 'ANULADA');
  const suma = useMemo(() => visibles.filter(c => c.estado !== 'ANULADA').reduce((a, c) => {
    const k = (c.moneda === 'USD' ? Number(c.tipo_cambio) : 1) * (c.doc_tipo === '07' ? -1 : 1);
    return { base: a.base + (Number(c.base) + Number(c.no_gravado)) * k, igv: a.igv + Number(c.igv) * k, total: a.total + Number(c.total) * k };
  }, { base: 0, igv: 0, total: 0 }), [visibles]);
  useEffect(() => { if (error) toast.error((error as Error).message); }, [error]);
  return (
    <Page>
      <PageHeader title="Compras" subtitle={`Período ${MESES[mes - 1]} ${anio} · base ${dinero(suma.base)} · IGV ${dinero(suma.igv)} · total ${dinero(suma.total)}`}>
        <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />
        {edita && <button className="btn-secondary gap-2" onClick={() => setSire(true)}><FileUp size={16} /> Importar del SIRE</button>}
        {edita && <button className="btn-primary gap-2" onClick={() => setVentana(null)}><Plus size={16} /> Registrar compra</button>}
      </PageHeader>
      <label className="flex items-center gap-2 text-sm text-slate-600 mb-3 w-fit min-h-[32px]"><input type="checkbox" className="w-4 h-4" checked={anuladas} onChange={e => setAnuladas(e.target.checked)} /> Ver también las anuladas</label>
      <Tabla cargando={isLoading} filas={visibles} clave={(c: any) => c.id} vacio="Sin compras en el período" onFila={edita ? (c: any) => c.estado !== 'ANULADA' && setVentana(c) : undefined}
        columnas={[
          { titulo: 'Voucher', celda: (c: any) => <span className="font-mono text-xs">{c.asiento ? `RC-${String(c.asiento.numero).padStart(4, '0')}` : '—'}</span> },
          { titulo: 'Fecha', celda: (c: any) => fecha(c.fecha_emision) },
          { titulo: 'Comprobante', celda: (c: any) => <span className="font-mono text-xs">{c.doc_tipo} · {c.serie}-{c.numero}</span> },
          { titulo: 'Proveedor', celda: (c: any) => <span className="text-xs">{c.proveedor?.razon_social}<br /><span className="text-slate-500">{c.proveedor?.ruc}</span></span> },
          { titulo: 'Placa', celda: (c: any) => <span className="font-mono text-xs whitespace-nowrap">{c.placa ?? '—'}</span> },
          { titulo: 'Base', celda: (c: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(Number(c.base) + Number(c.no_gravado), c.moneda)}</span>, className: 'text-right' },
          { titulo: 'IGV', celda: (c: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(c.igv, c.moneda)}</span>, className: 'text-right' },
          { titulo: 'Total', celda: (c: any) => <span className="font-mono font-semibold whitespace-nowrap">{dinero(c.total, c.moneda)}{c.detraccion ? <span className="block text-[11px] font-normal text-slate-500">Detr. S/ {Number(c.detraccion)}</span> : null}</span>, className: 'text-right' },
          { titulo: 'Tipo', celda: (c: any) => c.estado === 'ANULADA' ? <span title={c.motivo_anulacion}><Badge tono="rojo">Anulada</Badge></span> : <Badge>{CLASES.find(x => x[0] === c.clase)?.[1]}</Badge> },
          ...(edita ? [{ titulo: '', celda: (c: any) => c.estado === 'ANULADA' ? null : (
            <div className="flex gap-1 justify-end" onClick={e => e.stopPropagation()}>
              <button className="btn-secondary px-2 min-h-[34px]" title="Cambiar de período" aria-label="Cambiar de período" onClick={() => setMover(c)}><CalendarClock size={15} /></button>
              <button className="btn-secondary px-2 min-h-[34px]" title="Editar" aria-label="Editar" onClick={() => setVentana(c)}><Pencil size={15} /></button>
            </div>) }] : []),
        ]} />
      {ventana !== undefined && <VentanaCompra key={ventana?.id ?? 'nueva'} compra={ventana} anio={anio} mes={mes} onClose={() => setVentana(undefined)} onNueva={() => setVentana(null)} />}
      {sire && <ImportarSire anio={anio} mes={mes} onClose={() => setSire(false)} />}
      {mover && <CambiarPeriodo compra={mover} onClose={() => setMover(null)} />}
    </Page>
  );
}

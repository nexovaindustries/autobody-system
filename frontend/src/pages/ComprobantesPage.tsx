import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus, Trash2, Send, Ban, Printer, FileCode, FileCheck2, AlertTriangle, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha, hoyLima, leerSetting } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { BuscadorTercero, type Tercero } from '@/components/ui/Buscador';
import { Page, PageHeader, Modal, Tabla, Badge, Field, Tabs, SelectorMes } from '@/components/ui/kit';
import { imprimirCuandoCargue } from '@/components/ui/LogoImpreso';
import PrintComprobante from '@/components/comprobantes/PrintComprobante';
import { CampoTC } from '@/components/ui/TipoCambio';
import { Registro } from '@/components/contabilidad/Libros';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const TIPO = { '01': 'Factura', '03': 'Boleta', '07': 'Nota de crédito' } as Record<string, string>;
const NC_MOTIVOS: [string, string][] = [
  ['01', 'Anulación de la operación'], ['02', 'Anulación por error en el RUC'], ['03', 'Corrección por error en la descripción'],
  ['04', 'Descuento global'], ['05', 'Descuento por ítem'], ['06', 'Devolución total'], ['07', 'Devolución por ítem'],
  ['09', 'Disminución en el valor'], ['10', 'Otros conceptos'],
];
const SECCIONES: [string, string][] = [['REPUESTO', 'REPUESTOS'], ['PLANCHADO', 'SERVICIO DE PLANCHADO'], ['PINTURA', 'SERVICIO DE PINTURA'], ['MECANICA', 'SERVICIO DE MECANICA Y ELECTRICIDAD']];
const r2 = (v: number) => Math.round(v * 100) / 100;
type Linea = { descripcion: string; cantidad: string; precio: string; unidad: string };
const lineaVacia = (): Linea => ({ descripcion: '', cantidad: '1', precio: '', unidad: 'ZZ' });

/** Envía a SUNAT sin bloquear: si falla, el comprobante queda en la cola. */
async function enviarSunat(id: string) {
  const { data, error } = await supabase.functions.invoke('sunat', { body: { accion: 'enviar', id } });
  if (error) throw new Error(error.message);
  return data as { estado: string; codigo?: string; descripcion?: string };
}

function Emitir({ onClose, onEmitido }: { onClose: () => void; onEmitido: (id: string) => void }) {
  const qc = useQueryClient();
  const [ot, setOt] = useState('');
  const [f, setF] = useState({
    tipo: '01', receptor_doc: '', receptor_nombre: '', receptor_direccion: '', moneda: 'PEN', tipo_cambio: '', fecha_emision: hoyLima(),
    referencia_id: '', motivo: '', nc_codigo: '01', forma_pago: 'CONTADO', fecha_vencimiento: '', placa: '', orden_compra: '',
  });
  const [detraccion, setDetraccion] = useState<boolean | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([lineaVacia()]);
  const b = useBorrador('comprobante', { ot, f, detraccion, lineas }, v => { setOt(v.ot); setF(v.f); setDetraccion(v.detraccion); setLineas(v.lineas); });
  const usarCliente = (x: Tercero) => setF(p => ({ ...p, receptor_doc: x.doc, receptor_nombre: x.nombre, receptor_direccion: x.direccion ?? p.receptor_direccion }));
  const total = r2(lineas.reduce((a, l) => a + r2((Number(l.cantidad) || 0) * (Number(l.precio) || 0)), 0));
  const totalPen = total * (f.moneda === 'USD' ? Number(f.tipo_cambio) || 0 : 1);
  const { data: cfgSunat } = useQuery({ queryKey: ['cfg-sunat'], queryFn: () => leerSetting<any>('sunat', {}) });
  const diasAtras = f.fecha_emision ? Math.round((Date.parse(hoyLima()) - Date.parse(f.fecha_emision)) / 86400000) : 0;
  const minimoDetr = Number(cfgSunat?.detraccion?.minimo ?? 700);
  const pctDetr = Number(cfgSunat?.detraccion?.porcentaje ?? 12);
  // Detracción: se propone sola en facturas desde S/ 700; se puede quitar
  const conDetraccion = f.tipo === '01' && (detraccion ?? totalPen >= minimoDetr);

  const { data: orden } = useQuery({
    queryKey: ['orden-cpe', ot], enabled: ot.length >= 4,
    queryFn: async () => (await supabase.from('orders')
      .select('id, clienteId, cotizacionId, cliente:customers(nombre, dni_ruc), vehiculo:vehicles(placa), cotizacion:quotations(total, moneda, tipoCambio, descuento_pct, items:quotation_items(seccion, subtotal))')
      .eq('numero_ot', Number(ot)).maybeSingle()).data,
  });
  const { data: emitidos = [] } = useQuery({
    queryKey: ['cpe-referencia'], enabled: f.tipo === '07',
    queryFn: async () => (await supabase.from('invoices').select('id, tipo, serie, numero, receptor_nombre, receptor_doc, total, moneda, tipo_cambio, items:invoice_items(item, descripcion, cantidad, total, unidad)')
      .in('tipo', ['01', '03']).eq('estado', 'REGISTRADO').order('created_at', { ascending: false }).limit(150)).data ?? [],
  });
  const ref: any = emitidos.find((x: any) => x.id === f.referencia_id);

  const usarOrden = () => {
    const o: any = orden; if (!o) return;
    const items: any[] = o.cotizacion?.items ?? [];
    const placa = o.vehiculo?.placa ?? '';
    // Con descuento corporativo, cada sección va con el descuento ya aplicado (así el total cuadra con la proforma)
    const factor = 1 - Number(o.cotizacion?.descuento_pct || 0) / 100;
    const porSeccion = SECCIONES.map(([s, nombre]) => ({ nombre, sub: r2(items.filter(i => i.seccion === s).reduce((a, i) => a + Number(i.subtotal || 0), 0) * factor) }))
      .filter(x => x.sub > 0);
    setF(p => ({ ...p, receptor_nombre: o.cliente?.nombre ?? '', receptor_doc: o.cliente?.dni_ruc ?? '', moneda: o.cotizacion?.moneda ?? 'PEN',
      tipo_cambio: o.cotizacion?.tipoCambio ? String(o.cotizacion.tipoCambio) : '', placa, orden_compra: `OT-${ot}` }));
    setLineas(porSeccion.length
      ? porSeccion.map(x => ({ descripcion: `${x.nombre} - PLACA ${placa} - O.T. ${ot}`, cantidad: '1', precio: String(r2(x.sub * 1.18)), unidad: 'ZZ' }))
      : [{ descripcion: `SERVICIO DE PLANCHADO Y PINTURA - PLACA ${placa} - O.T. ${ot}`, cantidad: '1', precio: String(o.cotizacion?.total ?? ''), unidad: 'ZZ' }]);
  };

  // NC: hereda moneda y, si anula o devuelve todo, las mismas líneas del comprobante
  useEffect(() => {
    if (f.tipo !== '07' || !ref) return;
    setF(p => ({ ...p, moneda: ref.moneda, tipo_cambio: ref.tipo_cambio ? String(ref.tipo_cambio) : p.tipo_cambio, receptor_nombre: ref.receptor_nombre, receptor_doc: ref.receptor_doc }));
    if (['01', '02', '06'].includes(f.nc_codigo) && ref.items?.length) {
      setLineas([...ref.items].sort((a: any, b: any) => a.item - b.item).map((l: any) => ({
        descripcion: l.descripcion, cantidad: String(Number(l.cantidad)), precio: String(r2(Number(l.total) / Number(l.cantidad))), unidad: l.unidad })));
    }
  }, [f.referencia_id, f.nc_codigo]); // eslint-disable-line react-hooks/exhaustive-deps

  const m = useMutation({
    mutationFn: () => rpc<any>('emitir_comprobante', { p: {
      ...f, receptor_doc: f.receptor_doc.trim(), tipo_cambio: f.tipo_cambio || null, referencia_id: f.referencia_id || null, fecha_vencimiento: f.fecha_vencimiento || null,
      detraccion: conDetraccion, detraccion_porcentaje: pctDetr,
      items: lineas.filter(l => l.descripcion.trim() && Number(l.precio) > 0).map(l => ({ descripcion: l.descripcion, cantidad: Number(l.cantidad) || 1, precio: Number(l.precio), unidad: l.unidad })),
      orden_id: (orden as any)?.id, cotizacion_id: (orden as any)?.cotizacionId, cliente_id: (orden as any)?.clienteId,
    } }),
    onSuccess: (r: any) => {
      b.limpiar();
      toast.success(`Emitido ${r.serie}-${r.numero}. Enviando a SUNAT…`);
      qc.invalidateQueries({ queryKey: ['cpe'] });
      onEmitido(r.id);
      onClose();
    },
    onError: (e: any) => toast.error(e.message),
  });

  const setLinea = (i: number, c: Partial<Linea>) => setLineas(ls => ls.map((l, j) => (j === i ? { ...l, ...c } : l)));
  const sim = f.moneda === 'USD' ? 'US$' : 'S/';
  const base = r2(lineas.reduce((a, l) => a + r2(r2((Number(l.cantidad) || 0) * (Number(l.precio) || 0)) / 1.18), 0));

  return (
    <Modal title="Emitir comprobante electrónico" onClose={onClose} ancho="max-w-4xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <Field label="Tipo"><select className="select" value={f.tipo} onChange={e => { setF({ ...f, tipo: e.target.value }); setDetraccion(null); }}>{Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.tipo !== '07' ? (
          <Field label="O.T. (precarga cliente y líneas)">
            <div className="flex gap-2"><input className="input font-mono" inputMode="numeric" value={ot} onChange={e => setOt(e.target.value.replace(/\D/g, ''))} />
              <button type="button" className="btn-secondary px-3" disabled={!orden} onClick={usarOrden}>Usar</button></div>
          </Field>
        ) : (
          <>
            <Field label="Comprobante que modifica" className="sm:col-span-2">
              <select className="select" value={f.referencia_id} onChange={e => setF({ ...f, referencia_id: e.target.value })}>
                <option value="">Elegir…</option>
                {emitidos.map((x: any) => <option key={x.id} value={x.id}>{x.serie}-{x.numero} · {x.receptor_nombre} · {dinero(x.total, x.moneda)}</option>)}
              </select>
            </Field>
            <Field label="Motivo (SUNAT)"><select className="select" value={f.nc_codigo} onChange={e => setF({ ...f, nc_codigo: e.target.value })}>
              {NC_MOTIVOS.map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select></Field>
          </>
        )}
        <Field label="Fecha de emisión"><input className="input" type="date" value={f.fecha_emision} onChange={e => setF({ ...f, fecha_emision: e.target.value })} />
          {diasAtras > 3 && <span className="block text-[11px] text-amber-700">Es de hace {diasAtras} días: se registra igual, pero SUNAT puede rechazar un envío fuera de plazo.</span>}{diasAtras < 0 && <span className="block text-[11px] text-red-600">La fecha todavía no llega</span>}</Field>
        {f.tipo !== '07' && (
          <>
            <Field label={f.tipo === '01' ? 'RUC del cliente *' : 'DNI / RUC (desde S/ 700)'}><BuscadorTercero ambito="CLIENTE" valor={f.receptor_doc} placeholder="Número o nombre" onTexto={v => setF({ ...f, receptor_doc: v })} onElegir={usarCliente} /></Field>
            <Field label="Razón social / nombre" className="sm:col-span-2"><BuscadorTercero ambito="CLIENTE" valor={f.receptor_nombre} placeholder="Buscar en el padrón" onTexto={v => setF({ ...f, receptor_nombre: v })} onElegir={usarCliente} /></Field>
            <Field label="Dirección del cliente"><input className="input" value={f.receptor_direccion} onChange={e => setF({ ...f, receptor_direccion: e.target.value })} /></Field>
          </>
        )}
        <Field label="Moneda"><select className="select" value={f.moneda} disabled={f.tipo === '07'} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        {f.moneda === 'USD' && <CampoTC fecha={f.fecha_emision} valor={f.tipo_cambio} activo={f.tipo !== '07'} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />}
        {f.tipo !== '07' && <Field label="Placa"><input className="input font-mono uppercase" value={f.placa} onChange={e => setF({ ...f, placa: e.target.value.toUpperCase() })} /></Field>}
        {f.tipo === '01' && <Field label="Orden de compra / O.T."><input className="input" value={f.orden_compra} onChange={e => setF({ ...f, orden_compra: e.target.value })} /></Field>}
        {f.tipo === '01' && (
          <Field label="Forma de pago"><select className="select" value={f.forma_pago} onChange={e => setF({ ...f, forma_pago: e.target.value })}><option value="CONTADO">Contado</option><option value="CREDITO">Crédito</option></select></Field>
        )}
        {f.tipo === '01' && f.forma_pago === 'CREDITO' && (
          <Field label="Vence (vacío = 30 días)"><input className="input" type="date" value={f.fecha_vencimiento} onChange={e => setF({ ...f, fecha_vencimiento: e.target.value })} /></Field>
        )}
        {f.tipo === '07' && <Field label="Sustento del motivo *" className="sm:col-span-4"><input className="input" value={f.motivo} onChange={e => setF({ ...f, motivo: e.target.value })} placeholder="Ej.: descuento acordado por demora en la entrega" /></Field>}
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <p className="label mb-0">Detalle (precio con IGV)</p>
          <button type="button" className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]" onClick={() => setLineas(ls => [...ls, lineaVacia()])}><Plus size={14} /> Línea</button>
        </div>
        {lineas.map((l, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2">
            <input className="input col-span-12 sm:col-span-6 text-xs" placeholder="Descripción" value={l.descripcion} onChange={e => setLinea(i, { descripcion: e.target.value })} />
            <select className="select col-span-4 sm:col-span-2 text-xs" value={l.unidad} onChange={e => setLinea(i, { unidad: e.target.value })}><option value="ZZ">Servicio</option><option value="NIU">Unidad</option></select>
            <input className="input col-span-3 sm:col-span-1 text-xs text-right" type="number" step="any" value={l.cantidad} onChange={e => setLinea(i, { cantidad: e.target.value })} aria-label="Cantidad" />
            <input className="input col-span-4 sm:col-span-2 text-xs text-right font-mono" type="number" step="any" placeholder="Precio" value={l.precio} onChange={e => setLinea(i, { precio: e.target.value })} />
            <button type="button" className="col-span-1 text-red-500 disabled:opacity-30" disabled={lineas.length === 1} onClick={() => setLineas(ls => ls.filter((_, j) => j !== i))} aria-label="Quitar línea"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
        {f.tipo === '01' ? (
          <label className="flex items-center gap-2 text-sm min-h-[40px]">
            <input type="checkbox" className="w-5 h-5" checked={conDetraccion} onChange={e => setDetraccion(e.target.checked)} />
            Sujeta a detracción ({pctDetr}%){conDetraccion && totalPen > 0 && <span className="font-mono text-slate-600">· S/ {Math.round(totalPen * pctDetr / 100)}</span>}
          </label>
        ) : <span />}
        <p className="text-sm text-slate-700 font-mono">Base {sim} {base.toFixed(2)} · IGV {sim} {r2(total - base).toFixed(2)} · <b>Total {sim} {total.toFixed(2)}</b></p>
      </div>
      {conDetraccion && !cfgSunat?.detraccion?.cuenta_bn && (
        <p className="text-xs text-amber-700 mt-1">Falta la cuenta de detracciones del Banco de la Nación en Configuración: la factura se registra con la detracción, pero el XML sale sin ese dato.</p>
      )}
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending || !(total > 0) || (f.tipo === '07' && (!f.referencia_id || !f.motivo.trim()))} onClick={() => m.mutate()}>{m.isPending ? 'Emitiendo…' : 'Emitir y enviar'}</button>
      </div>
    </Modal>
  );
}

/** Consulta o envía la baja a SUNAT. La respuesta puede tardar: también la revisa la cola automática. */
async function tramitarBaja(id: string) {
  const { data, error } = await supabase.functions.invoke('sunat', { body: { accion: 'baja', id } });
  if (error) throw new Error(error.message);
  return data as { baja: string | null; descripcion?: string };
}

function Anular({ f, dias, onClose }: { f: any; dias: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const aceptado = f.sunat_estado === 'ACEPTADO';
  const m = useMutation({
    mutationFn: async () => {
      const r = await rpc<{ resultado: string }>('anular_comprobante', { p_id: f.id, p_motivo: motivo });
      if (r.resultado === 'ANULADO') return 'Comprobante anulado';
      try {
        const b = await tramitarBaja(f.id);
        if (b.baja === 'RECHAZADA') throw new Error(`SUNAT rechazó la baja: ${b.descripcion}`);
        return b.baja === 'ACEPTADA' ? 'SUNAT aceptó la baja: comprobante anulado' : 'Baja en trámite con SUNAT: el estado se actualiza solo';
      } catch (e: any) {
        if (String(e.message).startsWith('SUNAT rechazó')) throw e;
        return 'Baja pedida. No se pudo enviar ahora: queda en cola';
      }
    },
    onSuccess: t => { toast.success(t, { duration: 6000 }); onClose(); },
    onError: (e: any) => toast.error(e.message, { duration: 7000 }),
    onSettled: () => { qc.invalidateQueries({ queryKey: ['cpe'] }); qc.invalidateQueries({ queryKey: ['cpe-referencia'] }); },
  });
  return (
    <Modal title={`Anular ${f.serie}-${f.numero}`} onClose={onClose} ancho="max-w-md">
      <p className="text-sm text-slate-600 mb-3">{f.receptor_nombre} · <b>{dinero(f.total, f.moneda)}</b> · emitido el {fecha(f.fecha_emision)}</p>
      <p className="text-sm text-slate-600 mb-3">{aceptado
        ? `SUNAT ya lo aceptó, así que se le comunica la baja. Se puede hasta ${dias} días después de la emisión; pasado ese plazo corresponde una nota de crédito. Queda anulado cuando SUNAT responda.`
        : 'SUNAT no lo ha aceptado, así que se anula solo en el sistema. El número no se vuelve a usar.'}</p>
      <Field label="Motivo"><input className="input" value={motivo} maxLength={100} autoFocus onChange={e => setMotivo(e.target.value)} placeholder="Ej.: error en los datos del cliente" /></Field>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary bg-red-600 hover:bg-red-700" disabled={m.isPending || motivo.trim().length < 3} onClick={() => m.mutate()}>{m.isPending ? 'Anulando…' : aceptado ? 'Dar de baja en SUNAT' : 'Anular'}</button>
      </div>
    </Modal>
  );
}

function EstadoSunat({ f }: { f: any }) {
  if (f.estado === 'ANULADO') return <span className="inline-flex flex-col gap-0.5" title={f.baja_motivo}><Badge tono="rojo">ANULADO</Badge><span className="text-[10px] text-slate-500">{f.baja_estado === 'ACEPTADA' ? 'Baja aceptada por SUNAT' : 'Solo en el sistema'}</span></span>;
  if (['PENDIENTE', 'ENVIADA'].includes(f.baja_estado)) return <span className="inline-flex flex-col gap-0.5" title={[f.baja_motivo, f.baja_error].filter(Boolean).join('\n')}><Badge tono="ambar">BAJA EN TRÁMITE</Badge>{f.baja_error && <span className="text-[10px] text-slate-500 max-w-[200px] truncate">{f.baja_error}</span>}</span>;
  const tono = f.sunat_estado === 'ACEPTADO' ? 'verde' : f.sunat_estado === 'RECHAZADO' ? 'rojo' : f.sunat_estado === 'ENVIADO' ? 'azul' : 'ambar';
  const texto = f.sunat_estado === 'ENVIADO' ? 'ENVIANDO' : f.sunat_estado;
  return (
    <span className="inline-flex flex-col gap-0.5" title={[f.sunat_descripcion, f.sunat_ultimo_error, ...(f.sunat_notas ?? [])].filter(Boolean).join('\n')}>
      <Badge tono={tono as any}>{texto}</Badge>
      {f.sunat_estado !== 'ACEPTADO' && f.sunat_ultimo_error && <span className="text-[10px] text-slate-500 max-w-[200px] truncate">{f.sunat_ultimo_error}</span>}
      {f.baja_estado === 'RECHAZADA' && <span className="text-[10px] text-red-600 max-w-[200px] truncate" title={f.baja_error}>Baja rechazada: {f.baja_error}</span>}
      {f.sunat_estado === 'ACEPTADO' && f.sunat_notas?.length > 0 && <span className="text-[10px] text-amber-700">Con observaciones</span>}
    </span>
  );
}

export default function ComprobantesPage() {
  const qc = useQueryClient();
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [nuevo, setNuevo] = useState(false);
  const [vista, setVista] = useState<'mes' | 'buscar'>('mes');
  const [imprimir, setImprimir] = useState<{ cpe: any; items: any[]; referencia?: any } | null>(null);
  const rol = useAuthStore(s => s.user?.role);
  const puedeEnviar = puede(rol, ['CONTABILIDAD', 'VENTAS', 'GERENCIA']);

  const { data: filas = [], isLoading } = useQuery({
    queryKey: ['cpe', anio, mes],
    queryFn: async () => {
      const ini = `${anio}-${String(mes).padStart(2, '0')}-01`;
      const fin = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
      return (await supabase.from('invoices').select('*').gte('fecha_emision', ini).lt('fecha_emision', fin).order('created_at', { ascending: false })).data ?? [];
    },
    // Mientras haya comprobantes en envío, se refresca solo
    refetchInterval: q => ((q.state.data as any[]) ?? []).some(f => f.estado !== 'ANULADO' && (['PENDIENTE', 'ENVIADO'].includes(f.sunat_estado) || ['PENDIENTE', 'ENVIADA'].includes(f.baja_estado))) ? 15000 : false,
  });
  const { data: estado } = useQuery({
    queryKey: ['sunat-estado'], enabled: puedeEnviar, staleTime: 5 * 60_000,
    queryFn: async () => (await supabase.functions.invoke('sunat', { body: { accion: 'estado' } })).data as { configurado: boolean; endpoint: string | null; certificado: any } | null,
  });
  const { data: empresa } = useQuery({ queryKey: ['empresa'], queryFn: () => leerSetting<any>('empresa', {}) });
  const { data: cfgSunat } = useQuery({ queryKey: ['cfg-sunat'], queryFn: () => leerSetting<any>('sunat', {}) });

  const enviar = useMutation({
    mutationFn: enviarSunat,
    onSuccess: r => {
      if (r?.estado === 'ACEPTADO') toast.success('Aceptado por SUNAT');
      else if (r?.estado === 'RECHAZADO') toast.error(`Rechazado por SUNAT: ${r.codigo} ${r.descripcion}`);
      else toast(`En cola: ${r?.descripcion ?? 'se reintentará'}`, { icon: '⏳' });
      qc.invalidateQueries({ queryKey: ['cpe'] });
    },
    onError: (e: any) => { toast.error(`No se pudo enviar ahora (queda en cola): ${e.message}`); qc.invalidateQueries({ queryKey: ['cpe'] }); },
  });

  const baja = useMutation({
    mutationFn: tramitarBaja,
    onSuccess: r => { if (r?.baja === 'ACEPTADA') toast.success('SUNAT aceptó la baja'); else if (r?.baja === 'RECHAZADA') toast.error(`Baja rechazada: ${r.descripcion}`); else toast(r?.descripcion ?? 'En trámite', { icon: '⏳' }); },
    onError: (e: any) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ['cpe'] }),
  });
  const [anular, setAnular] = useState<any | null>(null);

  // El almacén entrega los XML como texto y Windows los guarda como .txt: aquí se baja el archivo y se guarda con su nombre y tipo reales
  const abrirArchivo = async (path: string) => {
    const { data, error } = await supabase.storage.from('cpe').download(path);
    if (error || !data) return toast.error('No se pudo descargar el archivo');
    const url = URL.createObjectURL(new Blob([data], { type: path.endsWith('.xml') ? 'application/xml' : 'application/zip' }));
    const a = document.createElement('a');
    a.href = url; a.download = path.split('/').pop()!;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const verImpreso = async (f: any) => {
    const [{ data: items }, refQ] = await Promise.all([
      supabase.from('invoice_items').select('*').eq('invoice_id', f.id).order('item'),
      f.referencia_id ? supabase.from('invoices').select('tipo, serie, numero').eq('id', f.referencia_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    setImprimir({ cpe: f, items: items?.length ? items : [{ item: 1, descripcion: 'SERVICIO', cantidad: 1, unidad: 'ZZ', valor_unitario: f.base, total: f.total }], referencia: (refQ as any).data });
  };
  useEffect(() => {
    if (!imprimir) return;
    const t = setTimeout(() => imprimirCuandoCargue(() => setImprimir(null)), 400);
    return () => clearTimeout(t);
  }, [imprimir]);

  const resumen = useMemo(() => {
    const fs = (filas as any[]).filter(f => f.estado !== 'ANULADO');
    return { pendientes: fs.filter(f => ['PENDIENTE', 'ENVIADO', 'OBSERVADO'].includes(f.sunat_estado)).length, rechazados: fs.filter(f => f.sunat_estado === 'RECHAZADO').length };
  }, [filas]);

  return (
    <Page>
      <PageHeader title="Comprobantes electrónicos" subtitle="Facturas, boletas y notas de crédito · envío directo a SUNAT">
        <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />
        {puede(rol, ['CONTABILIDAD', 'VENTAS']) && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Emitir</button>}
      </PageHeader>

      {puedeEnviar && estado && !estado.configurado && (
        <div className="card p-3 mb-3 border-amber-300 bg-amber-50 text-amber-800 text-sm flex gap-2 items-start">
          <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
          <span>El envío a SUNAT todavía no tiene el certificado digital ni la clave SOL. Los comprobantes se numeran y quedan <b>en cola</b>; se envían solos apenas se configure.</span>
        </div>
      )}
      {puedeEnviar && estado?.configurado && estado.endpoint !== 'PRODUCCION' && (
        <div className="card p-3 mb-3 border-red-300 bg-red-50 text-red-800 text-sm flex gap-2 items-start">
          <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
          <span>Atención: el envío apunta al <b>ambiente de PRUEBAS</b> de SUNAT. Los comprobantes aceptados ahí no tienen validez tributaria.</span>
        </div>
      )}
      {(resumen.pendientes > 0 || resumen.rechazados > 0) && (
        <p className="text-xs text-slate-600 mb-2">{resumen.pendientes} en cola o en envío · {resumen.rechazados} rechazado(s) en el mes</p>
      )}

      {puedeEnviar && <Tabs value={vista} onChange={setVista} opciones={[{ id: 'mes', label: 'Comprobantes del mes' }, { id: 'buscar', label: 'Buscar por RUC o razón social' }]} />}
      {vista === 'buscar' && <Registro key={`${anio}-${mes}`} lado="VENTA" anio={anio} mes={mes} />}
      {vista === 'mes' && <Tabla
        cargando={isLoading} filas={filas as any[]} clave={(f: any) => f.id} vacio="Sin comprobantes en el mes"
        columnas={[
          { titulo: 'Comprobante', celda: (f: any) => <span className="font-mono font-semibold">{f.serie}-{String(f.numero).padStart(6, '0')}</span> },
          { titulo: 'Tipo', celda: (f: any) => <span className="text-xs">{TIPO[f.tipo] ?? f.tipo}{f.detraccion_monto > 0 && <><br /><span className="text-slate-500">Detracción S/ {Number(f.detraccion_monto)}</span></>}</span> },
          { titulo: 'Fecha', celda: (f: any) => fecha(f.fecha_emision) },
          { titulo: 'Cliente', celda: (f: any) => <span className="text-xs">{f.receptor_nombre}<br /><span className="text-slate-500">{f.receptor_doc}{f.placa ? ` · ${f.placa}` : ''}</span></span> },
          { titulo: 'Total', celda: (f: any) => <span className="font-mono">{dinero(f.total, f.moneda)}</span>, className: 'text-right' },
          { titulo: 'SUNAT', celda: (f: any) => <EstadoSunat f={f} /> },
          { titulo: '', celda: (f: any) => (
            <div className="flex gap-1 justify-end" onClick={e => e.stopPropagation()}>
              {puedeEnviar && f.estado !== 'ANULADO' && ['PENDIENTE', 'OBSERVADO'].includes(f.sunat_estado) && (
                <button className="btn-secondary px-2 min-h-[34px]" title="Enviar a SUNAT ahora" disabled={enviar.isPending} onClick={() => enviar.mutate(f.id)}>
                  {f.sunat_intentos > 0 ? <RefreshCw size={15} /> : <Send size={15} />}</button>
              )}
              <button className="btn-secondary px-2 min-h-[34px]" title="Imprimir" onClick={() => verImpreso(f)}><Printer size={15} /></button>
              {f.xml_path && <button className="btn-secondary px-2 min-h-[34px]" title="XML firmado" onClick={() => abrirArchivo(f.xml_path)}><FileCode size={15} /></button>}
              {f.cdr_path && <button className="btn-secondary px-2 min-h-[34px]" title="Constancia de SUNAT (CDR)" onClick={() => abrirArchivo(f.cdr_path)}><FileCheck2 size={15} /></button>}
              {puede(rol, ['CONTABILIDAD']) && f.estado !== 'ANULADO' && (['PENDIENTE', 'ENVIADA'].includes(f.baja_estado)
                ? <button className="btn-secondary px-2 min-h-[34px]" title="Consultar la baja en SUNAT" disabled={baja.isPending} onClick={() => baja.mutate(f.id)}><RefreshCw size={15} /></button>
                : <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular / dar de baja" aria-label="Anular o dar de baja" onClick={() => setAnular(f)}><Ban size={15} /></button>)}
            </div>
          ) },
        ]}
      />}
      {nuevo && <Emitir onClose={() => setNuevo(false)} onEmitido={id => enviar.mutate(id)} />}
      {anular && <Anular f={anular} dias={Number(cfgSunat?.baja_dias ?? 7)} onClose={() => setAnular(null)} />}
      {imprimir && <PrintComprobante cpe={imprimir.cpe} items={imprimir.items} referencia={imprimir.referencia} empresa={empresa} cuentaBn={cfgSunat?.detraccion?.cuenta_bn} />}
    </Page>
  );
}

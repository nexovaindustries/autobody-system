import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus, Ban } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fechaHora, hoyLima } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Page, PageHeader, Modal, Tabla, Badge, Field, Tabs } from '@/components/ui/kit';
import { CampoTC } from '@/components/ui/TipoCambio';
import MovimientoCaja from '@/components/caja/MovimientoCaja';
import LibroCaja, { CAJAS, type Caja } from '@/components/caja/LibroCaja';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const CONCEPTOS = [['DEDUCIBLE', 'Deducible'], ['SEGURO', 'Monto seguro'], ['PARTICULAR', 'Monto particular'], ['GUARDIANIA', 'Guardianía'], ['ADELANTO', 'Adelanto'], ['OTRO', 'Otro']];
const MEDIOS = [['EFECTIVO', 'Efectivo'], ['TRANSFERENCIA', 'Transferencia'], ['DEPOSITO', 'Depósito'], ['TARJETA', 'Tarjeta'], ['YAPE_PLIN', 'Yape / Plin'], ['CHEQUE', 'Cheque']];

function NuevoCobro({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [ot, setOt] = useState('');
  const [f, setF] = useState({ concepto: 'PARTICULAR', medio: 'EFECTIVO', banco: '', operacion_numero: '', moneda: 'PEN', tipo_cambio: '', monto: '', pagador: '', fecha: hoyLima() });
  const b = useBorrador('cobro', { ot, f }, v => { setOt(v.ot); setF(v.f); });
  const { data: orden } = useQuery({
    queryKey: ['orden-ot', ot],
    enabled: ot.length >= 4,
    queryFn: async () => (await supabase.from('orders').select('id, numero_ot, cotizacionId, clienteId, cliente:customers(nombre, dni_ruc), vehiculo:vehicles(placa), cotizacion:quotations(total, moneda, aseguradora)').eq('numero_ot', Number(ot)).maybeSingle()).data,
  });
  const m = useMutation({
    mutationFn: () => rpc('registrar_cobro', {
      p: {
        ...f, fecha: f.fecha, tipo_cambio: f.tipo_cambio || null, orden_id: (orden as any)?.id, cotizacion_id: (orden as any)?.cotizacionId,
        cliente_id: (orden as any)?.clienteId, numero_ot: ot || null, pagador: f.pagador || (orden as any)?.cliente?.nombre, pagador_doc: (orden as any)?.cliente?.dni_ruc,
      },
    }),
    onSuccess: () => { b.limpiar(); toast.success('Cobro registrado'); qc.invalidateQueries({ queryKey: ['cobros'] }); qc.invalidateQueries({ queryKey: ['caja'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  const o: any = orden;
  return (
    <Modal title="Registrar cobro" onClose={onClose}>
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="O.T."><input className="input font-mono" inputMode="numeric" value={ot} onChange={e => setOt(e.target.value.replace(/\D/g, ''))} placeholder="12515" /></Field>
        <div className="text-sm self-end min-h-[44px] flex items-center">
          {o ? <span><b>{o.vehiculo?.placa}</b> · {o.cliente?.nombre} · {o.cotizacion?.aseguradora} · total {dinero(o.cotizacion?.total, o.cotizacion?.moneda)}</span>
            : ot.length >= 4 ? <span className="text-amber-700">Sin orden con esa O.T. (se registra igual)</span> : null}
        </div>
        <Field label="Concepto"><select className="select" value={f.concepto} onChange={e => setF({ ...f, concepto: e.target.value })}>{CONCEPTOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Medio"><select className="select" value={f.medio} onChange={e => setF({ ...f, medio: e.target.value })}>{MEDIOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.medio !== 'EFECTIVO' && f.medio !== 'YAPE_PLIN' && <Field label="Banco"><select className="select" value={f.banco || 'BCP'} onChange={e => setF({ ...f, banco: e.target.value })}>
          <option value="BCP">BCP</option><option value="BBVA">BBVA (Continental)</option></select></Field>}
        {f.medio !== 'EFECTIVO' && <Field label="N° operación"><input className="input" value={f.operacion_numero} onChange={e => setF({ ...f, operacion_numero: e.target.value })} /></Field>}
        <Field label="Moneda"><select className="select" value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}><option value="PEN">Soles</option><option value="USD">Dólares</option></select></Field>
        {f.moneda === 'USD' && <CampoTC fecha={f.fecha} valor={f.tipo_cambio} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />}
        <Field label="Monto"><input className="input text-right font-mono" type="number" step="any" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Field>
        <Field label="Pagador"><input className="input" value={f.pagador} onChange={e => setF({ ...f, pagador: e.target.value })} placeholder={o?.cliente?.nombre || 'Cliente / aseguradora'} /></Field>
        <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-slate-500 mt-3">El efectivo entra a la Caja otros de su moneda. Es control interno: no genera asiento contable.</p>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={m.isPending || !(Number(f.monto) > 0)} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Registrar cobro'}</button>
      </div>
    </Modal>
  );
}

function Cobranzas() {
  const [desde, setDesde] = useState(hoyLima());
  const [hasta, setHasta] = useState(hoyLima());
  const [nuevo, setNuevo] = useState(false);
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);

  const { data: cobros = [], isLoading } = useQuery({
    queryKey: ['cobros', desde, hasta],
    queryFn: async () => (await supabase.from('payments')
      .select('*, orden:orders(numero_ot, vehiculo:vehicles(placa))')
      .gte('fecha', `${desde}T00:00:00-05:00`).lte('fecha', `${hasta}T23:59:59-05:00`).order('fecha', { ascending: false })).data ?? [],
  });

  const anular = useMutation({
    mutationFn: (id: string) => { const motivo = window.prompt('Motivo de la anulación'); if (!motivo) throw new Error('Anulación cancelada'); return rpc('anular_cobro', { p_id: id, p_motivo: motivo }); },
    onSuccess: () => { toast.success('Cobro anulado'); qc.invalidateQueries({ queryKey: ['cobros'] }); qc.invalidateQueries({ queryKey: ['caja'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const resumen = useMemo(() => {
    const r: Record<string, number> = {};
    (cobros as any[]).filter(c => c.estado === 'REGISTRADO').forEach(c => {
      const k = `${c.medio === 'EFECTIVO' ? 'Caja' : 'Banco'} ${c.moneda === 'USD' ? 'US$' : 'S/.'}`;
      r[k] = (r[k] || 0) + Number(c.monto);
    });
    return r;
  }, [cobros]);

  return (
    <>
      <div className="flex flex-wrap gap-2 mb-4">
        <input type="date" className="input w-40" value={desde} onChange={e => setDesde(e.target.value)} />
        <input type="date" className="input w-40" value={hasta} onChange={e => setHasta(e.target.value)} />
        {puede(rol, ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA']) && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Registrar cobro</button>}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {['Caja S/.', 'Caja US$', 'Banco S/.', 'Banco US$'].map(k => (
          <div key={k} className="card p-4"><p className="label">{k}</p><p className="text-xl font-bold font-mono">{(resumen[k] || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</p></div>
        ))}
      </div>
      <Tabla
        cargando={isLoading} filas={cobros as any[]} clave={(c: any) => c.id} vacio="Sin cobros en el rango"
        columnas={[
          { titulo: 'Fecha', celda: (c: any) => <span className="text-xs">{fechaHora(c.fecha)}</span> },
          { titulo: 'O.T.', celda: (c: any) => <span className="font-mono">{c.orden?.numero_ot ?? '—'}</span> },
          { titulo: 'Placa', celda: (c: any) => <span className="font-mono text-xs">{c.orden?.vehiculo?.placa ?? '—'}</span> },
          { titulo: 'Concepto', celda: (c: any) => CONCEPTOS.find(x => x[0] === c.concepto)?.[1] },
          { titulo: 'Pagador', celda: (c: any) => <span className="text-xs">{c.pagador ?? '—'}</span> },
          { titulo: 'Medio', celda: (c: any) => <span className="text-xs">{MEDIOS.find(x => x[0] === c.medio)?.[1]}{c.banco ? ` · ${c.banco}` : ''}</span> },
          { titulo: 'Monto', celda: (c: any) => <span className="font-mono font-semibold">{dinero(c.monto, c.moneda)}</span>, className: 'text-right' },
          { titulo: 'Estado', celda: (c: any) => <Badge tono={c.estado === 'ANULADO' ? 'rojo' : 'verde'}>{c.estado}</Badge> },
          { titulo: '', celda: (c: any) => c.estado === 'REGISTRADO' && puede(rol, ['CONTABILIDAD']) ? <button className="btn-ghost px-2 text-red-600" onClick={() => anular.mutate(c.id)} title="Anular"><Ban size={15} /></button> : null },
        ]}
      />
      {nuevo && <NuevoCobro onClose={() => setNuevo(false)} />}
    </>
  );
}

type Pestania = 'movimiento' | 'cobranzas' | 'otros' | 'chica';
export default function CajaPage() {
  const rol = useAuthStore(s => s.user?.role);
  const [tab, setTab] = useState<Pestania>('movimiento');
  const [moneda, setMoneda] = useState<Caja>('COBRANZAS_PEN');
  const chica = puede(rol, ['CONTABILIDAD', 'GERENCIA']);
  return (
    <Page>
      <PageHeader title="Caja y cobranzas" subtitle="Movimiento general, cobranzas, caja chica y caja otros" />
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'movimiento', label: 'Movimiento de caja' }, { id: 'cobranzas', label: 'Cobranzas' }, ...(chica ? [{ id: 'chica' as const, label: 'Caja chica' }] : []), { id: 'otros', label: 'Caja otros' }]} />
      {tab === 'movimiento' && <MovimientoCaja />}
      {tab === 'cobranzas' && <Cobranzas />}
      {tab === 'chica' && <LibroCaja key="chica" caja="CHICA" />}
      {tab === 'otros' && <>
        <div className="flex gap-2 mb-4" role="group" aria-label="Moneda de la caja">{(['COBRANZAS_PEN', 'COBRANZAS_USD'] as Caja[]).map(c => <button key={c} className={c === moneda ? 'btn-primary' : 'btn-secondary'} aria-pressed={c === moneda} onClick={() => setMoneda(c)}>{CAJAS[c].replace('Caja otros ', '').replace(/^./, x => x.toUpperCase())}</button>)}</div>
        <LibroCaja key={moneda} caja={moneda} /></>}
    </Page>
  );
}

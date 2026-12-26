import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { ArrowLeftRight, Ban, Calculator, Download, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima } from '@/lib/db';
import { exportarExcel } from '@/lib/excel';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Modal, Tabla, Badge, Field, Empty } from '@/components/ui/kit';
import { CampoTC } from '@/components/ui/TipoCambio';
import { Autocompletar, BuscadorTercero, NombreCuenta, type Cuenta } from '@/components/ui/Buscador';
import { refrescarLibros } from '@/components/contabilidad/Asientos';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

export type Caja = 'COBRANZAS_PEN' | 'COBRANZAS_USD' | 'CHICA';
export const CAJAS: Record<Caja, string> = { COBRANZAS_PEN: 'Caja otros soles', COBRANZAS_USD: 'Caja otros dólares', CHICA: 'Caja chica' };
export const monedaDe = (c: Caja) => (c === 'COBRANZAS_USD' ? 'USD' : 'PEN');
const PERSONAS = ['Rosa', 'Noemi', 'Sra. María', 'Delia', 'CV'];
const n = (v: any) => Number(v) || 0;
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const f2 = (v: any) => n(v).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inicioMes = () => `${hoyLima().slice(0, 8)}01`;

interface Fila { id: number; clase: string; fecha: string; serie: string | null; numero: string | null; persona: string | null; placa: string | null; descripcion: string; ingreso: number; egreso: number; saldo: number; transferencia: string | null; entrega_id: number | null; payment_id: string | null; usuario: string | null; cuenta: string | null; purchase_id: string | null; voucher: string | null }
interface Libro { saldo_inicial: number; filas: Fila[]; apertura: { fecha: string; monto: number } | null }

const Personas = () => <datalist id="caja-personas">{PERSONAS.map(p => <option key={p} value={p} />)}</datalist>;

interface Compra { id: string; tercero_nombre: string; serie: string; numero: string; moneda: string; tipo_cambio: number | null; saldo: number; detraccion_pendiente: number; es_nc: boolean }
type Opcion = { compra: Compra; cuenta?: undefined } | { cuenta: Cuenta; compra?: undefined };
/** Contrapartida contable de caja chica: una cuenta del plan o una compra registrada que se paga. */
function Imputar({ cuenta, compraId, etiqueta, anio, conCompras = true, onCuenta, onCompra }: {
  cuenta: string; compraId: string; etiqueta: string; anio: number; conCompras?: boolean; onCuenta: (codigo: string) => void; onCompra: (c: Compra, soles: number) => void;
}) {
  const soles = (c: Compra) => Math.max(0, r2(n(c.saldo) * (c.moneda === 'USD' ? n(c.tipo_cambio) : 1) - n(c.detraccion_pendiente)));
  return (
    <>
      <Autocompletar<Opcion> valor={compraId ? etiqueta : cuenta} onTexto={onCuenta} clave={['imputar', anio, conCompras]} ariaLabel="Cuenta contable o compra"
        placeholder={conCompras ? 'Cuenta o compra' : 'Cuenta'} id={o => o.compra?.id ?? o.cuenta!.codigo} vacio="Ninguna cuenta ni compra pendiente coincide"
        buscar={async t => {
          const [compras, cuentas] = await Promise.all([
            conCompras ? rpc<Compra[]>('documentos_pendientes', { p_lado: 'COMPRA', p_doc: null }) : Promise.resolve([] as Compra[]),
            rpc<Cuenta[]>('buscar_cuentas', { p_anio: anio, p_texto: t, p_clase: null })]);
          const b = t.toUpperCase();
          return [...compras.filter(c => !c.es_nc && n(c.saldo) > 0 && `${c.serie}-${c.numero} ${c.tercero_nombre}`.toUpperCase().includes(b)).slice(0, 8).map(compra => ({ compra })), ...cuentas.map(c => ({ cuenta: c }))];
        }}
        fila={o => (o.compra
          ? <><span className="font-medium">Compra {o.compra.serie}-{o.compra.numero}</span> · {dinero(o.compra.saldo, o.compra.moneda)}<span className="block text-xs text-slate-500">{o.compra.tercero_nombre}</span></>
          : <><span className="font-mono text-xs font-semibold">{o.cuenta.codigo}</span> {o.cuenta.nombre}</>)}
        onElegir={o => (o.compra ? onCompra(o.compra, soles(o.compra)) : onCuenta(o.cuenta.codigo))} />
      {compraId ? <span className="block text-[11px] text-slate-500">Paga una compra registrada</span> : <NombreCuenta codigo={cuenta} anio={anio} />}
    </>
  );
}
const Pie = ({ onClose, ocupado, listo, onOk, texto = 'Guardar' }: { onClose: () => void; ocupado: boolean; listo: boolean; onOk: () => void; texto?: string }) => (
  <div className="flex justify-end gap-2 mt-4"><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
    <button type="button" className="btn-primary" disabled={ocupado || !listo} onClick={onOk}>{ocupado ? 'Guardando…' : texto}</button></div>
);
/** Guarda en la base, refresca las cajas y cierra. */
function useGuardar<T>(fn: () => Promise<T>, ok: string | ((r: T) => string), alTerminar: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: r => { toast.success(typeof ok === 'string' ? ok : ok(r)); qc.invalidateQueries({ queryKey: ['caja'] }); refrescarLibros(qc); alTerminar(); },
    onError: (e: any) => toast.error(e.message),
  });
}

function Movimiento({ caja, fila, onClose }: { caja: Caja; fila?: Fila; onClose: () => void }) {
  const [f, setF] = useState({ fecha: fila?.fecha ?? hoyLima(), sentido: fila ? (n(fila.ingreso) ? 'I' : 'E') : caja === 'CHICA' ? 'E' : 'I', serie: fila?.serie ?? '', numero: fila?.numero ?? '',
    persona: fila?.persona ?? '', placa: fila?.placa ?? '', descripcion: fila?.descripcion ?? '', monto: fila ? String(n(fila.ingreso) || n(fila.egreso)) : '', a_rendir: fila?.clase === 'ENTREGA',
    cuenta: fila?.cuenta ?? '', purchase_id: fila?.purchase_id ?? '', etiqueta: fila?.purchase_id ? `Compra ${fila.serie ?? ''}-${fila.numero ?? ''}` : '' });
  const b = useBorrador(`caja-${caja}-${fila?.id ?? 'nuevo'}`, f, setF);
  const rendir = caja === 'CHICA' && f.sentido === 'E' && f.a_rendir;
  const contable = caja === 'CHICA' && !rendir;
  const m = useGuardar(() => rpc('caja_guardar_movimiento', { p: { id: fila?.id ?? null, caja, fecha: f.fecha, serie: f.serie, numero: f.numero, persona: f.persona, placa: f.placa, descripcion: f.descripcion,
    ingreso: f.sentido === 'I' ? f.monto : 0, egreso: f.sentido === 'E' ? f.monto : 0, a_rendir: rendir,
    cuenta: contable ? f.cuenta : null, purchase_id: contable ? f.purchase_id || null : null } }), fila ? 'Movimiento actualizado' : 'Movimiento registrado', () => { b.limpiar(); onClose(); });
  return (
    <Modal title={`${fila ? 'Editar' : 'Nuevo'} movimiento · ${CAJAS[caja]}`} onClose={onClose} ancho="max-w-xl">
      <AvisoBorrador b={b} /><Personas />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        <Field label="Tipo"><select className="select" value={f.sentido} onChange={e => setF({ ...f, sentido: e.target.value, purchase_id: '', etiqueta: '' })}><option value="I">Ingreso</option><option value="E">Egreso</option></select></Field>
        <Field label="Serie"><input className="input font-mono uppercase" value={f.serie} onChange={e => setF({ ...f, serie: e.target.value.toUpperCase() })} /></Field>
        <Field label="Nº"><input className="input font-mono" value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} /></Field>
        {rendir
          ? <Field label="Responsable" className="col-span-2 sm:col-span-1"><input className="input" list="caja-personas" value={f.persona} onChange={e => setF({ ...f, persona: e.target.value })} /></Field>
          : <Field label="Proveedor / cliente / responsable" className="col-span-2 sm:col-span-1"><BuscadorTercero ambito={f.sentido === 'I' ? 'CLIENTE' : 'PROVEEDOR'} valor={f.persona} onTexto={v => setF({ ...f, persona: v })} onElegir={t => setF({ ...f, persona: t.nombre })} /></Field>}
        <Field label="Placa"><input className="input font-mono uppercase" value={f.placa} onChange={e => setF({ ...f, placa: e.target.value.toUpperCase() })} /></Field>
        <Field label="Descripción" className="col-span-2"><input className="input" value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Field>
        <Field label={`Importe (${monedaDe(caja) === 'USD' ? 'US$' : 'S/'})`}><input className="input text-right font-mono" type="number" step="0.01" min="0" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Field>
        {caja === 'CHICA' && f.sentido === 'E' && <label className="flex items-center gap-2 text-sm self-end min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={f.a_rendir} onChange={e => setF({ ...f, a_rendir: e.target.checked })} /> Entrega a rendir</label>}
        {contable && <Field label={f.sentido === 'E' ? 'Cuenta contable o compra que paga' : 'Cuenta contable (de dónde viene)'} className="col-span-2">
          <Imputar cuenta={f.cuenta} compraId={f.purchase_id} etiqueta={f.etiqueta} anio={Number(f.fecha.slice(0, 4)) || Number(hoyLima().slice(0, 4))} conCompras={f.sentido === 'E'}
            onCuenta={c => setF(p => ({ ...p, cuenta: c, purchase_id: '', etiqueta: '' }))}
            onCompra={(c, s) => setF(p => ({ ...p, cuenta: '', purchase_id: c.id, etiqueta: `Compra ${c.serie}-${c.numero}`, serie: c.serie, numero: c.numero, persona: c.tercero_nombre, descripcion: p.descripcion || `Pago ${c.serie}-${c.numero}`, monto: String(s) }))} />
        </Field>}
      </div>
      {contable && f.sentido === 'E' && <p className="text-xs text-slate-500 mt-3">Si es una factura con IGV, regístrela primero en Compras y elíjala aquí.</p>}
      <Pie onClose={onClose} ocupado={m.isPending} listo={!!f.fecha && !!f.descripcion.trim() && n(f.monto) > 0 && (!rendir || !!f.persona.trim()) && (!contable || !!f.cuenta || !!f.purchase_id)} onOk={() => m.mutate()} />
    </Modal>
  );
}

function Transferir({ caja, onClose }: { caja: Caja; onClose: () => void }) {
  const destinos = (Object.keys(CAJAS) as Caja[]).filter(c => c !== caja);
  const [f, setF] = useState({ destino: (caja === 'CHICA' ? 'COBRANZAS_PEN' : 'CHICA') as Caja, fecha: hoyLima(), monto: '', tipo_cambio: '', descripcion_salida: '', descripcion_entrada: '', persona: '' });
  const b = useBorrador(`caja-transferir-${caja}`, f, setF);
  const cambia = monedaDe(caja) !== monedaDe(f.destino);
  const llega = !cambia ? n(f.monto) : !n(f.tipo_cambio) ? 0 : r2(caja === 'COBRANZAS_USD' ? n(f.monto) * n(f.tipo_cambio) : n(f.monto) / n(f.tipo_cambio));
  const sal = f.destino === 'CHICA' ? 'A caja chica' : f.destino === 'COBRANZAS_PEN' ? 'A caja soles' : 'A caja dólares';
  const m = useGuardar(() => rpc('caja_transferir', { p: { ...f, origen: caja } }), 'Transferencia registrada en las dos cajas', () => { b.limpiar(); onClose(); });
  return (
    <Modal title={`Transferir desde ${CAJAS[caja].toLowerCase()}`} onClose={onClose} ancho="max-w-xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Hacia"><select className="select" value={f.destino} onChange={e => setF({ ...f, destino: e.target.value as Caja })}>{destinos.map(c => <option key={c} value={c}>{CAJAS[c]}</option>)}</select></Field>
        <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        <Field label={`Sale (${monedaDe(caja) === 'USD' ? 'US$' : 'S/'})`}><input className="input text-right font-mono" type="number" step="0.01" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Field>
        {cambia && <CampoTC fecha={f.fecha} valor={f.tipo_cambio} onChange={v => setF(p => ({ ...p, tipo_cambio: v }))} />}
        <Field label="Responsable"><input className="input" value={f.persona} onChange={e => setF({ ...f, persona: e.target.value })} /></Field>
        <Field label="Sale como" className="col-span-2"><input className="input" value={f.descripcion_salida} placeholder={sal} onChange={e => setF({ ...f, descripcion_salida: e.target.value })} /></Field>
        <Field label="Entra como" className="col-span-2">
          <input className="input" list="caja-entradas" value={f.descripcion_entrada} placeholder={f.destino === 'CHICA' ? 'De caja otros' : `De ${CAJAS[caja].replace('Caja', 'caja')}`} onChange={e => setF({ ...f, descripcion_entrada: e.target.value })} />
          <datalist id="caja-entradas"><option value="De caja otros" /><option value="Fondo de caja" /></datalist>
        </Field>
      </div>
      {cambia && llega > 0 && <p className="text-sm text-slate-600 mt-3">Entran <b>{dinero(llega, monedaDe(f.destino))}</b> a {CAJAS[f.destino].toLowerCase()}.</p>}
      <Pie onClose={onClose} ocupado={m.isPending} listo={llega > 0 && !!f.fecha} onOk={() => m.mutate()} texto="Transferir" />
    </Modal>
  );
}

function SaldoInicial({ caja, apertura, onClose }: { caja: Caja; apertura: Libro['apertura']; onClose: () => void }) {
  const [f, setF] = useState({ fecha: apertura?.fecha ?? inicioMes(), monto: apertura ? String(apertura.monto) : '' });
  const m = useGuardar(() => rpc('caja_fijar_saldo_inicial', { p_caja: caja, p_fecha: f.fecha, p_monto: Number(f.monto) }), 'Saldo inicial guardado', onClose);
  return (
    <Modal title={`Saldo inicial · ${CAJAS[caja]}`} onClose={onClose} ancho="max-w-md">
      <div className="grid grid-cols-2 gap-3">
        <Field label="A la fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        <Field label="Monto"><input className="input text-right font-mono" type="number" step="0.01" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-slate-500 mt-3">Es lo que había en la caja al empezar a usar el sistema. Los meses siguientes arrastran solos su saldo.{caja === 'CHICA' && ' No genera asiento: el saldo contable de apertura se registra en Asientos diarios.'}</p>
      <Pie onClose={onClose} ocupado={m.isPending} listo={!!f.fecha && f.monto !== ''} onOk={() => m.mutate()} />
    </Modal>
  );
}

const DENOMINACIONES: Record<string, number[]> = { PEN: [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1], USD: [100, 50, 20, 10, 5, 2, 1] };
/** Deja en cero la diferencia de un arqueo: con lo que faltaba registrar o con un ajuste por el sobrante o faltante. */
function Cuadrar({ arqueo, caja, onClose }: { arqueo: any; caja: Caja; onClose: () => void }) {
  const falta = n(arqueo.diferencia) < 0, mon = monedaDe(caja), anio = Number(String(arqueo.fecha).slice(0, 4));
  const [f, setF] = useState({ modo: 'CORREGIDO', nota: '', cuenta: caja === 'CHICA' ? (falta ? '65.9.0.004' : '75.9.9.001') : '' });
  const { data: ahora } = useQuery({ queryKey: ['caja', 'saldo', caja, arqueo.fecha], queryFn: () => rpc<number>('caja_saldo', { p_caja: caja, p_hasta: arqueo.fecha }) });
  const queda = ahora == null ? null : r2(n(arqueo.contado) - n(ahora));
  const m = useGuardar(() => rpc('caja_cuadrar_arqueo', { p_id: arqueo.id, p_modo: f.modo, p_nota: f.nota, p_cuenta: f.modo === 'AJUSTE' ? f.cuenta || null : null }), 'Arqueo cuadrado: diferencia en cero', onClose);
  return (
    <Modal title={`Cuadrar arqueo del ${fecha(arqueo.fecha)}`} onClose={onClose} ancho="max-w-lg">
      <p className="text-sm mb-3">Se contó {dinero(arqueo.contado, mon)}. En ese momento {falta ? 'faltaban' : 'sobraban'} <b>{dinero(Math.abs(n(arqueo.diferencia)), mon)}</b>. Con lo registrado hasta ahora la diferencia es <b className={queda ? 'text-red-600' : 'text-green-700'}>{queda == null ? '…' : dinero(queda, mon)}</b>.</p>
      <div className="flex flex-col gap-2 text-sm mb-3">
        <label className="flex gap-2 items-start"><input type="radio" className="w-5 h-5" checked={f.modo === 'CORREGIDO'} onChange={() => setF({ ...f, modo: 'CORREGIDO' })} /><span><b>Ya registré lo que faltaba.</b> La diferencia tiene que estar en cero.</span></label>
        <label className="flex gap-2 items-start"><input type="radio" className="w-5 h-5" checked={f.modo === 'AJUSTE'} onChange={() => setF({ ...f, modo: 'AJUSTE' })} /><span><b>No se encontró la causa.</b> Registrar el {falta ? 'faltante' : 'sobrante'} como movimiento de la caja.</span></label>
      </div>
      {f.modo === 'AJUSTE' && caja === 'CHICA' && <Field label="Cuenta contable del ajuste" className="mb-3"><Imputar cuenta={f.cuenta} compraId="" etiqueta="" anio={anio} conCompras={false} onCuenta={c => setF({ ...f, cuenta: c })} onCompra={() => {}} /></Field>}
      <Field label="Explicación"><textarea className="input resize-none" rows={2} value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} /></Field>
      {f.modo === 'AJUSTE' && queda != null && queda !== n(arqueo.diferencia) && <p className="text-xs text-amber-700 mt-2">Después del conteo cambió algún movimiento: revise antes de ajustar, o haga un arqueo nuevo.</p>}
      <Pie onClose={onClose} ocupado={m.isPending} listo={!!f.nota.trim() && (f.modo === 'CORREGIDO' ? queda === 0 : caja !== 'CHICA' || !!f.cuenta)} onOk={() => m.mutate()} texto="Dejar en cero" />
    </Modal>
  );
}

export function Arqueo({ caja, edita, onClose }: { caja: Caja; edita: boolean; onClose: () => void }) {
  const mon = monedaDe(caja);
  const [f, setF] = useState({ fecha: hoyLima(), conteo: {} as Record<string, string>, observacion: '' });
  const b = useBorrador(`caja-arqueo-${caja}`, f, setF);
  const contado = r2(Object.entries(f.conteo).reduce((a, [d, c]) => a + Number(d) * n(c), 0));
  const { data: saldo } = useQuery({ queryKey: ['caja', 'saldo', caja, f.fecha], queryFn: () => rpc<number>('caja_saldo', { p_caja: caja, p_hasta: f.fecha }), enabled: !!f.fecha });
  const { data: previos = [] } = useQuery({ queryKey: ['caja', 'arqueos', caja], queryFn: () => q<any[]>(supabase.from('caja_arqueos').select('*').eq('caja', caja).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(12)) });
  const dif = r2(contado - n(saldo));
  const conta = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']);
  const [cuadrar, setCuadrar] = useState<any | null>(null);
  const m = useGuardar(() => rpc('caja_arquear', { p_caja: caja, p_fecha: f.fecha, p_conteo: f.conteo, p_contado: contado, p_observacion: f.observacion }), 'Arqueo guardado', () => { b.limpiar(); onClose(); });
  return (
    <Modal title={`Arqueo · ${CAJAS[caja]}`} onClose={onClose} ancho="max-w-2xl">
      {edita && <>
        <AvisoBorrador b={b} />
        <div className="grid sm:grid-cols-2 gap-5">
          <div>
            <p className="label">Billetes y monedas</p>
            {DENOMINACIONES[mon].map(d => (
              <label key={d} className="grid grid-cols-3 gap-2 items-center mb-1 text-sm">
                <span className="font-mono text-right">{d < 1 ? d.toFixed(2) : d}</span>
                <input className="input text-right font-mono min-h-[36px] py-1" type="number" min="0" step="1" aria-label={`Cantidad de ${d}`} value={f.conteo[d] ?? ''} onChange={e => setF({ ...f, conteo: { ...f.conteo, [d]: e.target.value } })} />
                <span className="font-mono text-right text-slate-500">{f2(d * n(f.conteo[d]))}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
            <dl className="card p-3 text-sm grid grid-cols-2 gap-y-1.5">
              <dt>Contado</dt><dd className="text-right font-mono font-semibold">{f2(contado)}</dd>
              <dt>Saldo del sistema</dt><dd className="text-right font-mono">{f2(saldo)}</dd>
              <dt className="font-semibold">Diferencia</dt><dd className={`text-right font-mono font-bold ${dif ? 'text-red-600' : 'text-green-700'}`}>{f2(dif)}{dif ? (dif > 0 ? ' (sobra)' : ' (falta)') : ''}</dd>
            </dl>
            <Field label={dif ? 'Explicación de la diferencia (obligatoria)' : 'Observación'}><textarea className="input resize-none" rows={3} value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} /></Field>
          </div>
        </div>
        <Pie onClose={onClose} ocupado={m.isPending} listo={!!f.fecha && saldo != null && (!dif || !!f.observacion.trim())} onOk={() => m.mutate()} texto="Guardar arqueo" />
      </>}
      {previos.length > 0 && <div className="mt-5"><p className="label">Arqueos anteriores</p>
        <ul className="text-sm divide-y divide-surface-750">{previos.map(a => (
          <li key={a.id} className="py-2 flex flex-wrap gap-x-4 gap-y-1"><span className="w-20">{fecha(a.fecha)}</span><span className="font-mono">Contado {f2(a.contado)}</span><span className="font-mono text-slate-500">Sistema {f2(a.saldo_sistema)}</span>
            <Badge tono={n(a.diferencia) && !a.cuadre ? 'rojo' : 'verde'}>{!n(a.diferencia) ? 'Cuadró' : a.cuadre ? `Cuadrado (era ${f2(a.diferencia)})` : `Diferencia ${f2(a.diferencia)}`}</Badge>
            {conta && n(a.diferencia) !== 0 && !a.cuadre && <button className="btn-secondary text-xs min-h-[30px] py-0.5" onClick={() => setCuadrar(a)}>Cuadrar</button>}{a.cuadre_nota && <span className="text-xs text-slate-500 w-full">{a.cuadre === 'AJUSTE' ? 'Ajuste' : 'Corregido'}: {a.cuadre_nota}</span>}{a.observacion && <span className="text-xs text-slate-500 w-full">{a.observacion}</span>}</li>))}</ul></div>}
      {!edita && !previos.length && <Empty>Todavía no hay arqueos</Empty>}
      {cuadrar && <Cuadrar arqueo={cuadrar} caja={caja} onClose={() => setCuadrar(null)} />}
    </Modal>
  );
}

type Gasto = { fecha: string; serie: string; numero: string; proveedor: string; placa: string; descripcion: string; importe: string; cuenta: string; purchase_id: string; etiqueta: string };
const gastoVacio = (): Gasto => ({ fecha: hoyLima(), serie: '', numero: '', proveedor: '', placa: '', descripcion: '', importe: '', cuenta: '', purchase_id: '', etiqueta: '' });

function Rendir({ entrega, onClose }: { entrega: any; onClose: () => void }) {
  const [f, setF] = useState({ fecha: hoyLima(), gastos: [gastoVacio()], devolucion: '', reembolsar: false });
  const b = useBorrador(`caja-rendir-${entrega.id}`, f, setF);
  const set = (i: number, c: Partial<Gasto>) => setF(p => ({ ...p, gastos: p.gastos.map((g, j) => (j === i ? { ...g, ...c } : g)) }));
  const validos = f.gastos.filter(g => n(g.importe) > 0);
  const queda = r2(n(entrega.pendiente) - validos.reduce((a, g) => a + n(g.importe), 0) - n(f.devolucion));
  const m = useGuardar(() => rpc<number>('caja_rendir', { p: { entrega_id: entrega.id, fecha: f.fecha, gastos: validos, devolucion: f.devolucion || 0, reembolsar: f.reembolsar } }),
    r => (n(r) ? `Rendición guardada: quedan ${dinero(r)} por rendir` : 'Entrega rendida por completo'), () => { b.limpiar(); onClose(); });
  return (
    <Modal title={`Rendición de ${entrega.persona}`} onClose={onClose} ancho="max-w-4xl">
      <AvisoBorrador b={b} />
      <p className="text-sm text-slate-600 mb-3">{entrega.descripcion} · entregado el {fecha(entrega.fecha)}: <b>{dinero(entrega.entregado)}</b> · por rendir <b>{dinero(entrega.pendiente)}</b></p>
      <p className="label">Gastos</p>
      {f.gastos.map((g, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 mb-3 sm:mb-2">
          <input className="input col-span-6 sm:col-span-2 text-xs" type="date" aria-label="Fecha" value={g.fecha} onChange={e => set(i, { fecha: e.target.value })} />
          <input className="input col-span-3 sm:col-span-1 text-xs uppercase" placeholder="Serie" value={g.serie} onChange={e => set(i, { serie: e.target.value })} />
          <input className="input col-span-3 sm:col-span-1 text-xs" placeholder="Nº" value={g.numero} onChange={e => set(i, { numero: e.target.value })} />
          <div className="col-span-12 sm:col-span-2"><BuscadorTercero valor={g.proveedor} placeholder="Proveedor" onTexto={v => set(i, { proveedor: v })} onElegir={t => set(i, { proveedor: t.nombre })} /></div>
          <input className="input col-span-5 sm:col-span-1 text-xs uppercase font-mono" placeholder="Placa" value={g.placa} onChange={e => set(i, { placa: e.target.value.toUpperCase() })} />
          <input className="input col-span-7 sm:col-span-2 text-xs" placeholder="Descripción" value={g.descripcion} onChange={e => set(i, { descripcion: e.target.value })} />
          <input className="input col-span-10 sm:col-span-2 text-right font-mono" type="number" step="0.01" placeholder="Importe" value={g.importe} onChange={e => set(i, { importe: e.target.value })} />
          <button type="button" className="col-span-2 sm:col-span-1 text-red-500 flex items-center justify-center" aria-label="Quitar gasto" onClick={() => setF(p => ({ ...p, gastos: p.gastos.filter((_, j) => j !== i) }))}><Trash2 size={15} /></button>
          <div className="col-span-12 sm:col-span-6 sm:col-start-3"><Imputar cuenta={g.cuenta ?? ''} compraId={g.purchase_id ?? ''} etiqueta={g.etiqueta ?? ''} anio={Number(f.fecha.slice(0, 4)) || Number(hoyLima().slice(0, 4))}
            onCuenta={c => set(i, { cuenta: c, purchase_id: '', etiqueta: '' })}
            onCompra={(c, s) => set(i, { cuenta: '', purchase_id: c.id, etiqueta: `Compra ${c.serie}-${c.numero}`, serie: c.serie, numero: c.numero, proveedor: c.tercero_nombre, descripcion: g.descripcion || `Pago ${c.serie}-${c.numero}`, importe: String(s) })} /></div>
        </div>
      ))}
      <button type="button" className="btn-secondary text-xs gap-1" onClick={() => setF(p => ({ ...p, gastos: [...p.gastos, gastoVacio()] }))}><Plus size={14} /> Agregar gasto</button>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 items-end">
        <Field label="Fecha de rendición"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        <Field label="Devuelve a la caja (S/)"><input className="input text-right font-mono" type="number" step="0.01" value={f.devolucion} onChange={e => setF({ ...f, devolucion: e.target.value })} /></Field>
        <p className="text-sm min-h-[44px] flex items-center">{queda > 0 ? <>Quedan por rendir&nbsp;<b>{dinero(queda)}</b></> : queda < 0 ? <span className="text-red-600">Gastó {dinero(-queda)} más de lo entregado</span> : 'Queda rendida por completo'}</p>
      </div>
      {queda < 0 && <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={f.reembolsar} onChange={e => setF({ ...f, reembolsar: e.target.checked })} /> Reembolsarle {dinero(-queda)} de caja chica</label>}
      <Pie onClose={onClose} ocupado={m.isPending} listo={(validos.length > 0 || n(f.devolucion) > 0) && (queda >= 0 || f.reembolsar) && validos.every(g => g.cuenta || g.purchase_id)} onOk={() => m.mutate()} texto="Guardar rendición" />
    </Modal>
  );
}

function Entregas({ edita }: { edita: boolean }) {
  const [solo, setSolo] = useState(true);
  const [rendir, setRendir] = useState<any | null>(null);
  const { data = [], isLoading } = useQuery({ queryKey: ['caja', 'entregas', solo], queryFn: () => rpc<any[]>('caja_entregas', { p_solo_pendientes: solo }) });
  const qc = useQueryClient();
  const anular = useMutation({
    mutationFn: (v: { id: number; motivo: string }) => rpc('caja_anular_rendicion', { p_entrega_id: v.id, p_motivo: v.motivo }),
    onSuccess: () => { toast.success('Rendición anulada'); qc.invalidateQueries({ queryKey: ['caja'] }); refrescarLibros(qc); }, onError: (e: any) => toast.error(e.message),
  });
  const porPersona = Object.entries(data.reduce<Record<string, number>>((a, e) => { a[e.persona] = r2((a[e.persona] ?? 0) + n(e.pendiente)); return a; }, {})).filter(x => x[1]);
  return (
    <section className="mb-5">
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <h2 className="font-semibold text-slate-800">Entregas a rendir</h2>
        {porPersona.map(([p, v]) => <Badge key={p} tono="ambar">{p}: {dinero(v)}</Badge>)}
        <label className="flex items-center gap-2 text-sm ml-auto min-h-[32px]"><input type="checkbox" className="w-4 h-4" checked={!solo} onChange={e => setSolo(!e.target.checked)} /> Ver las ya rendidas</label>
      </div>
      {isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={data} clave={(e: any) => String(e.id)} vacio="Nadie tiene dinero por rendir"
          columnas={[
            { titulo: 'Fecha', celda: (e: any) => fecha(e.fecha) },
            { titulo: 'Responsable', celda: (e: any) => <b>{e.persona}</b> },
            { titulo: 'Descripción', celda: (e: any) => <span className="text-xs">{e.descripcion}{e.gastos.length > 0 && <span className="block text-slate-500">{e.gastos.map((g: any) => `${g.descripcion} ${f2(g.importe)}`).join(' · ')}</span>}</span> },
            { titulo: 'Entregado', celda: (e: any) => <span className="font-mono">{f2(n(e.entregado) + n(e.reembolsado))}</span>, className: 'text-right' },
            { titulo: 'Gastos', celda: (e: any) => <span className="font-mono">{f2(e.rendido)}</span>, className: 'text-right' },
            { titulo: 'Devuelto', celda: (e: any) => <span className="font-mono">{f2(e.devuelto)}</span>, className: 'text-right' },
            { titulo: 'Por rendir', celda: (e: any) => <span className={`font-mono font-semibold ${n(e.pendiente) ? 'text-amber-700' : 'text-green-700'}`}>{f2(e.pendiente)}</span>, className: 'text-right' },
            ...(edita ? [{ titulo: '', celda: (e: any) => <div className="flex gap-1 justify-end">
              {n(e.pendiente) !== 0 && <button className="btn-primary text-xs min-h-[34px]" onClick={() => setRendir(e)}>Rendir</button>}
              {(n(e.rendido) > 0 || n(e.devuelto) > 0) && <button className="btn-secondary px-2 min-h-[34px] text-red-600" title="Anular la rendición" aria-label="Anular la rendición" onClick={() => { const m = window.prompt('Motivo para anular la rendición'); if (m?.trim()) anular.mutate({ id: e.id, motivo: m }); }}><Ban size={15} /></button>}
            </div> }] : []),
          ]} />
      )}
      {rendir && <Rendir entrega={rendir} onClose={() => setRendir(null)} />}
    </section>
  );
}

export default function LibroCaja({ caja }: { caja: Caja }) {
  const rol = useAuthStore(s => s.user?.role);
  const edita = puede(rol, caja === 'CHICA' ? ['CONTABILIDAD'] : ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA']);
  const conta = puede(rol, ['CONTABILIDAD']);
  const [desde, setDesde] = useState(inicioMes());
  const [hasta, setHasta] = useState(hoyLima());
  const [ventana, setVentana] = useState<'mov' | 'transf' | 'saldo' | 'arqueo' | null>(null);
  const [editar, setEditar] = useState<Fila | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['caja', 'libro', caja, desde, hasta], enabled: !!desde && !!hasta, queryFn: () => rpc<Libro>('caja_libro', { p_caja: caja, p_desde: desde, p_hasta: hasta }) });
  const anular = useMutation({
    mutationFn: (v: { id: number; motivo: string }) => rpc('caja_anular_movimiento', { p_id: v.id, p_motivo: v.motivo }),
    onSuccess: () => { toast.success('Movimiento anulado'); qc.invalidateQueries({ queryKey: ['caja'] }); refrescarLibros(qc); }, onError: (e: any) => toast.error(e.message),
  });
  const filas = data?.filas ?? [], ini = n(data?.saldo_inicial);
  const ing = r2(filas.reduce((a, x) => a + n(x.ingreso), 0)), egr = r2(filas.reduce((a, x) => a + n(x.egreso), 0));
  const mon = monedaDe(caja);
  const cab = ['Fecha', 'Serie', 'Nº', 'Proveedor / Cliente / Responsable', 'Placa', 'Descripción', 'Ingresos', 'Egresos', 'Saldo acumulado'];
  const excel = () => exportarExcel(`${CAJAS[caja]} ${desde} a ${hasta}.xlsx`, [{ nombre: CAJAS[caja], anchos: [11, 8, 12, 34, 10, 40, 13, 13, 15], filas: [
    [CAJAS[caja].toUpperCase()], cab, [fecha(desde), '', '', '', '', 'SALDO INICIAL', '', '', ini],
    ...filas.map(x => [fecha(x.fecha), x.serie ?? '', x.numero ?? '', x.persona ?? '', x.placa ?? '', x.descripcion, n(x.ingreso), n(x.egreso), n(x.saldo)]),
    ['', '', '', '', '', 'TOTALES', ing, egr, r2(ini + ing - egr)]] }]).catch(e => toast.error(e.message));
  return (
    <>
      <div className="flex flex-wrap gap-2 items-end mb-4">
        <Field label="Desde"><input type="date" className="input" value={desde} onChange={e => setDesde(e.target.value)} /></Field>
        <Field label="Hasta"><input type="date" className="input" value={hasta} onChange={e => setHasta(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button className="btn-secondary gap-1" onClick={excel} disabled={!data}><Download size={16} /> Excel</button>
          <button className="btn-secondary gap-1" onClick={() => setVentana('arqueo')}><Calculator size={16} /> Arqueo</button>
          {conta && <button className="btn-secondary gap-1" onClick={() => setVentana('saldo')}><Landmark size={16} /> Saldo inicial</button>}
          {edita && <button className="btn-secondary gap-1" onClick={() => setVentana('transf')}><ArrowLeftRight size={16} /> Transferir</button>}
          {edita && <button className="btn-primary gap-1" onClick={() => setVentana('mov')}><Plus size={16} /> Movimiento</button>}
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {[['Saldo inicial', ini], ['Ingresos', ing], ['Egresos', egr], ['Saldo', r2(ini + ing - egr)]].map(([k, v]) => <div key={k} className="card p-4"><p className="label">{k}</p><p className="text-xl font-bold font-mono">{dinero(v, mon)}</p></div>)}
      </div>
      {caja === 'CHICA' && <Entregas edita={edita} />}
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead><tr className="border-b border-surface-700 text-xs text-slate-500 uppercase">{cab.map((c, i) => <th key={c} className={`px-3 py-3 font-semibold ${i > 5 ? 'text-right' : 'text-left'}`}>{c}</th>)}<th /></tr></thead>
            <tbody>
              <tr className="bg-surface-800 font-semibold"><td className="px-3 py-2">{fecha(desde)}</td><td colSpan={4} /><td className="px-3">Saldo inicial</td><td /><td /><td className="px-3 text-right font-mono">{f2(ini)}</td><td /></tr>
              {filas.map(x => (
                <tr key={x.id} className="table-row">
                  <td className="px-3 py-2 whitespace-nowrap">{fecha(x.fecha)}</td><td className="px-3 font-mono text-xs">{x.serie}</td><td className="px-3 font-mono text-xs">{x.numero}</td>
                  <td className="px-3 text-xs">{x.persona}</td><td className="px-3 font-mono text-xs whitespace-nowrap">{x.placa}</td>
                  <td className="px-3 text-xs">{x.descripcion}{x.clase === 'ENTREGA' && <> <Badge tono="ambar">A rendir</Badge></>}{x.payment_id && <> <Badge>Cobro</Badge></>}{x.voucher && <span className="block text-[11px] text-slate-500 font-mono">{x.voucher}{x.cuenta && ` · ${x.cuenta}`}</span>}</td>
                  <td className="px-3 text-right font-mono">{n(x.ingreso) ? f2(x.ingreso) : ''}</td><td className="px-3 text-right font-mono">{n(x.egreso) ? f2(x.egreso) : ''}</td>
                  <td className={`px-3 text-right font-mono font-semibold ${n(x.saldo) < 0 ? 'text-red-600' : ''}`}>{f2(x.saldo)}</td>
                  <td className="px-2 whitespace-nowrap text-right">{edita && !x.payment_id && <>
                    {['MOVIMIENTO', 'ENTREGA'].includes(x.clase) && <button className="btn-ghost px-2" title="Editar" aria-label="Editar" onClick={() => setEditar(x)}><Pencil size={14} /></button>}
                    {!['DEVOLUCION', 'REEMBOLSO'].includes(x.clase) && <button className="btn-ghost px-2 text-red-600" title="Anular" aria-label="Anular" onClick={() => { const m = window.prompt(x.transferencia ? 'Motivo (se anula en las dos cajas)' : 'Motivo de la anulación'); if (m?.trim()) anular.mutate({ id: x.id, motivo: m }); }}><Ban size={14} /></button>}
                  </>}</td>
                </tr>
              ))}
              {!filas.length && <tr><td colSpan={10} className="text-center text-slate-500 py-8">Sin movimientos en el rango</td></tr>}
              <tr className="font-bold border-t-2 border-surface-600"><td colSpan={6} className="px-3 py-2">Totales</td><td className="px-3 text-right font-mono">{f2(ing)}</td><td className="px-3 text-right font-mono">{f2(egr)}</td><td className="px-3 text-right font-mono">{f2(ini + ing - egr)}</td><td /></tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500 mt-2">{caja === 'CHICA' ? 'Cada movimiento y cada rendición genera su asiento contable.' : 'Caja de manejo interno: no genera asientos contables.'}</p>
      {ventana === 'mov' && <Movimiento caja={caja} onClose={() => setVentana(null)} />}
      {editar && <Movimiento caja={caja} fila={editar} onClose={() => setEditar(null)} />}
      {ventana === 'transf' && <Transferir caja={caja} onClose={() => setVentana(null)} />}
      {ventana === 'saldo' && data && <SaldoInicial caja={caja} apertura={data.apertura} onClose={() => setVentana(null)} />}
      {ventana === 'arqueo' && <Arqueo caja={caja} edita={edita} onClose={() => setVentana(null)} />}
    </>
  );
}

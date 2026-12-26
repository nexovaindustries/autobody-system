import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Pencil, Phone, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha, mensajeError } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { TIPOS_DOC_ID, nombreDoc, documentoValido, limpiarDoc } from '@/lib/documentos';
import { Page, PageHeader, Modal, Tabla, Badge, Field, Tabs, Empty } from '@/components/ui/kit';
import { CuentaAmarre, ValidarRuc, amarreValido } from '@/components/ui/Tercero';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Cliente = { id: string; nombre: string; dni_ruc: string | null; tipo_doc: string | null; contacto: string | null; telefono: string; email: string | null; direccion: string | null; activo: boolean; cuenta_contable: string | null };
const CAMPOS = 'id, nombre, dni_ruc, tipo_doc, contacto, telefono, email, direccion, activo, cuenta_contable';
const POR_PAGINA = 50;

function EditarCliente({ cli, onClose }: { cli?: Cliente; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    tipo_doc: cli?.tipo_doc ?? '6', dni_ruc: cli?.dni_ruc ?? '', nombre: cli?.nombre ?? '', contacto: cli?.contacto ?? '', telefono: cli?.telefono ?? '',
    email: cli?.email ?? '', direccion: cli?.direccion ?? '', activo: cli?.activo ?? true, cuenta: cli?.cuenta_contable ?? '',
  });
  const b = useBorrador(cli ? `cliente-${cli.id}` : 'cliente', f, setF);
  // Los traídos del sistema anterior pueden tener documentos antiguos: solo se valida si se cambia
  const docOk = !f.dni_ruc || (cli && f.dni_ruc === cli.dni_ruc) || documentoValido(f.tipo_doc, f.dni_ruc);
  const m = useMutation({
    mutationFn: async () => {
      if (f.dni_ruc && f.dni_ruc !== cli?.dni_ruc) {
        const { data } = await supabase.from('customers').select('id, nombre').eq('dni_ruc', f.dni_ruc).limit(1);
        if (data?.length) throw new Error(`Ese documento ya es de ${data[0].nombre}`);
      }
      const datos = { nombre: f.nombre.trim().toUpperCase(), dni_ruc: f.dni_ruc || null, tipo_doc: f.dni_ruc ? f.tipo_doc : null, contacto: f.contacto.trim() || null,
        telefono: f.telefono.trim(), email: f.email.trim().toLowerCase() || null, direccion: f.direccion.trim() || null, activo: f.activo, ...(f.cuenta !== (cli?.cuenta_contable ?? '') ? { cuenta_contable: f.cuenta || null } : {}), updatedAt: new Date().toISOString() };
      const { error } = cli ? await supabase.from('customers').update(datos).eq('id', cli.id) : await supabase.from('customers').insert(datos);
      if (error) throw new Error(mensajeError(error));
    },
    onSuccess: () => { b.limpiar(); toast.success(cli ? 'Cliente actualizado' : 'Cliente registrado'); qc.invalidateQueries({ queryKey: ['clientes'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title={cli ? 'Editar cliente' : 'Nuevo cliente'} onClose={onClose} ancho="max-w-xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Tipo de documento"><select className="select" value={f.tipo_doc} onChange={e => setF({ ...f, tipo_doc: e.target.value, dni_ruc: limpiarDoc(e.target.value, f.dni_ruc) })}>{TIPOS_DOC_ID.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Número">
          <input className="input font-mono" inputMode={['6', '1'].includes(f.tipo_doc) ? 'numeric' : 'text'} value={f.dni_ruc} onChange={e => setF({ ...f, dni_ruc: limpiarDoc(f.tipo_doc, e.target.value) })} />
          {f.tipo_doc === '6' && <ValidarRuc ruc={f.dni_ruc} onDatos={d => setF(p => ({ ...p, nombre: d.razon_social || p.nombre, direccion: d.direccion || p.direccion }))} />}
          {!docOk && <span className="text-xs text-slate-500">{nombreDoc(f.tipo_doc)} incompleto o no válido</span>}
        </Field>
        <Field label="Nombre / razón social" className="sm:col-span-2"><input className="input uppercase" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} /></Field>
        <Field label="Teléfono"><input className="input" inputMode="tel" value={f.telefono} onChange={e => setF({ ...f, telefono: e.target.value })} /></Field>
        <Field label="Correo"><input className="input" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Dirección"><input className="input" value={f.direccion} onChange={e => setF({ ...f, direccion: e.target.value })} /></Field>
        <CuentaAmarre ambito="CLIENTE" valor={f.cuenta} onChange={v => setF(p => ({ ...p, cuenta: v }))} />
        <Field label="Contacto"><input className="input" value={f.contacto} onChange={e => setF({ ...f, contacto: e.target.value })} /></Field>
        {cli && <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={f.activo} onChange={e => setF({ ...f, activo: e.target.checked })} /> Activo</label>}
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!f.nombre.trim() || !docOk || !amarreValido('CLIENTE', f.cuenta) || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Modal>
  );
}

const CLASES: Record<string, string> = { COMPROBANTE: 'Comprobantes', PROFORMA: 'Proformas', INGRESO: 'Ingresos', COBRO: 'Cobros' };

function DetalleCliente({ cli, puedeEditar, onClose, onEditar }: { cli: Cliente; puedeEditar: boolean; onClose: () => void; onEditar: () => void }) {
  const [clase, setClase] = useState('');
  const { data: hist = [], isLoading, error } = useQuery({ queryKey: ['cliente-historial', cli.id], queryFn: () => rpc<any[]>('cliente_historial', { p_id: cli.id }) });
  const clases = [...new Set(hist.map(h => h.clase as string))];
  const filas = hist.filter(h => !clase || h.clase === clase);
  const facturado = (m: string) => hist.filter(h => h.clase === 'COMPROBANTE' && h.moneda === m && h.detalle !== 'ANULADO').reduce((a, h) => a + Number(h.total), 0);
  return (
    <Modal title={cli.nombre} onClose={onClose} ancho="max-w-4xl">
      <div className="flex flex-wrap justify-between gap-3 mb-4">
        <div className="text-sm text-slate-600 space-y-0.5">
          <p><span className="font-mono font-semibold text-slate-800">{cli.dni_ruc ? `${nombreDoc(cli.tipo_doc)} ${cli.dni_ruc}` : 'Sin documento'}</span> {!cli.activo && <Badge tono="rojo">Inactivo</Badge>}</p>
          {cli.contacto && <p>Contacto: {cli.contacto}</p>}
          {cli.telefono ? <a className="flex items-center gap-1 text-brand-700 font-semibold" href={`tel:${cli.telefono.replace(/[^\d+]/g, '')}`}><Phone size={13} /> {cli.telefono}</a> : <p>Sin teléfono</p>}
          <p>{[cli.email, cli.direccion].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex gap-4 items-start text-right">
          <div><p className="text-xs text-slate-500">Facturado</p><p className="font-mono font-semibold">{dinero(facturado('PEN'))}</p>{facturado('USD') !== 0 && <p className="font-mono font-semibold">{dinero(facturado('USD'), 'USD')}</p>}</div>
          {puedeEditar && <button className="btn-secondary gap-1 h-fit" onClick={onEditar}><Pencil size={15} /> Editar</button>}
        </div>
      </div>
      {clases.length > 1 && <Tabs value={clase} onChange={setClase} opciones={[{ id: '', label: 'Todo' }, ...clases.map(c => ({ id: c, label: CLASES[c] ?? c }))]} />}
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={filas.map((h, i) => ({ ...h, i }))} clave={(h: any) => String(h.i)} vacio="Sin historial con este cliente"
          columnas={[
            { titulo: 'Fecha', celda: (h: any) => fecha(h.fecha) },
            { titulo: 'Documento', celda: (h: any) => <span className="font-mono text-xs whitespace-nowrap">{h.documento}</span> },
            { titulo: 'Detalle', celda: (h: any) => <span className="text-xs">{h.detalle || (CLASES[h.clase] ?? '')}</span> },
            { titulo: 'Placa', celda: (h: any) => <span className="font-mono text-xs">{h.placa ?? '—'}</span> },
            { titulo: 'Total', celda: (h: any) => <span className="font-mono text-xs font-semibold whitespace-nowrap">{h.total == null ? '—' : dinero(h.total, h.moneda)}</span>, className: 'text-right' },
            { titulo: 'Origen', celda: (h: any) => <Badge tono={h.origen === 'NUEVO' ? 'verde' : 'gris'}>{h.origen === 'NUEVO' ? 'Nuevo' : 'Anterior'}</Badge> },
          ]} />
      )}
    </Modal>
  );
}

export default function ClientesPage() {
  const rol = useAuthStore(s => s.user?.role);
  const puedeEditar = puede(rol, ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA']);
  const [texto, setTexto] = useState('');
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState<'activos' | 'todos' | 'inactivos'>('activos');
  const [limite, setLimite] = useState(POR_PAGINA);
  const [detalle, setDetalle] = useState<Cliente | null>(null);
  const [editar, setEditar] = useState<Cliente | null | 'nuevo'>(null);
  useEffect(() => { const t = setTimeout(() => { setBuscar(texto.trim()); setLimite(POR_PAGINA); }, 300); return () => clearTimeout(t); }, [texto]);
  const { data, isLoading, error } = useQuery({
    queryKey: ['clientes', buscar, estado, limite],
    queryFn: async () => {
      let qy = supabase.from('customers').select(CAMPOS, { count: 'exact' });
      const t = buscar.replace(/[%,()"\\]/g, ' ').trim();
      if (t) qy = qy.or(`nombre.ilike.%${t}%,dni_ruc.ilike.${t}%,contacto.ilike.%${t}%,telefono.ilike.%${t}%`);
      if (estado !== 'todos') qy = qy.eq('activo', estado === 'activos');
      const { data, error, count } = await qy.order('nombre').order('id').range(0, limite - 1);
      if (error) throw new Error(mensajeError(error));
      return { filas: (data ?? []) as Cliente[], total: count ?? 0 };
    },
  });
  const filas = data?.filas ?? [];
  return (
    <Page>
      <PageHeader title="Clientes" subtitle={data ? `${data.total.toLocaleString('es-PE')} clientes` : 'Contacto, teléfono e historial'}>
        {puedeEditar && <button className="btn-primary gap-2" onClick={() => setEditar('nuevo')}><Plus size={16} /> Nuevo cliente</button>}
      </PageHeader>
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por nombre, documento, contacto o teléfono" />
        </div>
        <select className="select w-auto" value={estado} aria-label="Estado" onChange={e => { setEstado(e.target.value as any); setLimite(POR_PAGINA); }}>
          <option value="activos">Activos</option><option value="todos">Todos</option><option value="inactivos">Inactivos</option>
        </select>
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <>
          <Tabla filas={filas} clave={c => c.id} onFila={c => setDetalle(c)} vacio="Ningún cliente coincide"
            columnas={[
              { titulo: 'Nombre / razón social', celda: c => <span className={c.activo ? 'font-medium' : 'text-slate-400'}>{c.nombre}</span> },
              { titulo: 'Documento', celda: c => c.dni_ruc ? <span className="font-mono text-xs"><span className="text-slate-500">{nombreDoc(c.tipo_doc)}</span> {c.dni_ruc}</span> : '—' },
              { titulo: 'Contacto', celda: c => <span className="text-xs">{c.contacto ?? '—'}</span> },
              { titulo: 'Teléfono', celda: c => <span className="text-xs">{c.telefono || '—'}</span> },
              { titulo: 'Correo', celda: c => <span className="text-xs">{c.email ?? '—'}</span> },
            ]} />
          {data && filas.length < data.total && (
            <div className="flex justify-center mt-4"><button className="btn-secondary" onClick={() => setLimite(l => l + POR_PAGINA)}>Ver más ({filas.length} de {data.total.toLocaleString('es-PE')})</button></div>
          )}
        </>
      )}
      {detalle && <DetalleCliente cli={detalle} puedeEditar={puedeEditar} onClose={() => setDetalle(null)} onEditar={() => { setEditar(detalle); setDetalle(null); }} />}
      {editar && <EditarCliente cli={editar === 'nuevo' ? undefined : editar} onClose={() => setEditar(null)} />}
    </Page>
  );
}

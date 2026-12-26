import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Pencil, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, dinero, fecha, mensajeError } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { TIPOS_DOC_ID, nombreDoc, documentoValido, limpiarDoc } from '@/lib/documentos';
import { Page, PageHeader, Modal, Tabla, Badge, Field } from '@/components/ui/kit';
import { CuentaAmarre, ValidarRuc, amarreValido } from '@/components/ui/Tercero';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Proveedor = { id: string; ruc: string; tipo_doc: string; contacto: string | null; razon_social: string; direccion: string | null; telefono: string | null; email: string | null; activo: boolean; origen: string | null; cuenta_contable: string | null };
const POR_PAGINA = 50;

function EditarProveedor({ prov, onClose }: { prov?: Proveedor; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    tipo_doc: prov?.tipo_doc ?? '6', contacto: prov?.contacto ?? '', ruc: prov?.ruc ?? '', razon_social: prov?.razon_social ?? '', direccion: prov?.direccion ?? '',
    telefono: prov?.telefono ?? '', email: prov?.email ?? '', activo: prov?.activo ?? true, cuenta: prov?.cuenta_contable ?? '',
  });
  // El número no se edita (enlaza su historial); solo se valida al crear
  const docOk = !!prov || documentoValido(f.tipo_doc, f.ruc);
  const b = useBorrador(prov ? `proveedor-${prov.id}` : 'proveedor', f, setF);
  const m = useMutation({
    mutationFn: async () => {
      const datos = {
        ruc: f.ruc, tipo_doc: f.tipo_doc, contacto: f.contacto.trim() || null, razon_social: f.razon_social.trim().toUpperCase(), direccion: f.direccion.trim() || null,
        telefono: f.telefono.trim() || null, email: f.email.trim().toLowerCase() || null, activo: f.activo, ...(f.cuenta !== (prov?.cuenta_contable ?? '') ? { cuenta_contable: f.cuenta || null } : {}),
      };
      const { error } = prov
        ? await supabase.from('suppliers').update(datos).eq('id', prov.id)
        : await supabase.from('suppliers').insert(datos);
      if (error) throw new Error(error.code === '23505' ? 'Ya existe un proveedor con ese documento' : mensajeError(error));
    },
    onSuccess: () => { b.limpiar(); toast.success(prov ? 'Proveedor actualizado' : 'Proveedor creado'); qc.invalidateQueries({ queryKey: ['proveedores'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title={prov ? 'Editar proveedor' : 'Nuevo proveedor'} onClose={onClose} ancho="max-w-xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Tipo de documento">
          <select className="select" value={f.tipo_doc} onChange={e => setF({ ...f, tipo_doc: e.target.value, ruc: prov ? f.ruc : limpiarDoc(e.target.value, f.ruc) })}>
            {TIPOS_DOC_ID.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Número">
          <input className="input font-mono" inputMode={['6', '1'].includes(f.tipo_doc) ? 'numeric' : 'text'} value={f.ruc} disabled={!!prov}
            onChange={e => setF({ ...f, ruc: limpiarDoc(f.tipo_doc, e.target.value) })} />
          {f.tipo_doc === '6' && <ValidarRuc ruc={f.ruc} onDatos={d => setF(p => ({ ...p, razon_social: d.razon_social || p.razon_social, direccion: d.direccion || p.direccion }))} />}
          {!prov && !docOk && f.ruc.length >= (f.tipo_doc === '6' ? 11 : 99) && <span className="text-xs text-red-600">El RUC no es válido</span>}
        </Field>
        <Field label="Razón social / nombre" className="sm:col-span-2"><input className="input uppercase" value={f.razon_social} onChange={e => setF({ ...f, razon_social: e.target.value })} /></Field>
        <Field label="Dirección" className="sm:col-span-2"><input className="input" value={f.direccion} onChange={e => setF({ ...f, direccion: e.target.value })} /></Field>
        <Field label="Teléfono"><input className="input" inputMode="tel" value={f.telefono} onChange={e => setF({ ...f, telefono: e.target.value })} /></Field>
        <Field label="Correo"><input className="input" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <CuentaAmarre ambito="PROVEEDOR" valor={f.cuenta} onChange={v => setF(p => ({ ...p, cuenta: v }))} />
        <Field label="Contacto"><input className="input" value={f.contacto} onChange={e => setF({ ...f, contacto: e.target.value })} /></Field>
        <Field label="Estado">
          <select className="select" value={f.activo ? '1' : '0'} onChange={e => setF({ ...f, activo: e.target.value === '1' })}>
            <option value="1">Activo</option><option value="0">Inactivo</option>
          </select>
        </Field>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!docOk || !amarreValido('PROVEEDOR', f.cuenta) || !f.razon_social.trim() || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Modal>
  );
}

function DetalleProveedor({ prov, puedeEditar, onEditar, onClose }: { prov: Proveedor; puedeEditar: boolean; onEditar: () => void; onClose: () => void }) {
  const { data: hist = [], isLoading, error } = useQuery({
    queryKey: ['proveedor-historial', prov.ruc],
    queryFn: () => rpc<any[]>('proveedor_historial', { p_ruc: prov.ruc }),
  });
  const porAnio = useMemo(() => {
    const m = new Map<string, { n: number; pen: number; usd: number }>();
    for (const h of hist) {
      const a = String(h.fecha ?? '').slice(0, 4) || '—';
      const x = m.get(a) ?? { n: 0, pen: 0, usd: 0 };
      x.n++; if (h.moneda === 'USD') x.usd += Number(h.total); else x.pen += Number(h.total);
      m.set(a, x);
    }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [hist]);
  return (
    <Modal title={prov.razon_social} onClose={onClose} ancho="max-w-4xl">
      <div className="flex flex-wrap justify-between gap-3 mb-4">
        <div className="text-sm text-slate-600 space-y-0.5">
          <p><span className="font-mono font-semibold text-slate-800">{nombreDoc(prov.tipo_doc)} {prov.ruc}</span> {!prov.activo && <Badge tono="rojo">Inactivo</Badge>}</p>
          {prov.direccion && <p>{prov.direccion}</p>}
          <p>{[prov.contacto, prov.telefono, prov.email].filter(Boolean).join(' · ') || 'Sin teléfono ni correo'}</p>
          {prov.cuenta_contable && <p>Cuenta de amarre <span className="font-mono">{prov.cuenta_contable}</span></p>}
        </div>
        {puedeEditar && <button className="btn-secondary gap-1 h-fit" onClick={onEditar}><Pencil size={15} /> Editar</button>}
      </div>
      {porAnio.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {porAnio.map(([a, x]) => (
            <div key={a} className="card px-3 py-2">
              <p className="text-xs text-slate-500">{a} · {x.n} doc.</p>
              <p className="font-mono text-sm font-semibold">
                {(x.pen || !x.usd) ? <span className="block">{dinero(x.pen)}</span> : null}
                {x.usd ? <span className="block">{dinero(x.usd, 'USD')}</span> : null}
              </p>
            </div>
          ))}
        </div>
      )}
      <p className="label">Compras (registro de compras del sistema anterior y compras nuevas)</p>
      {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={hist} clave={(h: any) => `${h.origen}-${h.fecha}-${h.documento}-${h.total}`} vacio="Sin compras registradas a este proveedor"
          columnas={[
            { titulo: 'Fecha', celda: (h: any) => fecha(h.fecha) },
            { titulo: 'Documento', celda: (h: any) => <span className="font-mono text-xs whitespace-nowrap">{h.documento}</span> },
            { titulo: 'Detalle', celda: (h: any) => <span className="text-xs">{h.glosa ?? ''}</span> },
            { titulo: 'Total', celda: (h: any) => <span className="font-mono text-xs font-semibold whitespace-nowrap">{dinero(h.total, h.moneda)}</span>, className: 'text-right' },
            { titulo: 'Origen', celda: (h: any) => <Badge tono={h.origen === 'NUEVO' ? 'verde' : 'gris'}>{h.origen === 'NUEVO' ? 'Nuevo' : 'Anterior'}</Badge> },
          ]} />
      )}
    </Modal>
  );
}

export default function ProveedoresPage() {
  const rol = useAuthStore(s => s.user?.role);
  const puedeEditar = puede(rol, ['CONTABILIDAD', 'VENTAS']);
  const [texto, setTexto] = useState('');
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState<'activos' | 'todos' | 'inactivos'>('activos');
  const [limite, setLimite] = useState(POR_PAGINA);
  const [detalle, setDetalle] = useState<Proveedor | null>(null);
  const [editar, setEditar] = useState<Proveedor | null | 'nuevo'>(null);

  useEffect(() => { const t = setTimeout(() => { setBuscar(texto.trim()); setLimite(POR_PAGINA); }, 300); return () => clearTimeout(t); }, [texto]);

  const { data, isLoading } = useQuery({
    queryKey: ['proveedores', buscar, estado, limite],
    queryFn: async () => {
      let qy = supabase.from('suppliers').select('id, ruc, tipo_doc, contacto, razon_social, direccion, telefono, email, activo, origen, cuenta_contable', { count: 'exact' });
      if (buscar) {
        const b = buscar.replace(/[%,()]/g, ' ');
        qy = /^\d+$/.test(b) || /^[A-Z]{0,3}\d{4,}$/i.test(b) ? qy.ilike('ruc', `${b}%`) : qy.ilike('razon_social', `%${b}%`);
      }
      if (estado !== 'todos') qy = qy.eq('activo', estado === 'activos');
      const { data, error, count } = await qy.order('razon_social').range(0, limite - 1);
      if (error) throw new Error(mensajeError(error));
      return { filas: (data ?? []) as Proveedor[], total: count ?? 0 };
    },
  });
  const filas = data?.filas ?? [];

  return (
    <Page>
      <PageHeader title="Proveedores" subtitle={data ? `${data.total.toLocaleString('es-PE')} proveedores` : 'Directorio y compras por proveedor'}>
        {puedeEditar && <button className="btn-primary gap-2" onClick={() => setEditar('nuevo')}><Plus size={16} /> Nuevo proveedor</button>}
      </PageHeader>
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por documento o razón social" />
        </div>
        <select className="select w-auto" value={estado} onChange={e => { setEstado(e.target.value as any); setLimite(POR_PAGINA); }}>
          <option value="activos">Activos</option><option value="todos">Todos</option><option value="inactivos">Inactivos</option>
        </select>
      </div>
      {isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <>
          <Tabla filas={filas} clave={p => p.id} onFila={p => setDetalle(p)} vacio="Ningún proveedor coincide"
            columnas={[
              { titulo: 'Documento', celda: p => <span className="font-mono text-xs"><span className="text-slate-500">{nombreDoc(p.tipo_doc)}</span> {p.ruc}</span> },
              { titulo: 'Razón social', celda: p => <span className={p.activo ? 'font-medium' : 'text-slate-400'}>{p.razon_social}</span> },
              { titulo: 'Teléfono', celda: p => <span className="text-xs">{p.telefono ?? '—'}</span> },
              { titulo: 'Correo', celda: p => <span className="text-xs">{p.email ?? '—'}</span> },
              { titulo: 'Estado', celda: p => <Badge tono={p.activo ? 'verde' : 'rojo'}>{p.activo ? 'Activo' : 'Inactivo'}</Badge> },
            ]} />
          {data && filas.length < data.total && (
            <div className="flex justify-center mt-4">
              <button className="btn-secondary" onClick={() => setLimite(l => l + POR_PAGINA)}>Ver más ({filas.length} de {data.total.toLocaleString('es-PE')})</button>
            </div>
          )}
        </>
      )}
      {detalle && <DetalleProveedor prov={detalle} puedeEditar={puedeEditar} onClose={() => setDetalle(null)} onEditar={() => { setEditar(detalle); setDetalle(null); }} />}
      {editar && <EditarProveedor prov={editar === 'nuevo' ? undefined : editar} onClose={() => setEditar(null)} />}
    </Page>
  );
}

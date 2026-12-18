import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { ArrowDownToLine, ArrowUpFromLine, Plus, Search, SlidersHorizontal, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, q, dinero, fecha, hoyLima } from '@/lib/db';
import { Page, PageHeader, Modal, Tabla, Badge, Field, Tabs, Empty } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

type Producto = {
  id: string; codigo: string | null; descripcion: string; unidad: string; grupo: string | null; tipo: string | null;
  activo: boolean; stock: number; stock_minimo: number | null; costo_promedio: number; ultimo_movimiento: string | null;
};
type TipoMov = 'ENTRADA' | 'SALIDA' | 'AJUSTE';

const num = (n: number | string | null | undefined, d = 2) => Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: d });
const ROLES_MUEVEN = ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO'] as const;
const ROLES_CATALOGO = ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA'] as const;

function useInventario() {
  return useQuery({
    queryKey: ['inventario'],
    queryFn: async () => q<Producto[]>(supabase.from('inventario').select('*').order('descripcion').limit(5000)),
  });
}

// ───────────── Movimiento (ingreso, salida a una unidad, ajuste) ─────────────
function MovimientoModal({ tipo, producto, placa, onClose }: { tipo: TipoMov; producto?: Producto; placa?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: inv = [] } = useInventario();
  const { data: personal = [] } = useQuery({
    queryKey: ['personal-nombres'],
    queryFn: async () => (await supabase.from('employees').select('nombres').eq('activo', true).order('nombres')).data ?? [],
  });
  const [buscar, setBuscar] = useState('');
  const [f, setF] = useState({
    part_id: producto?.id ?? '', cantidad: '', costo_unitario: '', placa: placa ?? '', numero_ot: '', presupuesto: '',
    responsable: '', documento: '', nota: '', fecha: hoyLima(), signo: '-' as '+' | '-',
  });
  const sel = inv.find(p => p.id === f.part_id);
  const opciones = useMemo(() => {
    const b = buscar.trim().toUpperCase();
    return inv.filter(p => p.activo || p.id === f.part_id)
      .filter(p => !b || p.descripcion.includes(b) || (p.codigo ?? '').toUpperCase().includes(b))
      .slice(0, 200);
  }, [inv, buscar, f.part_id]);

  const cantidad = Number(f.cantidad) || 0;
  const titulo = { ENTRADA: 'Ingreso al almacén', SALIDA: 'Salida de material a una unidad', AJUSTE: 'Ajuste de inventario' }[tipo];
  const m = useMutation({
    mutationFn: () => rpc('almacen_movimiento', { p: {
      tipo, part_id: f.part_id, fecha: f.fecha,
      cantidad: tipo === 'AJUSTE' && f.signo === '-' ? -cantidad : cantidad,
      costo_unitario: tipo === 'ENTRADA' ? f.costo_unitario : null,
      placa: f.placa, numero_ot: f.numero_ot, presupuesto: f.presupuesto, responsable: f.responsable,
      documento: f.documento, nota: f.nota,
    } }),
    onSuccess: () => {
      toast.success('Movimiento registrado');
      qc.invalidateQueries({ queryKey: ['inventario'] });
      qc.invalidateQueries({ queryKey: ['kardex'] });
      qc.invalidateQueries({ queryKey: ['unidades'] });
      qc.invalidateQueries({ queryKey: ['unidad'] });
      onClose();
    },
    onError: (e: any) => toast.error(e.message),
  });

  const sinStock = tipo === 'SALIDA' && sel && cantidad > Number(sel.stock);
  const listo = f.part_id && cantidad > 0 && !sinStock
    && (tipo !== 'ENTRADA' || f.costo_unitario !== '')
    && (tipo !== 'SALIDA' || f.placa.trim() || f.numero_ot)
    && (tipo !== 'AJUSTE' || f.nota.trim());

  return (
    <Modal title={titulo} onClose={onClose} ancho="max-w-2xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {!producto && (
          <Field label="Buscar producto" className="sm:col-span-2">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Código o nombre" autoFocus />
            </div>
          </Field>
        )}
        <Field label="Producto" className="sm:col-span-2">
          <select className="select" value={f.part_id} onChange={e => setF({ ...f, part_id: e.target.value })} disabled={!!producto}>
            <option value="">— Elegir —</option>
            {opciones.map(p => <option key={p.id} value={p.id}>{p.codigo ? `${p.codigo} · ` : ''}{p.descripcion} ({num(p.stock, 3)} {p.unidad})</option>)}
          </select>
        </Field>
        {sel && (
          <p className="sm:col-span-2 text-xs text-slate-600 -mt-1">
            Stock actual <b>{num(sel.stock, 3)} {sel.unidad}</b> · costo promedio {dinero(sel.costo_promedio)}
          </p>
        )}
        {tipo === 'AJUSTE' && (
          <Field label="Sentido">
            <select className="select" value={f.signo} onChange={e => setF({ ...f, signo: e.target.value as '+' | '-' })}>
              <option value="-">Restar (merma, faltante)</option><option value="+">Sumar (sobrante)</option>
            </select>
          </Field>
        )}
        <Field label={`Cantidad${sel ? ` (${sel.unidad})` : ''}`}>
          <input className="input text-right font-mono" type="number" step="any" min="0" value={f.cantidad} onChange={e => setF({ ...f, cantidad: e.target.value })} />
        </Field>
        {tipo === 'ENTRADA' && (
          <Field label="Costo unitario sin IGV (S/.)">
            <input className="input text-right font-mono" type="number" step="any" min="0" value={f.costo_unitario} onChange={e => setF({ ...f, costo_unitario: e.target.value })} />
          </Field>
        )}
        <Field label="Fecha"><input className="input" type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Field>
        {tipo === 'SALIDA' && (
          <>
            <Field label="Placa de la unidad"><input className="input font-mono uppercase" value={f.placa} onChange={e => setF({ ...f, placa: e.target.value.toUpperCase() })} placeholder="ABC-123" /></Field>
            <Field label="O.T. (opcional, completa la placa)"><input className="input font-mono" inputMode="numeric" value={f.numero_ot} onChange={e => setF({ ...f, numero_ot: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Presupuesto (opcional)"><input className="input font-mono" value={f.presupuesto} onChange={e => setF({ ...f, presupuesto: e.target.value })} /></Field>
            <Field label="Retira (técnico)">
              <input className="input" list="almacen-personal" value={f.responsable} onChange={e => setF({ ...f, responsable: e.target.value })} />
              <datalist id="almacen-personal">{(personal as any[]).map(p => <option key={p.nombres} value={p.nombres} />)}</datalist>
            </Field>
          </>
        )}
        {tipo === 'ENTRADA' && (
          <Field label="Documento (guía, factura)"><input className="input" value={f.documento} onChange={e => setF({ ...f, documento: e.target.value })} /></Field>
        )}
        <Field label={tipo === 'AJUSTE' ? 'Motivo del ajuste (obligatorio)' : 'Nota'} className="sm:col-span-2">
          <input className="input" value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} />
        </Field>
      </div>
      {sinStock && <p className="text-sm text-red-600 mt-2">No hay stock suficiente: quedan {num(sel!.stock, 3)} {sel!.unidad}.</p>}
      {tipo === 'ENTRADA' && <p className="text-xs text-slate-500 mt-2">Las compras con factura se registran en Compras: sus repuestos entran solos al almacén. Use este ingreso para guías, devoluciones o saldos.</p>}
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!listo || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Registrar'}</button>
      </div>
    </Modal>
  );
}

// ───────────── Kardex de un producto ─────────────
function KardexModal({ producto, onClose, onMover }: { producto: Producto; onClose: () => void; onMover?: (t: TipoMov) => void }) {
  const { data: movs = [], isLoading } = useQuery({
    queryKey: ['kardex', producto.id],
    queryFn: async () => q<any[]>(supabase.from('inventory_movements')
      .select('id, fecha, tipo, cantidad, costo_unitario, placa, presupuesto, responsable, documento, nota, orden:orders(numero_ot)')
      .eq('part_id', producto.id).order('fecha').order('id').limit(5000)),
  });
  const filas = useMemo(() => {
    let saldo = 0;
    return movs.map(m => {
      const c = Number(m.cantidad);
      saldo += m.tipo === 'SALIDA' ? -c : c;
      return { ...m, saldo };
    }).reverse();
  }, [movs]);
  return (
    <Modal title={`${producto.codigo ? producto.codigo + ' · ' : ''}${producto.descripcion}`} onClose={onClose} ancho="max-w-5xl">
      <div className="flex flex-wrap gap-4 items-center justify-between mb-3">
        <p className="text-sm text-slate-600">
          Stock <b className="text-slate-800">{num(producto.stock, 3)} {producto.unidad}</b> · costo promedio {dinero(producto.costo_promedio)} ·
          valor {dinero(Number(producto.stock) * Number(producto.costo_promedio))}{producto.grupo ? ` · ${producto.grupo}` : ''}
        </p>
        {onMover && (
          <div className="flex gap-2">
            <button className="btn-secondary gap-1 text-sm" onClick={() => onMover('ENTRADA')}><ArrowDownToLine size={15} /> Ingreso</button>
            <button className="btn-primary gap-1 text-sm" onClick={() => onMover('SALIDA')}><ArrowUpFromLine size={15} /> Salida</button>
          </div>
        )}
      </div>
      {isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={filas} clave={(m: any) => m.id} vacio="Sin movimientos"
          columnas={[
            { titulo: 'Fecha', celda: (m: any) => fecha(m.fecha) },
            { titulo: 'Movimiento', celda: (m: any) => <Badge tono={m.tipo === 'ENTRADA' ? 'verde' : m.tipo === 'SALIDA' ? 'azul' : 'ambar'}>{m.tipo}</Badge> },
            { titulo: 'Cantidad', celda: (m: any) => <span className="font-mono">{m.tipo === 'SALIDA' ? '−' : Number(m.cantidad) < 0 ? '' : '+'}{num(m.cantidad, 3)}</span>, className: 'text-right' },
            { titulo: 'Costo unit.', celda: (m: any) => <span className="font-mono text-xs">{m.costo_unitario != null ? num(m.costo_unitario, 4) : '—'}</span>, className: 'text-right' },
            { titulo: 'Saldo', celda: (m: any) => <span className="font-mono font-semibold">{num(m.saldo, 3)}</span>, className: 'text-right' },
            { titulo: 'Unidad / documento', celda: (m: any) => (
              <span className="text-xs">
                {m.placa && <span className="font-mono font-semibold">{m.placa}</span>}
                {m.orden?.numero_ot && <span> · O.T. {m.orden.numero_ot}</span>}
                {m.presupuesto && <span> · Presup. {m.presupuesto}</span>}
                {m.documento && <span className="block text-slate-500">{m.documento}</span>}
              </span>) },
            { titulo: 'Detalle', celda: (m: any) => <span className="text-xs text-slate-600">{m.responsable ? `${m.responsable} · ` : ''}{m.nota ?? ''}</span> },
          ]} />
      )}
    </Modal>
  );
}

// ───────────── Nuevo producto ─────────────
function NuevoProducto({ grupos, onClose }: { grupos: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ codigo: '', descripcion: '', unidad: 'Uni', grupo: '', marca: '', stock_minimo: '' });
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('parts').insert({
        codigo: f.codigo.trim().toUpperCase() || null, descripcion: f.descripcion.trim().toUpperCase(), unidad: f.unidad,
        grupo: f.grupo || null, marca: f.marca || null, stock_minimo: f.stock_minimo === '' ? 0 : Number(f.stock_minimo),
      });
      if (error) throw new Error(error.code === '23505' ? 'Ya existe un producto con ese código' : error.message);
    },
    onSuccess: () => { toast.success('Producto creado'); qc.invalidateQueries({ queryKey: ['inventario'] }); qc.invalidateQueries({ queryKey: ['partes'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Nuevo producto" onClose={onClose} ancho="max-w-xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Código"><input className="input font-mono uppercase" value={f.codigo} onChange={e => setF({ ...f, codigo: e.target.value })} /></Field>
        <Field label="Unidad de medida">
          <select className="select" value={f.unidad} onChange={e => setF({ ...f, unidad: e.target.value })}>
            {['Uni', 'Gal', 'Lt.', 'Qrt', 'Kg', 'Gr.', 'Mt.', 'Pza', 'Jgo', 'Kit', 'GLB'].map(u => <option key={u}>{u}</option>)}
          </select>
        </Field>
        <Field label="Descripción" className="sm:col-span-2"><input className="input uppercase" value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Field>
        <Field label="Grupo">
          <select className="select" value={f.grupo} onChange={e => setF({ ...f, grupo: e.target.value })}>
            <option value="">—</option>{grupos.map(g => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Stock mínimo"><input className="input text-right" type="number" step="any" min="0" value={f.stock_minimo} onChange={e => setF({ ...f, stock_minimo: e.target.value })} /></Field>
        <Field label="Marca" className="sm:col-span-2"><input className="input" value={f.marca} onChange={e => setF({ ...f, marca: e.target.value })} /></Field>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!f.descripcion.trim() || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Guardando…' : 'Crear producto'}</button>
      </div>
    </Modal>
  );
}

// ───────────── Almacén general ─────────────
function AlmacenGeneral({ puedeMover, puedeCatalogo }: { puedeMover: boolean; puedeCatalogo: boolean }) {
  const { data: inv = [], isLoading } = useInventario();
  const [buscar, setBuscar] = useState('');
  const [grupo, setGrupo] = useState('');
  const [filtro, setFiltro] = useState<'stock' | 'todos' | 'minimo'>('stock');
  const [kardex, setKardex] = useState<Producto | null>(null);
  const [mov, setMov] = useState<{ tipo: TipoMov; producto?: Producto } | null>(null);
  const [nuevo, setNuevo] = useState(false);

  const grupos = useMemo(() => [...new Set(inv.map(p => p.grupo).filter(Boolean) as string[])].sort(), [inv]);
  const filas = useMemo(() => {
    const b = buscar.trim().toUpperCase();
    return inv.filter(p => (!grupo || p.grupo === grupo)
      && (!b || p.descripcion.includes(b) || (p.codigo ?? '').toUpperCase().includes(b))
      && (filtro === 'todos' ? true : filtro === 'stock' ? Number(p.stock) !== 0 : Number(p.stock_minimo) > 0 && Number(p.stock) <= Number(p.stock_minimo)));
  }, [inv, buscar, grupo, filtro]);
  const conStock = inv.filter(p => Number(p.stock) > 0);
  const valor = conStock.reduce((a, p) => a + Number(p.stock) * Number(p.costo_promedio), 0);
  const bajoMinimo = inv.filter(p => Number(p.stock_minimo) > 0 && Number(p.stock) <= Number(p.stock_minimo)).length;

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card p-4"><p className="text-xs text-slate-500">Productos en catálogo</p><p className="text-xl font-bold text-slate-800">{inv.length}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Con stock</p><p className="text-xl font-bold text-slate-800">{conStock.length}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Valor del almacén (costo)</p><p className="text-xl font-bold text-slate-800">{dinero(valor)}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Bajo el mínimo</p><p className={`text-xl font-bold ${bajoMinimo ? 'text-red-600' : 'text-slate-800'}`}>{bajoMinimo}</p></div>
      </div>
      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar por código o nombre" />
        </div>
        <select className="select w-auto" value={grupo} onChange={e => setGrupo(e.target.value)}>
          <option value="">Todos los grupos</option>{grupos.map(g => <option key={g}>{g}</option>)}
        </select>
        <select className="select w-auto" value={filtro} onChange={e => setFiltro(e.target.value as any)}>
          <option value="stock">Con stock</option><option value="todos">Todo el catálogo</option><option value="minimo">Bajo el mínimo</option>
        </select>
        {puedeMover && <>
          <button className="btn-secondary gap-1" onClick={() => setMov({ tipo: 'ENTRADA' })}><ArrowDownToLine size={16} /> Ingreso</button>
          <button className="btn-primary gap-1" onClick={() => setMov({ tipo: 'SALIDA' })}><ArrowUpFromLine size={16} /> Salida a unidad</button>
          <button className="btn-secondary gap-1" onClick={() => setMov({ tipo: 'AJUSTE' })}><SlidersHorizontal size={16} /> Ajuste</button>
        </>}
        {puedeCatalogo && <button className="btn-secondary gap-1" onClick={() => setNuevo(true)}><Plus size={16} /> Producto</button>}
      </div>
      {isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={filas} clave={p => p.id} onFila={p => setKardex(p)} vacio="Ningún producto coincide"
          columnas={[
            { titulo: 'Código', celda: p => <span className="font-mono text-xs">{p.codigo ?? '—'}</span> },
            { titulo: 'Producto', celda: p => <span className={p.activo ? '' : 'text-slate-400'}>{p.descripcion}</span> },
            { titulo: 'Grupo', celda: p => <span className="text-xs text-slate-500">{p.grupo ?? '—'}</span> },
            { titulo: 'Stock', celda: p => (
              <span className={`font-mono ${Number(p.stock_minimo) > 0 && Number(p.stock) <= Number(p.stock_minimo) ? 'text-red-600 font-bold' : 'font-semibold'}`}>
                {num(p.stock, 3)} <span className="text-xs text-slate-500 font-normal">{p.unidad}</span>
              </span>), className: 'text-right' },
            { titulo: 'Costo prom.', celda: p => <span className="font-mono text-xs">{num(p.costo_promedio, 4)}</span>, className: 'text-right' },
            { titulo: 'Valor', celda: p => <span className="font-mono text-xs whitespace-nowrap">{dinero(Number(p.stock) * Number(p.costo_promedio))}</span>, className: 'text-right' },
            { titulo: 'Último mov.', celda: p => <span className="text-xs">{fecha(p.ultimo_movimiento)}</span> },
          ]} />
      )}
      {kardex && <KardexModal producto={inv.find(p => p.id === kardex.id) ?? kardex} onClose={() => setKardex(null)}
        onMover={puedeMover ? t => setMov({ tipo: t, producto: inv.find(p => p.id === kardex.id) ?? kardex }) : undefined} />}
      {mov && <MovimientoModal tipo={mov.tipo} producto={mov.producto} onClose={() => setMov(null)} />}
      {nuevo && <NuevoProducto grupos={grupos} onClose={() => setNuevo(false)} />}
    </>
  );
}

// ───────────── Por unidad (placa) ─────────────
const ORIGEN: Record<string, { titulo: string; tono: 'azul' | 'violeta' | 'verde' }> = {
  ALMACEN: { titulo: 'Materiales del almacén', tono: 'azul' },
  COMPRA: { titulo: 'Compras cargadas a la unidad', tono: 'violeta' },
  FACTURA: { titulo: 'Facturado a la unidad', tono: 'verde' },
};

function UnidadModal({ placa, puedeMover, onClose }: { placa: string; puedeMover: boolean; onClose: () => void }) {
  const [salida, setSalida] = useState(false);
  const { data: filas = [], isLoading } = useQuery({
    queryKey: ['unidad', placa],
    queryFn: () => rpc<any[]>('almacen_unidad_detalle', { p_placa: placa }),
  });
  const grupos = (['ALMACEN', 'COMPRA', 'FACTURA'] as const).map(o => ({ o, filas: filas.filter(f => f.origen === o) }));
  const total = (o: string) => filas.filter(f => f.origen === o).reduce((a, f) => a + Number(f.importe || 0), 0);
  const costo = total('ALMACEN') + total('COMPRA');
  return (
    <Modal title={`Unidad ${placa}`} onClose={onClose} ancho="max-w-5xl">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card p-3"><p className="text-xs text-slate-500">Materiales del almacén</p><p className="font-bold font-mono">{dinero(total('ALMACEN'))}</p></div>
        <div className="card p-3"><p className="text-xs text-slate-500">Compras cargadas</p><p className="font-bold font-mono">{dinero(total('COMPRA'))}</p></div>
        <div className="card p-3"><p className="text-xs text-slate-500">Costo total (sin IGV)</p><p className="font-bold font-mono">{dinero(costo)}</p></div>
        <div className="card p-3"><p className="text-xs text-slate-500">Facturado (con IGV)</p><p className="font-bold font-mono">{dinero(total('FACTURA'))}</p></div>
      </div>
      {puedeMover && <div className="flex justify-end mb-3"><button className="btn-primary gap-1 text-sm" onClick={() => setSalida(true)}><ArrowUpFromLine size={15} /> Sacar material para {placa}</button></div>}
      {isLoading ? <p className="text-sm text-slate-500">Cargando…</p> : !filas.length ? <Empty>Sin movimientos para esta placa</Empty> : grupos.filter(g => g.filas.length).map(g => (
        <div key={g.o} className="mb-5">
          <div className="flex items-center justify-between mb-2">
            <p className="font-semibold text-slate-700 flex items-center gap-2"><Badge tono={ORIGEN[g.o].tono}>{g.filas.length}</Badge>{ORIGEN[g.o].titulo}</p>
            <p className="font-mono text-sm font-semibold">{dinero(total(g.o))}</p>
          </div>
          <Tabla filas={g.filas} clave={(f: any) => `${g.o}-${f.fecha}-${f.documento}-${f.descripcion}-${f.importe}-${f.cantidad}`}
            columnas={[
              { titulo: 'Fecha', celda: (f: any) => fecha(f.fecha) },
              { titulo: 'Detalle', celda: (f: any) => <span className="text-xs">{f.descripcion}</span> },
              ...(g.o === 'ALMACEN' ? [{ titulo: 'Cantidad', celda: (f: any) => <span className="font-mono text-xs">{num(f.cantidad, 3)} {f.unidad}</span>, className: 'text-right' }] : []),
              { titulo: 'Documento', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{f.documento ?? '—'}</span> },
              { titulo: g.o === 'ALMACEN' ? 'Retiró / referencia' : g.o === 'COMPRA' ? 'Proveedor' : 'Cliente', celda: (f: any) => (
                <span className="text-xs">{f.tercero ?? f.responsable ?? ''}{f.referencia ? <span className="block text-slate-500">{f.referencia}</span> : null}</span>) },
              { titulo: 'Importe', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(f.importe)}</span>, className: 'text-right' },
            ]} />
        </div>
      ))}
      {salida && <MovimientoModal tipo="SALIDA" placa={placa} onClose={() => setSalida(false)} />}
    </Modal>
  );
}

function PorUnidad({ puedeMover }: { puedeMover: boolean }) {
  const [buscar, setBuscar] = useState('');
  const [aplicado, setAplicado] = useState({ buscar: '', desde: '', hasta: '' });
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);
  const { data: filas = [], isLoading, isFetching } = useQuery({
    queryKey: ['unidades', aplicado],
    queryFn: () => rpc<any[]>('almacen_unidades', { p_buscar: aplicado.buscar || null, p_desde: aplicado.desde || null, p_hasta: aplicado.hasta || null }),
  });
  const aplicar = () => setAplicado({ buscar, desde, hasta });
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-4 items-end">
        <Field label="Placa" className="flex-1 min-w-[180px]">
          <div className="relative">
            <Truck size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9 font-mono uppercase" value={buscar} onChange={e => setBuscar(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === 'Enter' && aplicar()} placeholder="ABC-123 o parte de la placa" />
          </div>
        </Field>
        <Field label="Desde"><input className="input" type="date" value={desde} onChange={e => setDesde(e.target.value)} /></Field>
        <Field label="Hasta"><input className="input" type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></Field>
        <button className="btn-primary gap-1" onClick={aplicar}><Search size={16} /> Buscar</button>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Cada placa junta los materiales sacados del almacén, las compras cargadas a esa unidad (repuestos, matizados, servicios de terceros)
        y lo facturado, del sistema anterior y del nuevo. Se muestran las 300 placas con movimiento más reciente.
      </p>
      {isLoading || isFetching ? <p className="text-sm text-slate-500">Cargando…</p> : (
        <Tabla filas={filas} clave={(f: any) => f.placa} onFila={(f: any) => setAbierta(f.placa)} vacio="Ninguna placa con movimientos"
          columnas={[
            { titulo: 'Placa', celda: (f: any) => <span className="font-mono font-semibold">{f.placa}</span> },
            { titulo: 'Materiales', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(f.materiales)}</span>, className: 'text-right' },
            { titulo: 'Compras cargadas', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(f.compras)}</span>, className: 'text-right' },
            { titulo: 'Costo total', celda: (f: any) => <span className="font-mono font-semibold whitespace-nowrap">{dinero(Number(f.materiales) + Number(f.compras))}</span>, className: 'text-right' },
            { titulo: 'Facturado (c/IGV)', celda: (f: any) => <span className="font-mono text-xs whitespace-nowrap">{dinero(f.facturado)}</span>, className: 'text-right' },
            { titulo: 'Último', celda: (f: any) => <span className="text-xs">{fecha(f.ultimo)}</span> },
          ]} />
      )}
      {abierta && <UnidadModal placa={abierta} puedeMover={puedeMover} onClose={() => setAbierta(null)} />}
    </>
  );
}

export default function AlmacenPage() {
  const rol = useAuthStore(s => s.user?.role);
  const [tab, setTab] = useState<'general' | 'unidad'>('general');
  const puedeMover = puede(rol, [...ROLES_MUEVEN]);
  const puedeCatalogo = puede(rol, [...ROLES_CATALOGO]);
  return (
    <Page>
      <PageHeader title="Almacén" subtitle="Stock general con kardex valorizado y consumo por unidad (placa)" />
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'general', label: 'Almacén general' }, { id: 'unidad', label: 'Por unidad (placa)' }]} />
      {tab === 'general' ? <AlmacenGeneral puedeMover={puedeMover} puedeCatalogo={puedeCatalogo} /> : <PorUnidad puedeMover={puedeMover} />}
    </Page>
  );
}

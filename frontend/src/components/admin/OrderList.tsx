import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Search, ChevronRight, AlertCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { ORDER_STATUS_LABELS, ORDER_STATUS_TO_STAGE, OrderStatus } from '@autobody/shared';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import clsx from 'clsx';
import OrderModal from './OrderModal';

const STATUS_ORDER: OrderStatus[] = [
  'RECIBIDO', 'EN_EVALUACION', 'PENDIENTE_ASEGURADORA', 'APROBACION_CLIENTE', 'ESPERANDO_REPUESTOS', 'EN_PRODUCCION',
  'EN_PLANCHADO', 'EN_PINTURA', 'EN_CONTROL_CALIDAD', 'LISTO', 'ENTREGADO', 'PERDIDA_TOTAL', 'ANULADO',
];

const STAGE_COLORS: Record<string, string> = {
  RECEPCION: 'text-blue-600 bg-blue-500/10 border-blue-500/30',
  EN_REPARACION: 'text-amber-600 bg-amber-500/10 border-amber-500/30',
  LISTO_ENTREGA: 'text-green-600 bg-green-500/10 border-green-500/30',
  COMPLETADO: 'text-slate-500 bg-gray-500/10 border-gray-500/30',
};

interface Order {
  id: string;
  codigoSeguimiento: string;
  status: OrderStatus;
  mensajeCliente?: string;
  createdAt: string;
  updatedAt: string;
  cliente: { nombre: string; telefono: string };
  vehiculo: { placa: string; marca: string; modelo: string };
  tecnico?: { id: string; name: string };
}

interface StatusModalProps {
  order: Order;
  onClose: () => void;
}

function StatusModal({ order, onClose }: StatusModalProps) {
  const queryClient = useQueryClient();
  const [newStatus, setNewStatus] = useState<OrderStatus>(order.status);
  const [mensaje, setMensaje] = useState(order.mensajeCliente ?? '');
  const [tecnicoId, setTecnicoId] = useState<string>(order.tecnico?.id ?? '');

  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then(r => r.data),
  });

  const tecnicos = (usersData?.data ?? []).filter(
    (u: any) => u.role === 'TECNICO' && u.active
  );

  const mutation = useMutation({
    mutationFn: () => api.patch(`/orders/${order.id}/status`, {
      status: newStatus,
      mensaje,
      tecnicoId: tecnicoId || null,
    }),
    onSuccess: () => {
      toast.success('Orden actualizada correctamente');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      onClose();
    },
    onError: () => toast.error('Error al actualizar la orden'),
  });

  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center z-50 p-4">
      <div className="card w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <h3 className="font-bold text-slate-800 mb-1">Cambiar Estado / Asignar Técnico</h3>
        <p className="text-slate-500 text-sm mb-4">
          {order.vehiculo.placa} · {order.cliente.nombre}
        </p>

        <div className="mb-4">
          <label className="label">Nuevo Estado</label>
          <div className="flex flex-col gap-1.5 max-h-[160px] overflow-y-auto pr-1 border border-surface-700 rounded-lg p-2 bg-surface-900">
            {STATUS_ORDER.map(s => (
              <button
                key={s}
                onClick={() => setNewStatus(s)}
                className={clsx(
                  'text-left px-3 py-2 rounded-lg text-xs border transition-all min-h-[36px]',
                  newStatus === s
                    ? 'bg-brand-500/20 border-brand-500 text-slate-800'
                    : 'bg-surface-800 border-surface-700 text-slate-600 hover:border-surface-600'
                )}
              >
                {ORDER_STATUS_LABELS[s]}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-4">
          <label className="label">Técnico Responsable</label>
          <select
            className="select w-full"
            value={tecnicoId}
            onChange={e => setTecnicoId(e.target.value)}
          >
            <option value="">Sin asignar / Ninguno</option>
            {tecnicos.map((t: any) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>

        <div className="mb-6">
          <label className="label">Mensaje para el cliente (opcional)</label>
          <textarea
            className="input resize-none"
            rows={3}
            value={mensaje}
            onChange={e => setMensaje(e.target.value)}
            placeholder="Mensaje visible en el portal de seguimiento..."
          />
        </div>

        <div className="flex gap-3">
          <button onClick={onClose} className="btn-secondary flex-1">Cancelar</button>
          <button onClick={() => mutation.mutate()} disabled={mutation.isPending} className="btn-primary flex-1">
            {mutation.isPending ? 'Guardando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function OrderList() {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['orders', page, search, filterStatus],
    queryFn: () => api.get('/orders', {
      params: { page, limit: 20, search: search || undefined, status: filterStatus || undefined },
    }).then(r => r.data),
  });

  const orders: Order[] = data?.data?.items ?? [];
  const total: number = data?.data?.total ?? 0;
  const totalPages: number = data?.data?.totalPages ?? 1;

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Buscar por código, cliente o placa..."
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <select
          className="select w-auto min-w-[180px]"
          value={filterStatus}
          onChange={e => { setFilterStatus(e.target.value); setPage(1); }}
        >
          <option value="">Todos los estados</option>
          {STATUS_ORDER.map(s => <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>)}
        </select>
      </div>

      {/* Count */}
      <p className="text-xs text-slate-500">{total} orden{total !== 1 ? 'es' : ''} encontrada{total !== 1 ? 's' : ''}</p>

      {/* Tarjetas (celular / tablet vertical) */}
      <div className="lg:hidden flex flex-col gap-3">
        {isLoading && [...Array(3)].map((_, i) => <div key={i} className="card h-24 animate-pulse" />)}
        {!isLoading && orders.length === 0 && (
          <div className="card p-8 text-center text-slate-500">No se encontraron órdenes</div>
        )}
        {orders.map(order => {
          const stage = ORDER_STATUS_TO_STAGE[order.status];
          return (
            <button
              key={order.id}
              type="button"
              onClick={() => setSelectedOrder(order)}
              className="card p-4 text-left active:bg-surface-800 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-brand-600 font-semibold">O.T. {(order as any).numero_ot ?? '—'} <span className="text-slate-400 text-xs">· {order.codigoSeguimiento}</span></p>
                  <p className="text-slate-800 font-medium truncate">{order.cliente.nombre}</p>
                  <p className="text-slate-500 text-xs">{order.cliente.telefono}</p>
                </div>
                <span className={clsx('badge border shrink-0', STAGE_COLORS[stage])}>
                  {order.status === 'ESPERANDO_REPUESTOS' && <AlertCircle size={11} />}
                  {ORDER_STATUS_LABELS[order.status]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-surface-750 text-xs text-slate-500">
                <span><span className="font-mono text-slate-800">{order.vehiculo.placa}</span> · {order.vehiculo.marca} {order.vehiculo.modelo}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {format(new Date(order.createdAt), 'dd/MM/yy', { locale: es })}
                  <ChevronRight size={14} />
                </span>
              </div>
              {order.tecnico?.name && <p className="text-[11px] text-slate-500 mt-1">Técnico: {order.tecnico.name}</p>}
            </button>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="lg:hidden flex justify-center gap-2 mb-4">
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="btn-secondary px-3 text-sm disabled:opacity-40">← Anterior</button>
          <span className="flex items-center px-4 text-sm text-slate-500">{page} / {totalPages}</span>
          <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="btn-secondary px-3 text-sm disabled:opacity-40">Siguiente →</button>
        </div>
      )}

      {/* Table */}
      <div className="card overflow-hidden hidden lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-700">
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Código</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Cliente</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Vehículo</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Estado</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Técnico</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Ingreso</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                [...Array(5)].map((_, i) => (
                  <tr key={i} className="border-b border-surface-800">
                    <td colSpan={7} className="px-4 py-4">
                      <div className="h-4 bg-surface-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              )}
              {!isLoading && orders.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    No se encontraron órdenes
                  </td>
                </tr>
              )}
              {orders.map(order => {
                const stage = ORDER_STATUS_TO_STAGE[order.status];
                return (
                  <tr key={order.id} className="table-row cursor-pointer" onClick={() => setSelectedOrder(order)}>
                    <td className="px-4 py-3">
                      <span className="font-mono text-brand-600 font-semibold">{(order as any).numero_ot ?? '—'}</span><span className="block text-[11px] text-slate-400 font-mono">{order.codigoSeguimiento}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{order.cliente.nombre}</p>
                      <p className="text-slate-500 text-xs">{order.cliente.telefono}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-slate-800">{order.vehiculo.placa}</p>
                      <p className="text-slate-500 text-xs">{order.vehiculo.marca} {order.vehiculo.modelo}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={clsx('badge border', STAGE_COLORS[stage])}>
                        {order.status === 'ESPERANDO_REPUESTOS' && <AlertCircle size={11} />}
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs">
                      {order.tecnico?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs">
                      {format(new Date(order.createdAt), 'dd/MM/yy', { locale: es })}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={e => { e.stopPropagation(); setSelectedOrder(order); }}
                        className="btn-ghost p-2 rounded-lg text-slate-500 hover:text-brand-700"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex justify-center gap-2 p-4 border-t border-surface-700">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="btn-secondary px-3 py-2 text-sm disabled:opacity-40">
              ← Anterior
            </button>
            <span className="flex items-center px-4 text-sm text-slate-500">
              {page} / {totalPages}
            </span>
            <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="btn-secondary px-3 py-2 text-sm disabled:opacity-40">
              Siguiente →
            </button>
          </div>
        )}
      </div>

      {selectedOrder && (
        <OrderModal order={selectedOrder} onClose={() => setSelectedOrder(null)} />
      )}
    </div>
  );
}

import { Cargando } from '@/components/ui/Cargando';
import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer, CheckCircle, Clock, Search, History, CopyPlus, Pencil } from 'lucide-react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { mensajeError } from '@/lib/db';
import QuotationForm, { PlantillaMantenimiento } from '@/components/quotation/QuotationForm';
import { imprimirCuandoCargue } from '@/components/ui/LogoImpreso';
import PrintQuotation from '@/components/quotation/PrintQuotation';
import HistorialAnterior from '@/components/historial/HistorialAnterior';
import { simboloMoneda } from '@/lib/moneda';
import { useAuthStore } from '@/stores/authStore';
import { puede, ROLES_COMERCIALES } from '@autobody/shared';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import clsx from 'clsx';
import { toast } from 'react-hot-toast';
import { useCola, archivosLocales } from '@/lib/offline/cola';
import { leerPaquete } from '@/lib/offline/paquete';

export default function QuotationsPage() {
  const [historial, setHistorial] = useState(false);
  const rol = useAuthStore(st => st.user?.role);
  const comercial = puede(rol, ROLES_COMERCIALES);
  // ?checkin=<id> abre el formulario precargado desde un ingreso (Recepción)
  const checkinParam = new URLSearchParams(window.location.hash.split('?')[1] || '').get('checkin');
  // ?editar=<id> abre una proforma ya creada para corregirla (desde su orden)
  const editarParam = new URLSearchParams(window.location.hash.split('?')[1] || '').get('editar');
  const [showForm, setShowForm] = useState(!!checkinParam);
  const [plantilla, setPlantilla] = useState<PlantillaMantenimiento | null>(null);
  const [editar, setEditar] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [printQuotation, setPrintQuotation] = useState<any>(null);

  const queryClient = useQueryClient();

  const { data, refetch, isError, isLoading } = useQuery({
    queryKey: ['quotations', page, search],
    queryFn: () => api.get('/quotations', { params: { page, limit: 20, search: search || undefined } }).then(r => r.data),
    enabled: !showForm,
  });

  const approveMutation = useMutation({
    mutationFn: (cotizacionId: string) => api.post('/orders', { cotizacionId }).then(r => r.data),
    onSuccess: (data) => {
      toast.success(`Orden creada con código: ${data.data.codigoSeguimiento || data.data.codigo}`);
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetch();
    },
    onError: (err: any) => {
      const errMsg = err.response?.data?.error || 'Error al aprobar la proforma y crear la orden';
      toast.error(errMsg);
    },
  });

  const quotations = data?.data?.items ?? [];
  const totalPages = data?.data?.totalPages ?? 1;

  const handlePrint = async (quotationId: string) => {
    try {
      const toastId = toast.loading('Cargando proforma para impresión...');
      const { data: res } = await api.get(`/quotations/${quotationId}`);
      if (res.success && res.data) {
        setPrintQuotation(res.data);
        toast.dismiss(toastId);
        
        imprimirCuandoCargue();
      } else {
        toast.error('No se pudo cargar la proforma', { id: toastId });
      }
    } catch (error) {
      console.error(error);
      toast.error('Error al preparar impresión');
    }
  };

  // Mantenimiento: abre una proforma nueva con las líneas de otra (nueva o del sistema anterior)
  const jalar = async (origen: { p_proforma?: string; p_anterior?: string }) => {
    const { data: p, error } = await supabase.rpc('plantilla_mantenimiento', origen);
    let plantillaDatos = p;
    if (error) {
      // Sin internet: las de mantenimiento más recientes están guardadas en el equipo
      plantillaDatos = (await leerPaquete())?.plantillas.find(x => origen.p_proforma ? x.origen_proforma_id === origen.p_proforma : x.origen_anterior === origen.p_anterior);
      if (!plantillaDatos) { toast.error(mensajeError(error)); return; }
    }
    setPlantilla(plantillaDatos as PlantillaMantenimiento); setHistorial(false); setShowForm(true);
  };
  const sinEnviar = useCola(s => s.pendientes).filter(p => p.tipo === 'PROFORMA' && !p.resultado);
  const imprimirPendiente = async (id: string) => {
    const p = useCola.getState().pendientes.find(x => x.id === id);
    if (!p?.vista) { toast.error('Esa proforma ya se envió: búscala en la lista'); return; }
    const fotos = (await archivosLocales(id)).map(a => ({ id: a.nombre, url: a.url, zonaLabel: a.meta?.zonaLabel }));
    setPrintQuotation({ ...p.vista, fotos, createdBy: { name: useAuthStore.getState().user?.name } });
    imprimirCuandoCargue();
  };
  const cerrarForm = () => { setShowForm(false); setPlantilla(null); setEditar(null); };
  const corregir = async (id: string) => {
    const { data: res } = await api.get(`/quotations/${id}`).catch(() => ({ data: null as any }));
    if (!res?.success || !res.data.cliente || !res.data.vehiculo) return toast.error('No se pudo abrir la proforma. Revisa la conexión y vuelve a intentar');
    if (res.data.formato !== 3) return toast.error('Esta proforma es del formato antiguo y no se puede corregir aquí');
    setEditar(res.data); setShowForm(true);
  };
  useEffect(() => { if (editarParam) void corregir(editarParam); }, [editarParam]); // eslint-disable-line react-hooks/exhaustive-deps

  if (showForm) {
    return (
      <div className="p-4 md:p-6">
        <div className="flex items-center gap-3 md:gap-4 mb-4 md:mb-6">
          <button onClick={cerrarForm} className="btn-secondary gap-2">
            ← <span className="hidden sm:inline">Volver</span>
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-800">{editar ? `Corregir proforma ${editar.numero}` : plantilla ? 'Mantenimiento a otra placa' : 'Nueva Proforma'}</h1>
            <p className="text-slate-500 text-sm">{editar ? 'Cambia lo que haga falta: conserva su número' : plantilla ? 'Cambia los precios y agrega adicionales' : 'Selecciona zonas y configura los precios'}</p>
          </div>
        </div>
        <QuotationForm key={editar?.id ?? 'nueva'} editar={editar} checkinInicial={plantilla || editar ? null : checkinParam} plantilla={plantilla} onSuccess={(newQ: any) => {
          cerrarForm();
          refetch(); 
          if (newQ?.pendiente) {
            void imprimirPendiente(newQ.pendiente);
          } else if (newQ && newQ.id) {
            // Se vuelve a leer para traer las fotos recién subidas (con enlace temporal)
            handlePrint(newQ.id);
          }
        }} />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Proformas</h1>
          <p className="text-slate-500 text-sm mt-1">{isLoading ? 'Cargando…' : `${data?.data?.total ?? 0} proformas en total`}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setHistorial(true)} className="btn-secondary gap-2" title="Proformas del sistema anterior">
            <History size={16} />
            <span className="hidden sm:inline">Sistema anterior</span>
          </button>
          {comercial && (
            <button onClick={() => setShowForm(true)} className="btn-primary gap-2">
              <Plus size={16} />
              Nueva Proforma
            </button>
          )}
        </div>
        {historial && <HistorialAnterior onClose={() => setHistorial(false)} onJalar={comercial ? n => jalar({ p_anterior: n }) : undefined} />}
      </div>

      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Buscar por número, cliente o placa..."
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
      </div>

      {sinEnviar.length > 0 && (
        <div className="card p-4 mb-4 border-amber-300">
          <p className="label">Sin enviar ({sinEnviar.length})</p>
          {sinEnviar.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
              <span className="font-mono font-semibold text-amber-800">{p.provisional}</span>
              <span className="flex-1 min-w-[160px]">{p.titulo}</span>
              <span className="font-mono">{simboloMoneda(p.vista?.moneda)} {Number(p.vista?.total ?? 0).toFixed(2)}</span>
              <button onClick={() => imprimirPendiente(p.id)} className="btn-secondary px-3 gap-1.5 text-sm"><Printer size={16} /> Imprimir</button>
            </div>
          ))}
        </div>
      )}

      {/* Tarjetas (celular / tablet vertical) */}
      <div className="lg:hidden flex flex-col gap-3 mb-4">
        {isLoading ? <Cargando /> : quotations.length === 0 && (
          <div className="card p-8 text-center text-slate-500">
            {isError ? 'No se pudo cargar la lista. Se mostrará al volver internet.' : <>No se encontraron proformas. <button onClick={() => setShowForm(true)} className="text-brand-600 underline">Crear la primera</button></>}
          </div>
        )}
        {quotations.map((q: any) => (
          <div key={q.id} className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-brand-600 font-semibold">{q.numero_ot ? `N° ${String(q.numero_ot).padStart(6, '0')}` : q.numero}<span className="text-slate-400 text-xs ml-1">{q.numero_ot ? q.numero : ''}</span></p>
                <p className="text-slate-800 font-medium truncate">{q.cliente?.nombre}</p>
                <p className="text-xs text-slate-500">
                  <span className="font-mono text-slate-700">{q.vehiculo?.placa}</span> · {q.vehiculo?.marca} {q.vehiculo?.modelo}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono font-bold text-slate-800">{simboloMoneda(q.moneda)} {Number(q.total).toFixed(2)}</p>
                <span className={clsx(
                  'badge border mt-1',
                  q.aprobada ? 'text-green-600 bg-green-500/10 border-green-500/30' : 'text-slate-500 bg-surface-800 border-surface-600'
                )}>
                  {q.aprobada ? <><CheckCircle size={11} /> Aprobada</> : <><Clock size={11} /> Pendiente</>}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-surface-750">
              <span className="text-xs text-slate-500">{q.tipo_servicio === 'MANTENIMIENTO' ? 'Mantenimiento · ' : ''}{q.aseguradora} · {format(new Date(q.createdAt), 'dd/MM/yy', { locale: es })}</span>
              <div className="flex flex-wrap gap-2">
                {!q.aprobada && comercial && (
                  <button
                    onClick={() => {
                      if (window.confirm(`¿Aprobar la proforma ${q.numero} y crear la orden de trabajo?`)) approveMutation.mutate(q.id);
                    }}
                    disabled={approveMutation.isPending}
                    className="btn-secondary px-3 text-green-700 gap-1.5 text-sm"
                  >
                    <CheckCircle size={16} /> Aprobar
                  </button>
                )}
                {q.tipo_servicio === 'MANTENIMIENTO' && comercial && (
                  <button onClick={() => jalar({ p_proforma: q.id })} className="btn-secondary px-3 text-brand-700 gap-1.5 text-sm" title="Jalar este mantenimiento a otra placa">
                    <CopyPlus size={16} /> Jalar
                  </button>
                )}
                {comercial && <button onClick={() => corregir(q.id)} className="btn-secondary px-3 gap-1.5 text-sm"><Pencil size={16} /> Corregir</button>}
                <button onClick={() => handlePrint(q.id)} className="btn-secondary px-3 gap-1.5 text-sm">
                  <Printer size={16} /> Imprimir
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="lg:hidden flex justify-center gap-2 mb-4">
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="btn-secondary px-3 text-sm disabled:opacity-40">← Anterior</button>
          <span className="flex items-center px-4 text-sm text-slate-500">{page} / {totalPages}</span>
          <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="btn-secondary px-3 text-sm disabled:opacity-40">Siguiente →</button>
        </div>
      )}

      <div className="card overflow-hidden hidden lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-700">
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">N° Proforma</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Cliente</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Vehículo</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Aseguradora</th>
                <th className="text-right px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Total</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Estado</th>
                <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold">Fecha</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {isLoading ? <tr><td colSpan={8} className="p-4"><Cargando filas={0} /></td></tr> : quotations.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-500">
                    {isError ? 'No se pudo cargar la lista. Se mostrará al volver internet.' : <>No se encontraron proformas. <button onClick={() => setShowForm(true)} className="text-brand-600 hover:underline">Crear la primera</button></>}
                  </td>
                </tr>
              )}
              {quotations.map((q: {
                id: string; numero: string; aprobada: boolean;
                total: number; moneda?: string; aseguradora: string; createdAt: string;
                cliente: { nombre: string } | null; vehiculo: { placa: string; marca: string; modelo: string } | null;
              }) => (
                <tr key={q.id} className="table-row">
                  <td className="px-4 py-3">
                    <span className="font-mono text-brand-600 font-semibold">{(q as any).numero_ot ? `N° ${String((q as any).numero_ot).padStart(6, '0')}` : q.numero}</span>{(q as any).numero_ot && <span className="block text-[11px] text-slate-400 font-mono">{q.numero}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{q.cliente?.nombre}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono">{q.vehiculo?.placa}</span>
                    <span className="text-slate-500 text-xs ml-2">{q.vehiculo?.marca} {q.vehiculo?.modelo}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 text-xs">{q.aseguradora}{(q as any).tipo_servicio === 'MANTENIMIENTO' && <span className="block text-brand-700 font-semibold">Mantenimiento</span>}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-slate-800">
                    {simboloMoneda(q.moneda)} {Number(q.total).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    <span className={clsx(
                      'badge border',
                      q.aprobada
                        ? 'text-green-600 bg-green-500/10 border-green-500/30'
                        : 'text-slate-500 bg-surface-800 border-surface-600'
                    )}>
                      {q.aprobada ? <><CheckCircle size={11} /> Aprobada</> : <><Clock size={11} /> Pendiente</>}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 text-xs">
                    {format(new Date(q.createdAt), 'dd/MM/yy', { locale: es })}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1 justify-end w-full">
                      {!q.aprobada && comercial && (
                        <button
                          onClick={() => {
                            if (window.confirm(`¿Está seguro de aprobar la proforma ${q.numero} y crear la orden de trabajo activa?`)) {
                              approveMutation.mutate(q.id);
                            }
                          }}
                          disabled={approveMutation.isPending}
                          className="btn-ghost p-2 rounded-lg text-green-600 hover:text-green-700 hover:bg-green-500/10"
                          title="Aprobar y Crear Orden"
                        >
                          <CheckCircle size={15} />
                        </button>
                      )}
                      {(q as any).tipo_servicio === 'MANTENIMIENTO' && comercial && (
                        <button
                          onClick={() => jalar({ p_proforma: q.id })}
                          className="btn-ghost p-2 rounded-lg text-brand-600 hover:text-brand-700 hover:bg-surface-800"
                          title="Jalar este mantenimiento a otra placa"
                          aria-label="Jalar a otra placa"
                        >
                          <CopyPlus size={15} />
                        </button>
                      )}
                      {comercial && (
                        <button onClick={() => corregir(q.id)} className="btn-ghost p-2 rounded-lg text-brand-600 hover:text-brand-700 hover:bg-surface-800"
                          title="Corregir proforma" aria-label={`Corregir proforma ${q.numero}`}><Pencil size={15} /></button>
                      )}
                      <button
                        onClick={() => handlePrint(q.id)}
                        className="btn-ghost p-2 rounded-lg text-brand-600 hover:text-brand-700 hover:bg-surface-800"
                        title="Imprimir Proforma"
                      >
                        <Printer size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex justify-center gap-2 p-4 border-t border-surface-700">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="btn-secondary px-3 py-2 text-sm disabled:opacity-40">← Anterior</button>
            <span className="flex items-center px-4 text-sm text-slate-500">{page} / {totalPages}</span>
            <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="btn-secondary px-3 py-2 text-sm disabled:opacity-40">Siguiente →</button>
          </div>
        )}
      </div>

      {/* Hidden Print Container */}
      <PrintQuotation quotation={printQuotation} />
    </div>
  );
}


import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Clock, CheckCircle, AlertTriangle, Package } from 'lucide-react';
import { api } from '@/lib/api';
import clsx from 'clsx';
import { InstallButton } from '@/components/ui/Pwa';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

interface TrackingStage {
  id: string;
  label: string;
  emoji: string;
  description: string;
  active: boolean;
  completed: boolean;
}

interface TrackingData {
  codigo: string;
  status: string;
  statusLabel: string;
  stage: string;
  stages: TrackingStage[];
  isWaitingParts: boolean;
  mensajeCliente?: string;
  fechaIngreso: string;
  fechaEstimadaEntrega?: string;
  ultimaActualizacion: string;
  vehiculo: { placa: string; descripcion: string; color?: string };
  cliente: { nombre: string };
  historial: Array<{ status: string; statusLabel: string; mensaje?: string; fecha: string }>;
}

function formatDate(date: string | undefined) {
  if (!date) return '—';
  return format(new Date(date), "d 'de' MMMM yyyy, HH:mm", { locale: es });
}

export default function TrackingPortal() {
  // Si el cliente instala la app desde aquí, que abra directo en el portal (no en el login del taller)
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) return;
    const original = link.getAttribute('href');
    link.setAttribute('href', 'manifest-portal.webmanifest');
    return () => { if (original) link.setAttribute('href', original); };
  }, []);

  const [placa, setPlaca] = useState('');
  const [dni, setDni] = useState('');
  const [busqueda, setBusqueda] = useState<{ placa: string; dni: string } | null>(null);

  const { data, isLoading, isError } = useQuery<{ success: boolean; data: TrackingData }>({
    queryKey: ['tracking-placa', busqueda?.placa, busqueda?.dni],
    queryFn: () => api.get('/api/tracking-placa', { params: busqueda }).then(r => r.data),
    enabled: !!busqueda,
    retry: false,
  });

  const tracking = data?.data;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const p = placa.trim().toUpperCase();
    const d = dni.trim();
    if (p && d) setBusqueda({ placa: p, dni: d });
  };

  return (
    <div className="min-h-screen bg-surface-950 flex flex-col">
      {/* Header */}
      <header className="bg-surface-900 border-b border-surface-800 px-4 py-5">
        <div className="max-w-2xl mx-auto text-center">
          <h1 className="text-2xl font-black tracking-tight">
            <span className="text-slate-800">AUTO</span>
            <span className="text-brand-500">BODY</span>
            <span className="text-slate-800"> SAC</span>
          </h1>
          <p className="text-slate-500 text-sm mt-1">Portal de Seguimiento de Vehículo</p>
        </div>
      </header>

      <main className="flex-1 max-w-2xl mx-auto w-full px-4 py-8">
        {/* Search */}
        <form onSubmit={handleSearch} className="mb-8">
          <p className="text-sm text-slate-500 mb-3">
            Ingresa la placa de tu vehículo y el DNI o RUC con el que se registró en el taller.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <div>
              <label className="label" htmlFor="placa">Placa</label>
              <input
                id="placa"
                className="input text-center font-mono text-lg uppercase tracking-widest"
                value={placa}
                onChange={e => setPlaca(e.target.value.toUpperCase())}
                placeholder="ABC-123"
                maxLength={10}
                autoComplete="off"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="dni">DNI / RUC</label>
              <input
                id="dni"
                className="input text-center font-mono text-lg tracking-widest"
                value={dni}
                onChange={e => setDni(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="12345678"
                inputMode="numeric"
                maxLength={11}
                autoComplete="off"
                required
              />
            </div>
            <div className="flex items-end">
              <button type="submit" className="btn-primary px-6 w-full sm:w-auto min-w-[52px] gap-2" disabled={isLoading}>
                {isLoading ? <span className="animate-spin">⏳</span> : <Search size={18} />}
                <span className="sm:hidden">Consultar</span>
              </button>
            </div>
          </div>
        </form>
        <InstallButton className="-mt-4 mb-8 max-w-xs mx-auto" />

        {isError && (
          <div className="card p-6 text-center border-red-500/30">
            <p className="text-red-600 font-semibold">No encontramos tu vehículo</p>
            <p className="text-slate-500 text-sm mt-1">Revisa la placa y el DNI/RUC. Si el problema sigue, comunícate con el taller.</p>
          </div>
        )}

        {tracking && (
          <div className="flex flex-col gap-6">
            {/* Vehicle Info */}
            <div className="card p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-slate-500 uppercase tracking-wider">Vehículo</p>
                  <p className="text-xl font-bold text-slate-800 font-mono mt-0.5">{tracking.vehiculo.placa}</p>
                  <p className="text-slate-500 text-sm">{tracking.vehiculo.descripcion} {tracking.vehiculo.color ? `· ${tracking.vehiculo.color}` : ''}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Código</p>
                  <p className="font-mono font-bold text-brand-600">{tracking.codigo}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="bg-surface-800 rounded-lg p-3">
                  <p className="text-xs text-slate-500 mb-1">Ingreso</p>
                  <p className="text-slate-800 text-xs">{formatDate(tracking.fechaIngreso)}</p>
                </div>
                <div className="bg-surface-800 rounded-lg p-3">
                  <p className="text-xs text-slate-500 mb-1">Entrega estimada</p>
                  <p className={clsx('text-xs', tracking.fechaEstimadaEntrega ? 'text-slate-800' : 'text-slate-500')}>
                    {tracking.fechaEstimadaEntrega ? formatDate(tracking.fechaEstimadaEntrega) : 'Por confirmar'}
                  </p>
                </div>
              </div>
            </div>

            {/* Waiting parts alert */}
            {tracking.isWaitingParts && (
              <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/30 rounded-xl p-4">
                <Package className="text-amber-600 flex-shrink-0 mt-0.5" size={18} />
                <div>
                  <p className="text-amber-700 font-semibold text-sm">Esperando repuestos</p>
                  <p className="text-amber-600/70 text-xs mt-0.5">Se está gestionando la adquisición de piezas para tu vehículo</p>
                </div>
              </div>
            )}

            {/* Progress Stages */}
            <div className="card p-5">
              <p className="text-xs text-slate-500 uppercase tracking-wider mb-4">Estado de la Reparación</p>
              <div className="flex flex-col gap-0">
                {tracking.stages.map((stage, idx) => (
                  <div key={stage.id} className="flex gap-4">
                    {/* Timeline */}
                    <div className="flex flex-col items-center">
                      <div className={clsx(
                        'w-10 h-10 rounded-full flex items-center justify-center text-lg border-2 flex-shrink-0 transition-all',
                        stage.active ? 'bg-brand-500 border-brand-300 animate-pulse' :
                          stage.completed ? 'bg-green-600 border-green-400' :
                            'bg-surface-800 border-surface-600'
                      )}>
                        {stage.completed ? <CheckCircle size={18} className="text-white" /> : stage.emoji}
                      </div>
                      {idx < tracking.stages.length - 1 && (
                        <div className={clsx(
                          'w-0.5 flex-1 min-h-[32px] mt-1 mb-1',
                          stage.completed ? 'bg-green-600' : 'bg-surface-700'
                        )} />
                      )}
                    </div>
                    {/* Content */}
                    <div className="pb-6 flex-1">
                      <p className={clsx(
                        'font-semibold text-sm',
                        stage.active ? 'text-brand-600' : stage.completed ? 'text-green-600' : 'text-slate-500'
                      )}>{stage.label}</p>
                      <p className="text-xs text-slate-500">{stage.description}</p>
                      {stage.active && tracking.mensajeCliente && (
                        <div className="mt-2 bg-brand-500/10 border border-brand-500/20 rounded-lg p-3">
                          <p className="text-brand-700 text-xs">{tracking.mensajeCliente}</p>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <Clock size={12} />
                Última actualización: {formatDate(tracking.ultimaActualizacion)}
              </div>
            </div>

            {/* History */}
            {tracking.historial.length > 1 && (
              <div className="card p-5">
                <p className="text-xs text-slate-500 uppercase tracking-wider mb-3">Historial de Estados</p>
                <div className="flex flex-col gap-2">
                  {[...tracking.historial].reverse().map((log, idx) => (
                    <div key={idx} className="flex items-start gap-3 text-sm">
                      <div className="w-1.5 h-1.5 rounded-full bg-brand-500 mt-1.5 flex-shrink-0" />
                      <div>
                        <span className="text-slate-800 font-medium">{log.statusLabel}</span>
                        {log.mensaje && <span className="text-slate-500 ml-2">— {log.mensaje}</span>}
                        <p className="text-xs text-slate-400">{formatDate(log.fecha)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!busqueda && !isError && (
          <div className="text-center py-12">
            <div className="text-5xl mb-4">🔍</div>
            <p className="text-slate-500">Ingresa la placa y tu DNI/RUC para ver el estado de tu vehículo</p>
            <p className="text-slate-400 text-sm mt-2">Usa el mismo DNI o RUC que diste al dejar tu auto en el taller</p>
          </div>
        )}
      </main>

      <footer className="border-t border-surface-800 px-4 py-4 text-center text-xs text-slate-400">
        Autobody SAC · Av. Aviación Km. 6 Interior, Cerro Colorado, Arequipa · Pintura Sikkens
      </footer>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, AlertTriangle, UploadCloud, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase, supabaseUrl, getAnonKey } from '@/lib/supabase';
import { api } from '@/lib/api';
import { fechaHora } from '@/lib/db';
import { useAuthStore } from '@/stores/authStore';
import { useRed, marcarRed, enLinea } from '@/lib/offline/red';
import { useCola, sincronizar, refrescarCola, reintentar, descartar, Pendiente } from '@/lib/offline/cola';
import { descargarPaquete } from '@/lib/offline/paquete';
import { Modal, Badge } from '@/components/ui/kit';

const hayInternet = async () => {
  const corte = new AbortController();
  const t = setTimeout(() => corte.abort(), 8000);
  try {
    await fetch(`${supabaseUrl}/rest/v1/settings?select=key&limit=1`, { headers: { apikey: getAnonKey() }, cache: 'no-store', signal: corte.signal });
    return true;
  } catch { return false; } finally { clearTimeout(t); }
};

/** Vigila la conexión, envía lo pendiente al volver internet y mantiene al día lo guardado en el equipo. */
export function useVigilante() {
  const red = useRed(s => s.enLinea);
  const usuario = useAuthStore(s => s.user?.id);

  useEffect(() => {
    let activo = true, ocupado = false;
    const revisar = async () => {
      if (ocupado) return;
      ocupado = true;
      try {
        const antes = enLinea();
        if (!antes) marcarRed(await hayInternet());
        await refrescarCola();
        if (activo && enLinea() && useCola.getState().pendientes.some(p => p.estado === 'PENDIENTE')) await sincronizar();
      } catch { /* se vuelve a intentar en la próxima vuelta */ } finally { ocupado = false; }
    };
    const sinRed = () => marcarRed(false);
    const visible = () => { if (document.visibilityState === 'visible') void revisar(); };
    void revisar();
    const cada = setInterval(revisar, 15_000);
    window.addEventListener('online', revisar);
    window.addEventListener('offline', sinRed);
    document.addEventListener('visibilitychange', visible);
    return () => { activo = false; clearInterval(cada); window.removeEventListener('online', revisar); window.removeEventListener('offline', sinRed); document.removeEventListener('visibilitychange', visible); };
  }, [usuario]);

  // Un corte breve se comprueba enseguida, sin esperar la vuelta de 15 s
  useEffect(() => {
    if (red) return;
    const t = setTimeout(async () => { if (navigator.onLine && await hayInternet()) marcarRed(true); }, 2500);
    return () => clearTimeout(t);
  }, [red]);

  // Con internet: confirma que la cuenta sigue activa y renueva lo necesario para trabajar sin conexión
  useEffect(() => {
    if (!red || !usuario) return;
    const renovar = async () => {
      try {
        const { data, error } = await supabase.from('users').select('active').eq('id', usuario).maybeSingle();
        if (!enLinea() || error) return;
        if (data && !data.active) { useAuthStore.getState().logout(); return; }
        await descargarPaquete();
        await Promise.all([api.get('/orders', { params: { page: 1, limit: 20 } }), api.get('/quotations', { params: { page: 1, limit: 20 } })]);
      } catch { /* se renueva en la próxima vuelta */ }
    };
    void renovar();
    const cada = setInterval(renovar, 20 * 60_000);
    return () => clearInterval(cada);
  }, [red, usuario]);
}

/** Aviso fijo: sin internet, registros por enviar o registros que necesitan una decisión. */
export function BannerConexion() {
  const red = useRed(s => s.enLinea);
  const { pendientes, deOtros, enviando } = useCola();
  const [abierto, setAbierto] = useState(false);
  const detenidos = pendientes.filter(p => p.estado !== 'PENDIENTE').length;
  const n = pendientes.length;
  const texto = !red
    ? <><b>Sin internet.</b> Puedes seguir registrando ingresos, proformas y etapas{n ? <>: <b>{n} sin enviar</b></> : ''}. {n === 1 ? 'Se enviará solo' : 'Se enviarán solos'} al volver la conexión; también puedes compartir internet desde tu celular.</>
    : detenidos ? <><b>{detenidos} registro{detenidos > 1 ? 's' : ''} sin enviar</b> necesita{detenidos > 1 ? 'n' : ''} tu revisión.</>
      : n ? <><b>{n} registro{n > 1 ? 's' : ''} sin enviar.</b> {enviando ? 'Enviando… no cierres la aplicación.' : n > 1 ? 'Se enviarán en unos segundos.' : 'Se enviará en unos segundos.'}</>
        : deOtros ? <>En este equipo hay <b>{deOtros} registro{deOtros > 1 ? 's' : ''} sin enviar de otro usuario</b>. Esa persona debe entrar con su cuenta para enviarlos.</> : null;
  if (!texto && !abierto) return null;
  return (
    <>
      {texto && (
        <div className={`${!red ? 'bg-amber-100 text-amber-900 border-amber-300' : detenidos ? 'bg-red-100 text-red-900 border-red-300' : 'bg-sky-100 text-sky-900 border-sky-300'} border-b text-xs sm:text-sm px-4 py-2 flex items-center gap-2`} role="status" data-aviso="conexion">
          {!red ? <WifiOff size={16} className="shrink-0" /> : detenidos ? <AlertTriangle size={16} className="shrink-0" /> : <UploadCloud size={16} className="shrink-0" />}
          <span className="flex-1">{texto}</span>
          {n > 0 && <button type="button" className="font-semibold underline min-h-[36px] px-2 shrink-0" onClick={() => setAbierto(true)}>Ver</button>}
        </div>
      )}
      {abierto && <PanelPendientes onClose={() => setAbierto(false)} />}
    </>
  );
}

const TIPO = { INGRESO: 'Ingreso', PROFORMA: 'Proforma', ETAPA: 'Etapa' } as const;
const FORZAR = { INGRESO: 'Registrar igual', PROFORMA: 'Registrar sin el ingreso', ETAPA: 'Aplicar igual' } as const;

function PanelPendientes({ onClose }: { onClose: () => void }) {
  const { pendientes, enviando } = useCola();
  const red = useRed(s => s.enLinea);
  const [ocupado, setOcupado] = useState(false);
  const hacer = async (f: () => Promise<unknown>) => { setOcupado(true); try { await f(); } catch (e: any) { toast.error(e.message); } finally { setOcupado(false); } };
  const quitar = (p: Pendiente) => {
    const aviso = p.resultado ? `Ya está registrado, pero ${p.faltan} foto(s) no se subieron. ¿Descartar esas fotos?` : `¿Descartar "${p.titulo}"? No se ha enviado y no se podrá recuperar.`;
    if (window.confirm(aviso)) void hacer(() => descartar(p.id));
  };
  const bloqueado = ocupado || enviando;
  return (
    <Modal title="Registros sin enviar" onClose={onClose}>
      <p className="text-sm text-slate-600 mb-3">Están guardados y cifrados en este equipo. No borres los datos del navegador hasta que se envíen.</p>
      {!pendientes.length && <p className="card p-6 text-center text-sm text-slate-600">Todo está enviado.</p>}
      <div className="flex flex-col gap-2">
        {pendientes.map(p => (
          <div key={p.id} className="border border-surface-700 rounded-lg p-3 text-sm" data-pendiente={p.tipo}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tono={p.estado === 'PENDIENTE' ? 'azul' : 'rojo'}>{TIPO[p.tipo]}</Badge>
              <span className="font-medium flex-1 min-w-[160px]">{p.titulo}</span>
              <span className="text-xs text-slate-500">{p.tipo !== 'ETAPA' && <span className="font-mono">{p.provisional} · </span>}{fechaHora(new Date(p.creado).toISOString())}</span>
            </div>
            {p.resultado && <p className="text-xs text-slate-600 mt-1">Ya está registrado. Falta{p.faltan > 1 ? 'n' : ''} {p.faltan} foto{p.faltan > 1 ? 's' : ''}.</p>}
            {p.error && <p className="text-red-700 mt-1">{p.error.replace(/^CONFLICTO: (.)/, (_, c) => c.toUpperCase())}</p>}
            {p.estado !== 'PENDIENTE' && (
              <div className="flex flex-wrap gap-2 mt-2">
                <button className="btn-secondary text-xs gap-1" disabled={bloqueado || !red} onClick={() => hacer(() => reintentar(p.id))}><RefreshCw size={14} /> Reintentar</button>
                {p.estado === 'CONFLICTO' && <button className="btn-primary text-xs" disabled={bloqueado || !red} onClick={() => hacer(() => reintentar(p.id, true))}>{FORZAR[p.tipo]}</button>}
              </div>
            )}
            <button className="text-xs text-red-700 inline-flex items-center gap-1 min-h-[36px] mt-1" disabled={bloqueado} onClick={() => quitar(p)}><Trash2 size={13} /> Descartar</button>
          </div>
        ))}
      </div>
      {pendientes.some(p => p.estado === 'PENDIENTE') && (
        <button className="btn-primary gap-2 mt-4 w-full sm:w-auto" disabled={bloqueado || !red} onClick={() => hacer(() => sincronizar())}><UploadCloud size={16} /> {enviando ? 'Enviando…' : red ? 'Enviar ahora' : 'Se enviará al volver internet'}</button>
      )}
    </Modal>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { actualizarTodo, aplicarVersion, useVersion } from '@/lib/version';

/** Fecha y hora (Lima) en que se construyó esta versión. */
const VERSION_APP = __VERSION_APP__;

const TOPE = 100, SUELTA = 54;

/** ¿El dedo empezó en algo que usa el arrastre: una ventana, una firma o una lista con su propio desplazamiento? */
const ocupado = (desde: EventTarget | null, hasta: HTMLElement) => {
  for (let n = desde instanceof Element ? desde : null; n && n !== hasta; n = n.parentElement) {
    const e = getComputedStyle(n);
    if (e.position === 'fixed' || e.touchAction === 'none' || n.tagName === 'CANVAS' || n.scrollTop > 0) return true;
  }
  return false;
};

/** Zona principal de la app. En pantallas táctiles, deslizar hacia abajo desde el inicio (también desde el encabezado) actualiza. */
export function ZonaActualizable({ className, children }: { className?: string; children: React.ReactNode }) {
  const zona = useRef<HTMLElement>(null);
  const [baja, setBaja] = useState(0), [girando, setGirando] = useState(false);

  useEffect(() => {
    const el = zona.current!, area = el.parentElement!;
    let x0 = 0, y0 = 0, sigue = false, jalando = false, trabajando = false, d = 0;
    const soltar = () => { sigue = jalando = false; d = 0; setBaja(0); };
    const inicio = (e: TouchEvent) => {
      if (trabajando) return;
      sigue = e.touches.length === 1 && el.scrollTop <= 0 && !ocupado(e.target, area);
      jalando = false; d = 0;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    };
    const mueve = (e: TouchEvent) => {
      if (!sigue) return;
      if (e.touches.length > 1) return soltar();
      const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (!jalando) {
        // Se decide apenas se mueve: si el iPhone empieza su propio rebote, ya no deja tomar el gesto
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        if (dy <= 0 || Math.abs(dx) > dy || el.scrollTop > 0) { sigue = false; return; }
        jalando = true;
      }
      if (e.cancelable) e.preventDefault();
      d = Math.min(TOPE, Math.max(0, dy - 6) * 0.6);
      setBaja(d);
    };
    const fin = async () => {
      if (!sigue || !jalando || d < SUELTA) return soltar();
      soltar(); trabajando = true; setGirando(true);
      try {
        const r = await actualizarTodo();
        if (r === 'sin-internet') toast.error('Sin internet: no se pudo actualizar');
        else if (r === 'datos') toast.success('Datos actualizados');
      } catch { toast.error('No se pudo actualizar. Intente de nuevo'); } finally { trabajando = false; setGirando(false); }
    };
    area.addEventListener('touchstart', inicio, { passive: true });
    area.addEventListener('touchmove', mueve, { passive: false });
    area.addEventListener('touchend', fin);
    area.addEventListener('touchcancel', soltar);
    return () => { area.removeEventListener('touchstart', inicio); area.removeEventListener('touchmove', mueve); area.removeEventListener('touchend', fin); area.removeEventListener('touchcancel', soltar); };
  }, []);

  const alto = girando ? 52 : baja;
  return (
    <main ref={zona} className={`overscroll-y-contain ${className ?? ''}`}>
      <div className="overflow-hidden flex items-end justify-center text-xs font-semibold text-slate-500" role="status"
        style={{ height: alto, transition: baja ? undefined : 'height .25s ease' }}>
        {alto > 0 && <span className="flex items-center gap-2 pb-3">
          <RefreshCw size={16} className={girando ? 'animate-spin' : ''} style={girando ? undefined : { transform: `rotate(${baja * 3}deg)` }} />
          {girando ? 'Actualizando…' : baja >= SUELTA ? 'Suelta para actualizar' : 'Desliza para actualizar'}
        </span>}
      </div>
      {children}
    </main>
  );
}

/** Aviso cuando ya se descargó una versión nueva y la pantalla abierta es la anterior. */
export function BannerVersion() {
  const nueva = useVersion(s => s.nueva);
  if (!nueva) return null;
  return (
    <div className="bg-sky-100 text-sky-900 border-b border-sky-300 text-xs sm:text-sm px-4 py-2 flex items-center gap-2" role="status" data-aviso="version">
      <RefreshCw size={16} className="shrink-0" />
      <span className="flex-1"><b>Hay una versión nueva</b> de Autobody.</span>
      <button type="button" className="btn-primary text-xs min-h-[34px] shrink-0" onClick={aplicarVersion}>Actualizar</button>
    </div>
  );
}

/** Versión instalada y búsqueda manual, por si el gesto no está a mano (computadora, tablet con mouse). */
export function VersionApp() {
  const nueva = useVersion(s => s.nueva);
  const [ocupado, setOcupado] = useState(false);
  const buscar = async () => {
    setOcupado(true);
    try {
      const r = await actualizarTodo();
      if (r === 'sin-internet') toast.error('Sin internet: no se pudo buscar');
      else if (r === 'datos' && !useVersion.getState().nueva) toast.success('Ya tiene la última versión');
    } catch { toast.error('No se pudo buscar. Intente de nuevo'); } finally { setOcupado(false); }
  };
  return (
    <div className="card p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <div><p className="label">Versión de la aplicación</p><p className="text-slate-600">{VERSION_APP}{nueva && ' · hay una más nueva'}</p></div>
      <button type="button" className="btn-secondary gap-2" disabled={ocupado} onClick={buscar}><RefreshCw size={16} className={ocupado ? 'animate-spin' : ''} /> {ocupado ? 'Buscando…' : 'Buscar actualización'}</button>
    </div>
  );
}

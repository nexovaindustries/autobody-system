import React, { useEffect, useState } from 'react';
import { Download, WifiOff, Share } from 'lucide-react';

/** Aviso fijo cuando el equipo pierde la conexión (la app se abre igual, pero los datos necesitan internet). */
export function OfflineBanner() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (online) return null;
  return (
    <div className="bg-amber-500 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-2" role="status">
      <WifiOff size={14} /> Sin conexión: los datos se actualizarán cuando vuelva internet.
    </div>
  );
}

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const yaInstalada = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** Botón "Instalar app": Android/Chrome/Edge usan el aviso del navegador; en iPhone/iPad se explica cómo hacerlo. */
export function InstallButton({ className = '' }: { className?: string }) {
  const [evento, setEvento] = useState<PromptEvent | null>(null);
  const [ayudaIOS, setAyudaIOS] = useState(false);
  const [instalada, setInstalada] = useState(yaInstalada());

  useEffect(() => {
    const antes = (e: Event) => { e.preventDefault(); setEvento(e as PromptEvent); };
    const lista = () => { setInstalada(true); setEvento(null); };
    window.addEventListener('beforeinstallprompt', antes);
    window.addEventListener('appinstalled', lista);
    return () => { window.removeEventListener('beforeinstallprompt', antes); window.removeEventListener('appinstalled', lista); };
  }, []);

  if (instalada) return null;
  if (!evento && !esIOS()) return null;

  return (
    <div className={className}>
      <button
        type="button"
        className="btn-secondary w-full gap-2"
        onClick={async () => {
          if (evento) {
            await evento.prompt();
            await evento.userChoice;
            setEvento(null);
          } else {
            setAyudaIOS(v => !v);
          }
        }}
      >
        <Download size={16} /> Instalar app
      </button>
      {ayudaIOS && (
        <p className="text-xs text-slate-500 mt-2 text-center leading-relaxed">
          En Safari toca <Share size={12} className="inline -mt-0.5" /> <b>Compartir</b> y luego
          <b> “Agregar a pantalla de inicio”</b>.
        </p>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Download, Share } from 'lucide-react';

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

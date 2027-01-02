import { create } from 'zustand';
import { enLinea } from '@/lib/offline/red';
import { queryClient } from '@/lib/queryClient';
import { preparandoPantallas } from '@/lib/pantallas';

/** La versión nueva se descarga sola (service worker), pero la página abierta sigue siendo la anterior hasta recargar. */
export const useVersion = create<{ nueva: boolean }>(() => ({ nueva: false }));

const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
const conLimite = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>(f => setTimeout(() => f(null), ms))]);

// ¿Se escribió algo en la pantalla actual? Solo sirve para preguntar antes de recargar
let escrito = false;
// ¿Ya se tocó algo desde que abrió? Mientras no, la versión nueva entra sola
let tocado = false;
const abierta = Date.now();
let ultimaBusqueda = Date.now();

/** Busca si hay versión nueva y espera a que termine de instalarse. */
async function buscar() {
  ultimaBusqueda = Date.now();
  const reg = await sw?.getRegistration();
  if (!reg) return;
  await conLimite(reg.update().catch(() => null), 10_000);
  const w = reg.installing ?? reg.waiting;
  if (!w || !sw?.controller) return;
  await conLimite(new Promise<void>(listo => {
    const ver = () => { if (w.state === 'activated' || w.state === 'redundant') listo(); };
    w.addEventListener('statechange', ver); ver();
  }), 25_000);
  if (w.state === 'activated') useVersion.setState({ nueva: true });
}

export function iniciarVersion() {
  document.addEventListener('input', e => { if ((e.target as HTMLInputElement)?.type !== 'search') escrito = true; }, true);
  window.addEventListener('hashchange', () => { escrito = false; });
  // Una pantalla que aún no se había abierto puede ya no existir en la versión anterior: se recarga una vez
  window.addEventListener('vite:preloadError', e => {
    if (preparandoPantallas()) return;
    const antes = Number(sessionStorage.getItem('recarga-version') ?? 0);
    if (!enLinea() || Date.now() - antes < 30_000) return;
    e.preventDefault();
    sessionStorage.setItem('recarga-version', String(Date.now()));
    window.location.reload();
  });
  if (!sw) return;
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { tocado = true; }, true);
  let habia = !!sw.controller;   // la primera instalación no es una versión nueva
  sw.addEventListener('controllerchange', () => {
    if (habia) {
      useVersion.setState({ nueva: true });
      // Recién abierta y sin tocar: se cambia sola. Si ya la están usando, sale el aviso
      if (!tocado && Date.now() - abierta < 30_000) window.location.reload();
    }
    habia = true;
  });
  // La app instalada suele quedar abierta días: se busca al volver a ella y cada 30 minutos
  const revisar = () => { if (document.visibilityState === 'visible' && enLinea() && Date.now() - ultimaBusqueda > 60_000) void buscar().catch(() => { /* se busca otra vez luego */ }); };
  document.addEventListener('visibilitychange', revisar);
  setInterval(revisar, 30 * 60_000);
}

/** Recarga con la versión nueva. Si se estaba llenando algo, pregunta antes. */
export function aplicarVersion() {
  if (escrito && !window.confirm('Hay una versión nueva. Lo que estés llenando en esta pantalla y no hayas guardado se perderá. ¿Actualizar ahora?')) return false;
  window.location.reload();
  return true;
}

/** Deslizar para actualizar: aplica la versión nueva si existe; si no, vuelve a traer los datos de la pantalla. */
export async function actualizarTodo(): Promise<'sin-internet' | 'version' | 'datos'> {
  if (!enLinea()) return 'sin-internet';
  if (!useVersion.getState().nueva) await buscar().catch(() => { /* igual se renuevan los datos */ });
  if (useVersion.getState().nueva && aplicarVersion()) return 'version';
  await conLimite(queryClient.invalidateQueries(), 15_000);
  return enLinea() ? 'datos' : 'sin-internet';
}

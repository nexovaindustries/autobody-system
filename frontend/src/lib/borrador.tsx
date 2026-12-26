import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';

const PREFIJO = 'borrador:';
const CADUCA = 7 * 24 * 3600 * 1000;

/** Autoguardado: lo que se va escribiendo queda en este equipo (por usuario y formulario). Si se va la luz o se
 *  cierra la página, al volver a abrir el formulario se recupera. Se borra al grabar o al descartar.
 *  `vacio`: el formulario solo tiene valores por defecto (nada que valga la pena guardar).
 *  `valor` debe ser serializable; `restaurar` recibe lo guardado (al inicio) o el valor inicial (al descartar). */
export function useBorrador<T>(clave: string, valor: T, restaurar: (v: T) => void, vacio = false) {
  const usuario = useAuthStore(s => s.user?.id) ?? 'anon';
  const k = `${PREFIJO}${usuario}:${clave}`;
  const inicial = useRef(JSON.stringify(valor));
  const ultimo = useRef(inicial.current);
  const listo = useRef(false);
  const cerrado = useRef(false);
  const aplicar = useRef(restaurar); aplicar.current = restaurar;
  const sinDatos = useRef(vacio); sinDatos.current = vacio;
  const [recuperado, setRecuperado] = useState(false);
  const texto = JSON.stringify(valor);

  useEffect(() => {
    limpiarViejos();
    try {
      const g = JSON.parse(localStorage.getItem(k) ?? 'null');
      if (g && Date.now() - g.t < CADUCA && JSON.stringify(g.v) !== inicial.current) { aplicar.current(g.v); setRecuperado(true); }
    } catch { /* borrador ilegible: se ignora */ }
    listo.current = true;
  }, [k]);

  const escribir = useCallback(() => {
    if (!listo.current || cerrado.current) return;
    try {
      if (ultimo.current === inicial.current || sinDatos.current) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify({ t: Date.now(), v: JSON.parse(ultimo.current) }));
    } catch { /* sin espacio o bloqueado: el formulario sigue funcionando */ }
  }, [k]);

  const primera = useRef(true);
  useEffect(() => {
    // El primer pase es el valor inicial: no debe pisar el borrador que se está recuperando
    if (primera.current) { primera.current = false; return; }
    ultimo.current = texto;
    const t = setTimeout(escribir, 250);
    return () => clearTimeout(t);
  }, [texto, escribir, vacio]);

  useEffect(() => {
    const salir = () => { if (ultimo.current !== inicial.current) escribir(); };
    window.addEventListener('pagehide', salir);
    // Al cerrar el formulario con la X también queda lo último escrito
    return () => { window.removeEventListener('pagehide', salir); salir(); };
  }, [escribir]);

  const limpiar = useCallback(() => { cerrado.current = true; setRecuperado(false); try { localStorage.removeItem(k); } catch { /* */ } }, [k]);
  /** Vuelve al formulario vacío y sigue autoguardando. */
  const descartar = useCallback(() => {
    try { localStorage.removeItem(k); } catch { /* */ }
    cerrado.current = false; ultimo.current = inicial.current; setRecuperado(false);
    aplicar.current(JSON.parse(inicial.current));
  }, [k]);
  return { recuperado, limpiar, descartar };
}

function limpiarViejos() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PREFIJO)) continue;
      const t = JSON.parse(localStorage.getItem(k) ?? '{}')?.t;
      if (!t || Date.now() - t > CADUCA) localStorage.removeItem(k);
    }
  } catch { /* */ }
}

export function AvisoBorrador({ b }: { b: { recuperado: boolean; descartar: () => void } }) {
  if (!b.recuperado) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-500/30 bg-brand-500/10 px-3 py-2 mb-3 text-sm text-brand-700" role="status">
      <span>Recuperamos lo que estaba escribiendo y no llegó a grabar.</span>
      <button type="button" className="flex items-center gap-1 font-semibold min-h-[32px]" onClick={b.descartar}><RotateCcw size={14} /> Empezar de cero</button>
    </div>
  );
}

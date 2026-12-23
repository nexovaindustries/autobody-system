import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '@/lib/db';

/** Campo con lista de sugerencias. La lista va en el body para que no la corten las tablas ni las ventanas. */
export function Autocompletar<T>({ valor, onTexto, clave, buscar, fila, id, onElegir, min = 2, placeholder, className, disabled, vacio = 'Sin coincidencias', inputMode, ariaLabel }: {
  valor: string; onTexto: (v: string) => void; clave: unknown[]; buscar: (t: string) => Promise<T[]>; fila: (t: T) => React.ReactNode; id: (t: T) => string;
  onElegir: (t: T) => void; min?: number; placeholder?: string; className?: string; disabled?: boolean; vacio?: string; inputMode?: 'numeric' | 'text'; ariaLabel?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [activo, setActivo] = useState(0);
  const [caja, setCaja] = useState<{ left: number; top: number; width: number; arriba: boolean } | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => setTexto(valor.trim()), 220); return () => clearTimeout(t); }, [valor]);
  const listo = abierto && texto.length >= min;
  const { data = [], isFetching, error } = useQuery({ queryKey: [...clave, texto], queryFn: () => buscar(texto), enabled: listo, staleTime: 30_000 });
  useEffect(() => setActivo(0), [texto]);
  useLayoutEffect(() => {
    if (!listo) return;
    const medir = () => {
      const r = ref.current?.getBoundingClientRect(); if (!r) return;
      const width = Math.min(Math.max(r.width, 320), window.innerWidth - 16);
      const arriba = window.innerHeight - r.bottom < 260 && r.top > 260;
      setCaja({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: arriba ? r.top - 4 : r.bottom + 4, width, arriba });
    };
    medir();
    window.addEventListener('scroll', medir, true); window.addEventListener('resize', medir);
    return () => { window.removeEventListener('scroll', medir, true); window.removeEventListener('resize', medir); };
  }, [listo]);
  const elegir = (t: T) => { onElegir(t); setAbierto(false); };
  return (
    <span className={clsx('relative block', className)}>
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input ref={ref} className="input pl-8 w-full" value={valor} placeholder={placeholder} disabled={disabled} inputMode={inputMode} autoComplete="off"
        role="combobox" aria-expanded={listo} aria-label={ariaLabel}
        onChange={e => { onTexto(e.target.value); setAbierto(true); }} onFocus={e => e.target.select()} onBlur={() => setAbierto(false)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' && !abierto) { setAbierto(true); return; }
          if (!listo) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActivo(i => Math.min(i + 1, data.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo(i => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && data[activo]) { e.preventDefault(); elegir(data[activo]); }
          else if (e.key === 'Escape') setAbierto(false);
        }} />
      {listo && caja && createPortal(
        <ul role="listbox" className="fixed z-[70] card shadow-2xl max-h-64 overflow-y-auto py-1 text-sm"
          style={{ left: caja.left, top: caja.top, width: caja.width, transform: caja.arriba ? 'translateY(-100%)' : undefined }}
          onMouseDown={e => e.preventDefault()} onClick={e => e.stopPropagation()}>
          {data.map((t, i) => (
            <li key={id(t)} role="option" aria-selected={i === activo} className={clsx('px-3 py-2 cursor-pointer', i === activo ? 'bg-brand-500/10' : 'hover:bg-surface-800')}
              onMouseEnter={() => setActivo(i)} onClick={() => elegir(t)}>{fila(t)}</li>
          ))}
          {!data.length && <li className="px-3 py-2 text-slate-500">{error ? (error as Error).message : isFetching ? 'Buscando…' : vacio}</li>}
        </ul>, document.body)}
    </span>
  );
}

export interface Tercero { doc: string; nombre: string; tipo_doc: string; direccion: string | null; telefono: string | null; origen: string }
/** Padrón propio (proveedores, clientes y sistema anterior), por documento o por nombre. */
export function BuscadorTercero({ valor, onTexto, onElegir, ambito = 'PROVEEDOR', ...r }: {
  valor: string; onTexto: (v: string) => void; onElegir: (t: Tercero) => void; ambito?: 'PROVEEDOR' | 'CLIENTE'; placeholder?: string; className?: string; disabled?: boolean; ariaLabel?: string;
}) {
  return <Autocompletar<Tercero> {...r} valor={valor} onTexto={onTexto} onElegir={onElegir} clave={['terceros', ambito]} id={t => t.doc}
    buscar={t => rpc<Tercero[]>('buscar_terceros', { p_texto: t, p_ambito: ambito })} vacio="No está en el padrón: se puede escribir a mano"
    fila={t => <><span className="font-medium">{t.nombre}</span><span className="block text-xs text-slate-500 font-mono">{t.doc}{t.origen === 'ANTERIOR' ? ' · sistema anterior' : t.origen === 'CLIENTE' ? ' · cliente' : ' · proveedor'}</span></>} />;
}

export type ClaseCuenta = 'GASTO' | 'ALMACEN' | 'ACTIVO' | 'CAJA';
export interface Cuenta { codigo: string; nombre: string; tipo: string; destino: string | null }
/** Cuenta del plan por número (con o sin puntos) o por nombre. */
export function BuscadorCuenta({ valor, onTexto, onElegir, anio, clase, ...r }: {
  valor: string; onTexto: (v: string) => void; onElegir: (c: Cuenta) => void; anio: number; clase?: ClaseCuenta; placeholder?: string; className?: string; disabled?: boolean; ariaLabel?: string;
}) {
  return <Autocompletar<Cuenta> placeholder="Número o nombre" {...r} valor={valor} onTexto={onTexto} onElegir={onElegir} clave={['cuentas', anio, clase ?? '']} id={c => c.codigo} min={1}
    buscar={t => rpc<Cuenta[]>('buscar_cuentas', { p_anio: anio, p_texto: t, p_clase: clase ?? null })} vacio="Ninguna cuenta coincide"
    fila={c => <><span className="font-mono text-xs font-semibold">{c.codigo}</span> <span>{c.nombre}</span></>} />;
}

/** Nombre de una cuenta ya elegida. */
export function NombreCuenta({ codigo, anio }: { codigo: string; anio: number }) {
  const { data } = useQuery({
    queryKey: ['cuenta-nombre', anio, codigo], enabled: codigo.replace(/\D/g, '').length >= 6, staleTime: 600_000,
    queryFn: async () => (await rpc<Cuenta[]>('buscar_cuentas', { p_anio: anio, p_texto: codigo, p_limite: 5 })).find(c => c.codigo === codigo)?.nombre ?? '',
  });
  return data ? <span className="block text-[11px] text-slate-500 truncate" title={data}>{data}</span> : null;
}

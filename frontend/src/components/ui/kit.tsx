import React, { useId } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { motion } from 'motion/react';

// Curva suave estilo iOS para entradas
const SUAVE = [0.22, 1, 0.36, 1] as const;

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
        {subtitle && <p className="text-slate-500 text-sm mt-1">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <motion.div className="p-4 md:p-6 max-w-7xl mx-auto" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: SUAVE }}>
      {children}
    </motion.div>
  );
}

export function Modal({ title, onClose, children, ancho = 'max-w-2xl' }: { title: string; onClose: () => void; children: React.ReactNode; ancho?: string }) {
  return (
    <motion.div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
      <motion.div
        className={clsx('card w-full max-h-[92dvh] overflow-y-auto rounded-b-none sm:rounded-xl shadow-2xl', ancho)}
        onClick={e => e.stopPropagation()}
        initial={{ opacity: 0, y: 28, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }}
      >
        <div className="sticky top-0 bg-white border-b border-surface-700 px-5 py-3 flex items-center justify-between z-10">
          <h3 className="font-bold text-slate-800">{title}</h3>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-surface-800" aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        {/* En celular la barra de navegación queda encima: se deja su alto libre */}
        <div className="p-5 pb-24 md:pb-5">{children}</div>
      </motion.div>
    </motion.div>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card p-8 text-center text-slate-500 text-sm">{children}</div>;
}

export function Badge({ children, tono = 'gris' }: { children: React.ReactNode; tono?: 'gris' | 'verde' | 'ambar' | 'rojo' | 'azul' | 'violeta' }) {
  const t = {
    gris: 'text-slate-600 bg-slate-500/10 border-slate-400/30',
    verde: 'text-green-700 bg-green-500/10 border-green-500/30',
    ambar: 'text-amber-700 bg-amber-500/10 border-amber-500/30',
    rojo: 'text-red-700 bg-red-500/10 border-red-500/30',
    azul: 'text-brand-700 bg-brand-500/10 border-brand-500/30',
    violeta: 'text-violet-700 bg-violet-500/10 border-violet-500/30',
  }[tono];
  return <span className={clsx('badge border', t)}>{children}</span>;
}

/** Tabla responsive: en celular se ve como tarjetas (cada fila apila sus celdas con su título). */
export function Tabla<T>({ filas, columnas, vacio = 'Sin registros', clave, onFila }: {
  filas: T[];
  columnas: { titulo: string; celda: (f: T) => React.ReactNode; className?: string }[];
  vacio?: string;
  clave: (f: T) => string;
  onFila?: (f: T) => void;
}) {
  if (!filas.length) return <Empty>{vacio}</Empty>;
  return (
    <>
      <div className="lg:hidden flex flex-col gap-3">
        {filas.map((f, i) => (
          <motion.div key={clave(f)} className={clsx('card p-4', onFila && 'cursor-pointer active:bg-surface-800')} onClick={() => onFila?.(f)}
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: SUAVE, delay: Math.min(i, 12) * 0.03 }}>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
              {columnas.map(c => (
                <React.Fragment key={c.titulo}>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500 self-center">{c.titulo}</dt>
                  <dd className="text-slate-800 text-right min-w-0">{c.celda(f)}</dd>
                </React.Fragment>
              ))}
            </dl>
          </motion.div>
        ))}
      </div>
      <div className="card overflow-hidden hidden lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-700">
                {columnas.map(c => (
                  <th key={c.titulo} className={clsx('text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold', c.className)}>{c.titulo}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <motion.tr key={clave(f)} className={clsx('table-row', onFila && 'cursor-pointer')} onClick={() => onFila?.(f)}
                  initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: SUAVE, delay: Math.min(i, 15) * 0.022 }}>
                  {columnas.map(c => <td key={c.titulo} className={clsx('px-4 py-3', c.className)}>{c.celda(f)}</td>)}
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function Tabs<T extends string>({ value, onChange, opciones }: { value: T; onChange: (v: T) => void; opciones: { id: T; label: string }[] }) {
  const grupo = useId();
  return (
    <div className="flex gap-1 bg-surface-900 border border-surface-800 rounded-xl p-1 mb-4 overflow-x-auto lg:flex-wrap">
      {opciones.map(o => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={clsx('relative px-4 min-h-[40px] rounded-lg text-sm font-semibold whitespace-nowrap transition-colors',
            value === o.id ? 'text-white' : 'text-slate-600 hover:bg-surface-800')}
        >
          {value === o.id && (
            <motion.span layoutId={`tab-${grupo}`} className="absolute inset-0 rounded-lg bg-brand-500 shadow-sm shadow-brand-500/30"
              transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function SelectorMes({ anio, mes, onChange }: { anio: number; mes: number; onChange: (anio: number, mes: number) => void }) {
  const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  return (
    <div className="flex gap-2">
      <select className="select w-36" value={mes} onChange={e => onChange(anio, Number(e.target.value))}>
        {meses.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
      <input type="number" className="input w-24" value={anio} onChange={e => onChange(Number(e.target.value), mes)} />
    </div>
  );
}

/** Rango de fechas ISO (inicio incluido, fin excluido) de un mes. */
export const rangoMes = (anio: number, mes: number) => {
  const ini = new Date(Date.UTC(anio, mes - 1, 1, 5));
  const fin = new Date(Date.UTC(mes === 12 ? anio + 1 : anio, mes === 12 ? 0 : mes, 1, 5));
  return [ini.toISOString(), fin.toISOString()] as const;
};

/** Número que sube animado hasta su valor (indicadores del dashboard). */
export function NumeroAnimado({ valor, formato }: { valor: number; formato: (n: number) => string }) {
  const [n, setN] = React.useState(0);
  const previo = React.useRef(0);
  React.useEffect(() => {
    const desde = previo.current, hasta = Number(valor) || 0;
    previo.current = hasta;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(hasta); return; }
    let raf = 0; const t0 = performance.now(), dur = 900;
    const paso = (t: number) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4);
      setN(desde + (hasta - desde) * e);
      if (p < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [valor]);
  return <>{formato(n)}</>;
}

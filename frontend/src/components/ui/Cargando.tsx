import React from 'react';
import clsx from 'clsx';

/** Se ve desde el primer instante: nunca una pantalla en blanco mientras llegan los datos. */
export function Cargando({ filas = 4, className }: { filas?: number; className?: string }) {
  return (
    <div role="status" className={clsx('flex flex-col gap-3', className)}>
      <div className="flex items-center gap-2.5 text-sm text-slate-600">
        <span className="w-5 h-5 rounded-full border-2 border-brand-500/25 border-t-brand-500 animate-spin" aria-hidden />
        Cargando…
      </div>
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="card p-4 flex flex-col gap-2.5" aria-hidden>
          <span className="h-3.5 w-1/3 rounded bg-slate-500/15 animate-pulse" />
          <span className="h-3 w-2/3 rounded bg-slate-500/10 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

/** Si una pantalla falla, se avisa ahí mismo y el menú sigue funcionando (antes quedaba toda la app en blanco). */
export class LimiteError extends React.Component<{ children: React.ReactNode; completa?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Pantalla con error:', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className={clsx('flex flex-col items-center justify-center gap-3 p-6 text-center', this.props.completa ? 'h-[100dvh]' : 'min-h-[50vh]')}>
        <p className="text-lg font-bold text-slate-800">Esta pantalla no se pudo mostrar</p>
        <p className="text-sm text-slate-600 max-w-md">Vuelve a intentarlo. Si sigue igual, avisa qué estabas abriendo.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn-primary" onClick={() => this.setState({ error: null })}>Volver a intentar</button>
          <button className="btn-secondary" onClick={() => window.location.reload()}>Recargar la aplicación</button>
        </div>
        <p className="text-xs text-slate-400 max-w-md break-words">{this.state.error.message}</p>
      </div>
    );
  }
}

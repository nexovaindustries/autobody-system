import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import { Eraser } from 'lucide-react';

export interface FirmaPadRef {
  vacia: () => boolean;
  aBlob: () => Promise<Blob | null>;
  limpiar: () => void;
}

/** Recuadro para firmar con el dedo o el lápiz (tablet). Exporta PNG. */
const FirmaPad = forwardRef<FirmaPadRef, { titulo: string }>(({ titulo }, ref) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const trazos = useRef(0);

  useEffect(() => {
    const c = canvas.current!;
    const ajustar = () => {
      const r = c.getBoundingClientRect();
      c.width = Math.round(r.width * 2); c.height = Math.round(r.height * 2);
      const ctx = c.getContext('2d')!;
      ctx.scale(2, 2); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
    };
    ajustar();
  }, []);

  const punto = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const inicio = (e: React.PointerEvent) => {
    dibujando.current = true; canvas.current!.setPointerCapture(e.pointerId);
    const ctx = canvas.current!.getContext('2d')!; const p = punto(e);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
  };
  const mover = (e: React.PointerEvent) => {
    if (!dibujando.current) return;
    const ctx = canvas.current!.getContext('2d')!; const p = punto(e);
    ctx.lineTo(p.x, p.y); ctx.stroke(); trazos.current++;
  };
  const fin = () => { dibujando.current = false; };

  useImperativeHandle(ref, () => ({
    vacia: () => trazos.current < 3,
    limpiar: () => { const c = canvas.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); trazos.current = 0; },
    aBlob: () => new Promise(res => canvas.current!.toBlob(b => res(b), 'image/png')),
  }));

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="label mb-0">{titulo}</span>
        <button type="button" className="text-xs text-slate-500 flex items-center gap-1 min-h-[32px]"
          onClick={() => { const c = canvas.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); trazos.current = 0; }}>
          <Eraser size={13} /> Borrar
        </button>
      </div>
      <canvas
        ref={canvas}
        className="w-full h-36 bg-white border-2 border-dashed border-surface-600 rounded-lg touch-none"
        onPointerDown={inicio} onPointerMove={mover} onPointerUp={fin} onPointerLeave={fin}
      />
    </div>
  );
});
FirmaPad.displayName = 'FirmaPad';
export default FirmaPad;

import React from 'react';

/** Logo de Autobody en los documentos impresos. Alto fijo para que no se deforme ni cambie entre formatos. */
export default function LogoImpreso({ alto = 56, className = '' }: { alto?: number; className?: string }) {
  return <img src="logo-autobody.png" alt="Auto Body" className={className}
    style={{ height: alto, width: 'auto', maxWidth: 'none', display: 'block', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />;
}

/** Abre la impresión cuando ya cargaron el logo, las firmas y las fotos (máx. 10 s). */
export function imprimirCuandoCargue(alTerminar?: () => void) {
  const inicio = Date.now();
  const revisar = () => {
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('#print-root img'));
    if (imgs.every(i => i.complete) || Date.now() - inicio > 10000) { window.print(); alTerminar?.(); }
    else setTimeout(revisar, 200);
  };
  setTimeout(revisar, 300);
}

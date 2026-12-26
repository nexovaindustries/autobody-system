/** Exporta hojas a un .xlsx (SheetJS se descarga solo al usarlo). */
export async function exportarExcel(archivo: string, hojas: { nombre: string; filas: any[][]; anchos?: number[] }[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const h of hojas) {
    const ws = XLSX.utils.aoa_to_sheet(h.filas);
    // montos con separador de miles y 2 decimales
    for (const ref of Object.keys(ws)) {
      if (ref[0] === '!') continue;
      const c = (ws as any)[ref];
      if (c?.t === 'n') c.z = '#,##0.00';
    }
    if (h.anchos) ws['!cols'] = h.anchos.map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, h.nombre.slice(0, 31));
  }
  XLSX.writeFile(wb, archivo);
}

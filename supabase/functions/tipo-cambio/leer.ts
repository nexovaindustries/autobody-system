export interface DiaTC { fecha: string; compra: number; venta: number }

/** Archivo público de SUNAT, una sola línea: "02/01/2027|3.482|3.496|". Devuelve null si no tiene esa forma. */
export function leerSunat(texto: string): DiaTC | null {
  const m = /^\uFEFF?\s*(\d{2})\/(\d{2})\/(\d{4})\s*\|\s*(\d{1,2}\.\d{1,4})\s*\|\s*(\d{1,2}\.\d{1,4})\s*\|?\s*$/.exec(texto);
  if (!m) return null;
  const fecha = `${m[3]}-${m[2]}-${m[1]}`, d = new Date(`${fecha}T00:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) return null;
  return { fecha, compra: Number(m[4]), venta: Number(m[5]) };
}

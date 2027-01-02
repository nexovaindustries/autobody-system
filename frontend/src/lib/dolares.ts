/** Importes de un asiento en dólares. En un asiento en soles es una conversión de referencia, solo para mostrar. */
export interface Linea { debe: number | string; haber: number | string; debe_me?: number | string | null; haber_me?: number | string | null }
export interface DiaTC { fecha: string; venta: number | string }
export interface EnDolares { lineas: { d: number; h: number }[]; d: number; h: number; referencia: boolean; tc: number | null }

const n = (v: unknown) => Number(v || 0), r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const dia = (f: string) => Date.parse(`${f.slice(0, 10)}T00:00:00Z`) / 86_400_000;

/** Venta de la fecha o la última anterior, hasta 5 días atrás (igual que al registrar documentos). */
export function ventaDe(fecha: string, dias: DiaTC[]): number | null {
  let mejor: DiaTC | null = null;
  for (const x of dias) if (x.fecha <= fecha && (!mejor || x.fecha > mejor.fecha)) mejor = x;
  return mejor && dia(fecha) - dia(mejor.fecha) <= 5 && n(mejor.venta) > 0 ? n(mejor.venta) : null;
}

export function enDolares(a: { moneda: string; fecha: string; tipo_cambio?: number | string | null; lineas: Linea[] }, dias: DiaTC[]): EnDolares {
  const suma = (k: 'debe' | 'haber' | 'debe_me' | 'haber_me') => a.lineas.reduce((t, l) => t + n(l[k]), 0);
  if (a.moneda === 'USD') {
    return { lineas: a.lineas.map(l => ({ d: n(l.debe_me), h: n(l.haber_me) })), d: r2(suma('debe_me')), h: r2(suma('haber_me')), referencia: false, tc: n(a.tipo_cambio) || null };
  }
  const tc = ventaDe(a.fecha, dias);
  if (!tc) return { lineas: a.lineas.map(() => ({ d: 0, h: 0 })), d: 0, h: 0, referencia: true, tc: null };
  // El total se convierte entero: sumar líneas ya redondeadas dejaría céntimos de diferencia entre Debe y Haber
  return { lineas: a.lineas.map(l => ({ d: r2(n(l.debe) / tc), h: r2(n(l.haber) / tc) })), d: r2(suma('debe') / tc), h: r2(suma('haber') / tc), referencia: true, tc };
}

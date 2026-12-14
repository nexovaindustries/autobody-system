export type Moneda = 'PEN' | 'USD';

export const simboloMoneda = (m?: string | null) => (m === 'USD' ? 'US$' : 'S/.');

export const nombreMoneda = (m?: string | null) => (m === 'USD' ? 'Dólares americanos' : 'Soles');

/** Total en soles (para sumar proformas en distintas monedas). */
export const enSoles = (monto: number, moneda?: string | null, tipoCambio?: number | null) =>
  moneda === 'USD' ? monto * (Number(tipoCambio) || 0) : monto;

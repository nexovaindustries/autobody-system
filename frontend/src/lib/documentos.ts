// Tipos de documento de identidad (catálogo 06 de SUNAT)
export const TIPOS_DOC_ID: [string, string][] = [['6', 'RUC'], ['1', 'DNI'], ['4', 'Carnet de extranjería'], ['7', 'Pasaporte'], ['0', 'Otro']];
export const nombreDoc = (t?: string | null) => TIPOS_DOC_ID.find(x => x[0] === t)?.[1] ?? 'Doc.';

/** RUC válido: 11 dígitos, empieza en 10, 15, 16, 17 o 20 y cumple el dígito verificador. */
export function rucValido(ruc: string) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false;
  const f = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const s = f.reduce((a, x, i) => a + x * Number(ruc[i]), 0);
  const d = 11 - (s % 11);
  return (d === 10 ? 0 : d === 11 ? 1 : d) === Number(ruc[10]);
}
export const documentoValido = (tipo: string, doc: string) =>
  tipo === '6' ? rucValido(doc) : tipo === '1' ? /^\d{8}$/.test(doc) : /^[A-Za-z0-9-]{3,15}$/.test(doc);
/** Deja solo lo que admite cada tipo mientras se escribe. */
export const limpiarDoc = (tipo: string, v: string) =>
  tipo === '6' || tipo === '1' ? v.replace(/\D/g, '').slice(0, tipo === '6' ? 11 : 8) : v.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 15);

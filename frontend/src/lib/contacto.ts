// Contacto de la empresa / aseguradora (nombre, cargo, teléfono, correo).
// Se guarda en el campo de texto "contacto" de la proforma y del ingreso como "NOMBRE | CARGO | TELÉFONO | CORREO".
// Un contacto antiguo (texto libre, sin " | ") se lee como solo el nombre.
export interface Contacto { nombre: string; cargo: string; telefono: string; email: string }

export const CONTACTO_VACIO: Contacto = { nombre: '', cargo: '', telefono: '', email: '' };
const SEP = ' | ';

export function leerContacto(texto?: string | null): Contacto {
  const t = String(texto ?? '').trim();
  if (!t) return { ...CONTACTO_VACIO };
  if (!t.includes(SEP.trim())) return { ...CONTACTO_VACIO, nombre: t };
  const [nombre = '', cargo = '', telefono = '', email = ''] = t.split('|').map(s => s.trim());
  return { nombre, cargo, telefono, email };
}

export function guardarContacto(c: Contacto): string | undefined {
  const limpio = (s: string) => s.replace(/\|/g, '/').trim();
  const partes = [limpio(c.nombre).toUpperCase(), limpio(c.cargo).toUpperCase(), limpio(c.telefono), limpio(c.email).toLowerCase()];
  if (!partes.some(Boolean)) return undefined;
  return partes.join(SEP);
}

/** Para mostrar: "NOMBRE (CARGO) · 999 999 999 · correo@empresa.pe" */
export function contactoTexto(texto?: string | null): string {
  const c = leerContacto(texto);
  return [c.nombre + (c.cargo ? ` (${c.cargo})` : ''), c.telefono, c.email].filter(s => s && s.trim()).join(' · ');
}

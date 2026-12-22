// Contactos de la empresa / aseguradora (nombre, cargo, teléfono, correo). Puede haber varios.
// Se guardan en el campo de texto "contacto" de la proforma y del ingreso como JSON: [{"nombre":…,"cargo":…,…}, …].
// Formatos anteriores que se siguen leyendo: "NOMBRE | CARGO | TELÉFONO | CORREO" y texto libre (solo el nombre).
export interface Contacto { nombre: string; cargo: string; telefono: string; email: string }

export const CONTACTO_VACIO: Contacto = { nombre: '', cargo: '', telefono: '', email: '' };
const nuevo = (c: Partial<Contacto> = {}): Contacto => ({ ...CONTACTO_VACIO, ...c });
const tieneDatos = (c: Contacto) => [c.nombre, c.cargo, c.telefono, c.email].some(s => s && s.trim());

export function leerContactos(texto?: string | null): Contacto[] {
  const t = String(texto ?? '').trim();
  if (!t) return [];
  if (t.startsWith('[')) {
    try {
      const arr = JSON.parse(t);
      if (Array.isArray(arr)) return arr.map((c: any) => nuevo({
        nombre: String(c?.nombre ?? ''), cargo: String(c?.cargo ?? ''), telefono: String(c?.telefono ?? ''), email: String(c?.email ?? ''),
      })).filter(tieneDatos);
    } catch { /* no era JSON: se lee como texto */ }
  }
  if (t.includes('|')) {
    const [nombre = '', cargo = '', telefono = '', email = ''] = t.split('|').map(s => s.trim());
    return [nuevo({ nombre, cargo, telefono, email })];
  }
  return [nuevo({ nombre: t })];
}

export function guardarContactos(lista: Contacto[]): string | undefined {
  const limpios = lista.map(c => ({
    nombre: c.nombre.trim().toUpperCase(), cargo: c.cargo.trim().toUpperCase(), telefono: c.telefono.trim(), email: c.email.trim().toLowerCase(),
  })).filter(tieneDatos);
  return limpios.length ? JSON.stringify(limpios) : undefined;
}

/** Una línea por contacto: "NOMBRE (CARGO) · 999 999 999 · correo@empresa.pe" */
export function contactosTexto(texto?: string | null): string[] {
  return leerContactos(texto).map(c => [c.nombre + (c.cargo ? ` (${c.cargo})` : ''), c.telefono, c.email].filter(s => s && s.trim()).join(' · '));
}

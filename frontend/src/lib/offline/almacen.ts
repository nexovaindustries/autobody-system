/** Almacén local cifrado (IndexedDB + AES-GCM).
 *  La clave se genera en el equipo y no se puede exportar: copiar los archivos del navegador no basta para leerlos.
 *  No protege si alguien usa el equipo desbloqueado con la sesión abierta. */
export type Tienda = 'cola' | 'lecturas' | 'paquete';
export interface Cifrado { iv: Uint8Array<ArrayBuffer>; datos: ArrayBuffer }

let abierta: Promise<IDBDatabase> | null = null;
function abrir(): Promise<IDBDatabase> {
  if (!abierta) {
    abierta = new Promise<IDBDatabase>((ok, mal) => {
      const r = indexedDB.open('autobody-sin-internet', 1);
      r.onupgradeneeded = () => {
        for (const t of ['llaves', 'cola', 'lecturas', 'paquete']) if (!r.result.objectStoreNames.contains(t)) r.result.createObjectStore(t);
      };
      r.onsuccess = () => { r.result.onclose = () => { abierta = null; }; ok(r.result); };
      r.onerror = () => mal(r.error);
    });
    abierta.catch(() => { abierta = null; });
  }
  return abierta;
}

type Almacen = Tienda | 'llaves';
async function pedir<T>(tienda: Almacen, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const bd = await abrir();
  return new Promise<T>((ok, mal) => {
    // 'strict': la promesa se cumple cuando ya está escrito en disco (resiste un corte de luz)
    const tx = bd.transaction(tienda, modo, { durability: modo === 'readwrite' ? 'strict' : 'default' });
    const r = f(tx.objectStore(tienda));
    tx.oncomplete = () => ok(r.result as T);
    tx.onerror = tx.onabort = () => mal(tx.error ?? r.error);
  });
}

/** Hay navegadores en modo privado sin almacén: ahí se trabaja en memoria, y solo con internet. */
const memoria = new Map<string, unknown>();
export const hayDisco = () => abrir().then(() => true, () => false);

export const leer = async <T>(t: Almacen, clave: string): Promise<T | undefined> =>
  (await hayDisco()) ? pedir<T | undefined>(t, 'readonly', s => s.get(clave)) : memoria.get(`${t}|${clave}`) as T | undefined;
export const guardar = async (t: Almacen, clave: string, valor: unknown): Promise<void> => {
  if (await hayDisco()) await pedir(t, 'readwrite', s => s.put(valor, clave)); else memoria.set(`${t}|${clave}`, valor);
};
export const borrar = async (t: Almacen, clave: string): Promise<void> => {
  if (await hayDisco()) await pedir(t, 'readwrite', s => s.delete(clave)); else memoria.delete(`${t}|${clave}`);
};
const deMemoria = (t: Almacen) => [...memoria.keys()].filter(k => k.startsWith(`${t}|`));
export const vaciar = async (t: Almacen): Promise<void> => {
  if (await hayDisco()) await pedir(t, 'readwrite', s => s.clear()); else deMemoria(t).forEach(k => memoria.delete(k));
};
export const todos = async <T>(t: Almacen): Promise<T[]> =>
  (await hayDisco()) ? pedir<T[]>(t, 'readonly', s => s.getAll()) : deMemoria(t).map(k => memoria.get(k) as T);
/** Claves con su antigüedad (campo t), para borrar lo vencido sin descifrar nada. */
export async function edades(t: Tienda): Promise<{ clave: string; t: number }[]> {
  if (!(await hayDisco())) return [];
  const bd = await abrir();
  return new Promise((ok, mal) => {
    const filas: { clave: string; t: number }[] = [];
    const c = bd.transaction(t).objectStore(t).openCursor();
    c.onsuccess = () => { if (!c.result) return ok(filas); filas.push({ clave: String(c.result.key), t: c.result.value.t }); c.result.continue(); };
    c.onerror = () => mal(c.error);
  });
}

let llave: Promise<CryptoKey> | null = null;
function obtenerLlave(): Promise<CryptoKey> {
  if (!llave) {
    llave = (async () => {
      const previa = await leer<CryptoKey>('llaves', 'datos');
      if (previa) return previa;
      const nueva = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      // Si otra pestaña la creó a la vez, add falla y se usa la que quedó
      if (!(await hayDisco())) return nueva;
      try { await pedir('llaves', 'readwrite', s => s.add(nueva, 'datos')); return nueva; } catch (e) {
        const otra = await leer<CryptoKey>('llaves', 'datos');
        if (!otra) throw e;
        return otra;
      }
    })();
    llave.catch(() => { llave = null; });
  }
  return llave;
}
export async function cifrar(datos: ArrayBuffer): Promise<Cifrado> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, datos: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await obtenerLlave(), datos) };
}
export const descifrar = async (c: Cifrado) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: c.iv }, await obtenerLlave(), c.datos);
export const cifrarJson = (v: unknown) => cifrar(new TextEncoder().encode(JSON.stringify(v)).buffer as ArrayBuffer);
export const descifrarJson = async <T>(c: Cifrado): Promise<T> => JSON.parse(new TextDecoder().decode(await descifrar(c)));

import { createClient } from '@supabase/supabase-js';
import { fetchConRespaldo, enLinea, marcarRed } from './offline/red';

export const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL || 'https://fycpisrqndcphhnribzo.supabase.co';
export const getAnonKey = () => {
  return (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || localStorage.getItem('SUPABASE_ANON_KEY') || 'placeholder-anon-key-please-configure';
};

export const supabase = createClient(supabaseUrl, getAnonKey(), { global: { fetch: fetchConRespaldo }, db: { retry: false } });

/** Sesión guardada en el equipo, sin renovarla. */
const CLAVE_SESION = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const sesionGuardada = () => {
  try { const s = JSON.parse(localStorage.getItem(CLAVE_SESION) ?? 'null'); return s?.user?.id ? s : null; } catch { return null; }
};
export const olvidarSesionGuardada = () => { try { localStorage.removeItem(CLAVE_SESION); } catch { /* */ } };

// Sin internet no se puede renovar la sesión (vence cada hora) y Supabase la daría por perdida tras esperar 30 s.
// Se usa la guardada solo para seguir mostrando la app: la base igual exige una sesión válida al sincronizar.
const original = supabase.auth.getSession.bind(supabase.auth);
supabase.auth.getSession = (async () => {
  const s = sesionGuardada();
  if (!s) return original();
  if (!enLinea()) return { data: { session: s }, error: null };
  const r = await Promise.race([original(), new Promise<null>(f => setTimeout(() => f(null), 8000))]);
  if (r?.data.session) return r;
  if (r && !r.error) return r;                       // sesión cerrada de verdad
  if (r?.error && !/fetch|sin internet|network/i.test(r.error.message)) return r;   // el servidor la rechazó
  marcarRed(false);
  return { data: { session: s }, error: null };
}) as typeof supabase.auth.getSession;

// Function to refresh the client instance if a new key is saved in localStorage
export const refreshSupabaseClient = () => {
  (supabase as any).supabaseUrl = supabaseUrl;
  (supabase as any).supabaseKey = getAnonKey();
  // We can just recreate it or reload the window for simplicity, but let's re-export a dynamic helper or simply trigger a window reload after saving.
};

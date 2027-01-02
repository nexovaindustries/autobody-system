import { enLinea } from '@/lib/offline/red';

/** Cada módulo se descarga al abrirlo (la app carga rápido en la tablet) y el resto se prepara en los ratos libres. */
export const pantallas = {
  dashboard: () => import('@/pages/DashboardPage'),
  cotizaciones: () => import('@/pages/QuotationsPage'),
  ordenes: () => import('@/pages/OrdersPage'),
  recepcion: () => import('@/pages/RecepcionPage'),
  clientes: () => import('@/pages/ClientesPage'),
  caja: () => import('@/pages/CajaPage'),
  comprobantes: () => import('@/pages/ComprobantesPage'),
  compras: () => import('@/pages/ComprasPage'),
  almacen: () => import('@/pages/AlmacenPage'),
  proveedores: () => import('@/pages/ProveedoresPage'),
  contabilidad: () => import('@/pages/ContabilidadPage'),
  personal: () => import('@/pages/PersonalPage'),
  guardiania: () => import('@/pages/GuardianiaPage'),
  postventa: () => import('@/pages/PostventaPage'),
  baremo: () => import('@/pages/BaremoPage'),
  configuracion: () => import('@/pages/ConfiguracionPage'),
  usuarios: () => import('@/pages/UsersPage'),
};

let preparando = false;
/** Una descarga anticipada que falla no debe recargar la app: se intenta de nuevo al abrir la pantalla. */
export const preparandoPantallas = () => preparando;

const rato = () => new Promise<void>(f => {
  const w = window as any;
  if (w.requestIdleCallback) w.requestIdleCallback(() => f(), { timeout: 3000 }); else setTimeout(f, 250);
});

/** Deja listas las demás pantallas, de una en una, para que abran al instante. */
export function prepararPantallas() {
  let seguir = true;
  const t = setTimeout(async () => {
    for (const cargar of Object.values(pantallas)) {
      await rato();
      if (!seguir || !enLinea()) return;
      preparando = true;
      try { await cargar(); } catch { return; } finally { preparando = false; }
    }
  }, 2500);
  return () => { seguir = false; clearTimeout(t); };
}

import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, FileText, ClipboardList, Users, LogOut, Wrench, Timer, CarFront, Wallet, Receipt, ShoppingCart,
  BookOpen, ParkingSquare, Smile, Contact, Settings, MoreHorizontal, X, Warehouse, Building2, UserRound,
} from 'lucide-react';
import { useCola } from '@/lib/offline/cola';
import { enLinea } from '@/lib/offline/red';
import { useAuthStore } from '@/stores/authStore';
import { motion } from 'motion/react';
import clsx from 'clsx';

type Item = { to: string; icon: React.ElementType; label: string; roles?: string[] };

// Sin "roles": todo el personal. Con "roles": esos roles y el ADMIN.
export const GRUPOS: { titulo: string; items: Item[] }[] = [
  {
    titulo: 'Operación', items: [
      { to: '/app/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/app/recepcion', icon: CarFront, label: 'Recepción' },
      { to: '/app/cotizaciones', icon: FileText, label: 'Proformas' },
      { to: '/app/ordenes', icon: ClipboardList, label: 'Órdenes' },
      { to: '/app/almacen', icon: Warehouse, label: 'Almacén', roles: ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO', 'GERENCIA'] },
      { to: '/app/guardiania', icon: ParkingSquare, label: 'Guardianía' },
      { to: '/app/postventa', icon: Smile, label: 'Post-venta' },
    ],
  },
  {
    titulo: 'Finanzas', items: [
      { to: '/app/caja', icon: Wallet, label: 'Caja', roles: ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'GERENCIA'] },
      { to: '/app/comprobantes', icon: Receipt, label: 'Comprobantes', roles: ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'GERENCIA'] },
      { to: '/app/compras', icon: ShoppingCart, label: 'Compras', roles: ['CONTABILIDAD', 'VENTAS', 'GERENCIA'] },
      { to: '/app/clientes', icon: UserRound, label: 'Clientes', roles: ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'GERENCIA'] },
      { to: '/app/proveedores', icon: Building2, label: 'Proveedores', roles: ['CONTABILIDAD', 'VENTAS', 'GERENCIA'] },
      { to: '/app/contabilidad', icon: BookOpen, label: 'Contabilidad', roles: ['CONTABILIDAD', 'GERENCIA'] },
    ],
  },
  {
    titulo: 'Administración', items: [
      { to: '/app/personal', icon: Contact, label: 'Personal', roles: ['GERENCIA', 'CONTABILIDAD'] },
      { to: '/app/baremo', icon: Timer, label: 'Baremo HH', roles: ['GERENCIA'] },
      // Todos entran: cada uno ve al menos "Mi cuenta" (cambiar su clave)
      { to: '/app/configuracion', icon: Settings, label: 'Configuración' },
      { to: '/app/usuarios', icon: Users, label: 'Usuarios', roles: [] },
    ],
  },
];

const visible = (item: Item, rol?: string) => !item.roles || rol === 'ADMIN' || (!!rol && item.roles.includes(rol));
const confirmarSalida = () => {
  const n = useCola.getState().pendientes.length;
  if (n) return window.confirm(`Tienes ${n} registro(s) sin enviar. Se quedan guardados en este equipo y se enviarán cuando vuelvas a entrar con tu usuario. ¿Cerrar sesión?`);
  return enLinea() || window.confirm('No hay internet. Si cierras sesión no podrás volver a entrar hasta que haya conexión. ¿Cerrar sesión?');
};
const itemsVisibles = (rol?: string) => GRUPOS.flatMap(g => g.items).filter(i => visible(i, rol));

export default function Sidebar() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  return (
    <aside className="hidden md:flex w-16 lg:w-56 bg-surface-900 border-r border-surface-800 flex-col h-[100dvh] sticky top-0 pt-[env(safe-area-inset-top)]">
      <div className="p-4 border-b border-surface-800">
        <div className="flex items-center gap-2">
          <div className="lg:hidden w-8 h-8 bg-brand-500 rounded-lg flex items-center justify-center flex-shrink-0">
            <Wrench size={16} className="text-white" />
          </div>
          <div className="hidden lg:block overflow-hidden">
            <img src="logo-autobody.png" alt="Auto Body" className="h-10 w-auto" />
            <p className="text-[10px] text-slate-500 leading-tight mt-1">ERP del taller</p>
          </div>
        </div>
      </div>
      <nav className="flex-1 p-2 flex flex-col gap-0.5 overflow-y-auto">
        {GRUPOS.map(g => {
          const items = g.items.filter(i => visible(i, user?.role));
          if (!items.length) return null;
          return (
            <div key={g.titulo} className="mb-2">
              <p className="hidden lg:block px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">{g.titulo}</p>
              {items.map(item => (
                <NavLink key={item.to} to={item.to} title={item.label}
                  className={({ isActive }) => clsx('relative flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors min-h-[42px]',
                    isActive ? 'text-brand-600' : 'text-slate-500 hover:text-brand-700 hover:bg-surface-800')}>
                  {({ isActive }) => (
                    <>
                      {/* El resaltado se desliza de un módulo al otro */}
                      {isActive && <motion.span layoutId="menu-activo" className="absolute inset-0 rounded-lg bg-brand-500/15 border border-brand-500/20"
                        transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                      <item.icon size={18} className="relative flex-shrink-0" />
                      <span className="relative hidden lg:block text-sm font-medium">{item.label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="p-2 border-t border-surface-800">
        <div className="px-3 py-2 hidden lg:block">
          <p className="text-xs font-semibold text-slate-800 truncate">{user?.name}</p>
          <p className="text-[10px] text-slate-500">{user?.role}</p>
        </div>
        <button onClick={() => { if (confirmarSalida()) { logout(); navigate('/login'); } }}
          className="flex items-center gap-3 w-full px-3 py-3 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-500/10 transition-all min-h-[44px]">
          <LogOut size={18} className="flex-shrink-0" />
          <span className="hidden lg:block text-sm">Cerrar sesión</span>
        </button>
      </div>
    </aside>
  );
}

/** Celular: barra superior con logo, usuario y salir. */
export function MobileHeader() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  return (
    <header className="md:hidden sticky top-0 z-30 bg-surface-900/95 backdrop-blur border-b border-surface-800 pt-[env(safe-area-inset-top)]">
      <div className="flex items-center justify-between px-4 h-14">
        <div className="flex items-center gap-2">
          <img src="logo-autobody.png" alt="Auto Body" className="h-9 w-auto" />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 max-w-[120px] truncate">{user?.name}</span>
          <button onClick={() => { if (confirmarSalida()) { logout(); navigate('/login'); } }} className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-500 active:bg-red-500/10" aria-label="Cerrar sesión"><LogOut size={18} /></button>
        </div>
      </div>
    </header>
  );
}

/** Celular: 4 pestañas principales + "Más" con el resto de módulos. */
export function BottomNav() {
  const { user } = useAuthStore();
  const [mas, setMas] = useState(false);
  const items = itemsVisibles(user?.role);
  const principales = items.slice(0, 4);
  const resto = items.slice(4);
  const tab = (item: Item, onClick?: () => void) => (
    <NavLink key={item.to} to={item.to} onClick={onClick}
      className={({ isActive }) => clsx('flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[10px] font-medium', isActive ? 'text-brand-600' : 'text-slate-500')}>
      {({ isActive }) => (<><span className={clsx('w-12 h-7 rounded-full flex items-center justify-center', isActive && 'bg-brand-500/15')}><item.icon size={19} /></span>{item.label}</>)}
    </NavLink>
  );
  return (
    <>
      {mas && (
        <div className="md:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setMas(false)}>
          <div className="absolute bottom-0 inset-x-0 bg-white rounded-t-2xl p-4 pb-[calc(5rem+env(safe-area-inset-bottom))]" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3"><p className="font-bold text-slate-800">Más módulos</p>
              <button className="w-9 h-9 flex items-center justify-center" onClick={() => setMas(false)} aria-label="Cerrar"><X size={18} /></button></div>
            <div className="grid grid-cols-3 gap-2">
              {resto.map(item => (
                <NavLink key={item.to} to={item.to} onClick={() => setMas(false)}
                  className={({ isActive }) => clsx('flex flex-col items-center gap-1 rounded-xl border p-3 text-xs font-medium min-h-[72px]', isActive ? 'border-brand-500 bg-brand-500/10 text-brand-700' : 'border-surface-700 text-slate-600')}>
                  <item.icon size={20} />{item.label}
                </NavLink>
              ))}
            </div>
          </div>
        </div>
      )}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-surface-900/95 backdrop-blur border-t border-surface-800 pb-[env(safe-area-inset-bottom)]">
        <div className="flex">
          {principales.map(i => tab(i))}
          {resto.length > 0 && (
            <button type="button" onClick={() => setMas(v => !v)} className={clsx('flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[10px] font-medium', mas ? 'text-brand-600' : 'text-slate-500')}>
              <span className={clsx('w-12 h-7 rounded-full flex items-center justify-center', mas && 'bg-brand-500/15')}><MoreHorizontal size={19} /></span>Más
            </button>
          )}
        </div>
      </nav>
    </>
  );
}

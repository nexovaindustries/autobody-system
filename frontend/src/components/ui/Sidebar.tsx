import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LayoutDashboard, FileText, ClipboardList, Users, LogOut, Wrench, Timer } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import clsx from 'clsx';

const NAV_ITEMS = [
  { to: '/app/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/app/cotizaciones', icon: FileText, label: 'Proformas' },
  { to: '/app/ordenes', icon: ClipboardList, label: 'Órdenes' },
  { to: '/app/baremo', icon: Timer, label: 'Baremo HH', roles: ['GERENCIA'] },
  { to: '/app/usuarios', icon: Users, label: 'Usuarios', roles: [] },
] as { to: string; icon: React.ElementType; label: string; roles?: string[] }[];

// Sin "roles": lo ve todo el personal. Con "roles": esos roles y el ADMIN.
const visible = (item: { roles?: string[] }, rol?: string) =>
  !item.roles || rol === 'ADMIN' || (!!rol && item.roles.includes(rol));

export default function Sidebar() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <aside className="hidden md:flex w-16 lg:w-56 bg-surface-900 border-r border-surface-800 flex-col h-[100dvh] sticky top-0 pt-[env(safe-area-inset-top)]">
      {/* Logo */}
      <div className="p-4 border-b border-surface-800">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-brand-500 rounded-lg flex items-center justify-center flex-shrink-0">
            <Wrench size={16} className="text-white" />
          </div>
          <div className="hidden lg:block overflow-hidden">
            <p className="font-black text-sm leading-tight">
              <span className="text-slate-800">AUTO</span>
              <span className="text-brand-500">BODY</span>
            </p>
            <p className="text-[10px] text-slate-500 leading-tight">Sistema de Gestión</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 p-2 flex flex-col gap-1">
        {NAV_ITEMS.filter(item => visible(item, user?.role)).map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => clsx(
              'flex items-center gap-3 px-3 py-3 rounded-lg transition-all min-h-[44px]',
              isActive
                ? 'bg-brand-500/15 text-brand-600 border border-brand-500/20'
                : 'text-slate-500 hover:text-brand-700 hover:bg-surface-800'
            )}
          >
            <item.icon size={18} className="flex-shrink-0" />
            <span className="hidden lg:block text-sm font-medium">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      {/* User */}
      <div className="p-2 border-t border-surface-800">
        <div className="px-3 py-2 hidden lg:block">
          <p className="text-xs font-semibold text-slate-800 truncate">{user?.name}</p>
          <p className="text-[10px] text-slate-500">{user?.role}</p>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-3 w-full px-3 py-3 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-500/10 transition-all min-h-[44px]"
        >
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
          <div className="w-8 h-8 bg-brand-500 rounded-lg flex items-center justify-center">
            <Wrench size={16} className="text-white" />
          </div>
          <p className="font-black text-sm">
            <span className="text-slate-800">AUTO</span><span className="text-brand-500">BODY</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 max-w-[120px] truncate">{user?.name}</span>
          <button
            onClick={() => { logout(); navigate('/login'); }}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-500 active:bg-red-500/10"
            aria-label="Cerrar sesión"
          >
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}

/** Celular: pestañas fijas abajo. */
export function BottomNav() {
  const { user } = useAuthStore();
  const items = NAV_ITEMS.filter(item => visible(item, user?.role));
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-900/95 backdrop-blur border-t border-surface-800 pb-[env(safe-area-inset-bottom)]">
      <div className="flex">
        {items.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => clsx(
              'flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[10px] font-medium',
              isActive ? 'text-brand-600' : 'text-slate-500'
            )}
          >
            {({ isActive }) => (
              <>
                <span className={clsx('w-12 h-7 rounded-full flex items-center justify-center', isActive && 'bg-brand-500/15')}>
                  <item.icon size={19} />
                </span>
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

import React, { useEffect, useState } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { supabase } from '@/lib/supabase';
import Sidebar from '@/components/ui/Sidebar';

export default function AppLayout() {
  const { isAuthenticated, user, setUser, logout } = useAuthStore();
  const [verificando, setVerificando] = useState(true);

  // La sesión real es la de Supabase Auth: si no hay (expiró, se cerró, o quedó
  // un token del sistema anterior), se vuelve al login. Si hay, se carga el perfil.
  useEffect(() => {
    let activo = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user?.id;
      if (!uid) {
        if (activo) { logout(); setVerificando(false); }
        return;
      }
      if (!user) {
        const { data: perfil } = await supabase
          .from('users')
          .select('id, name, email, role, active')
          .eq('id', uid)
          .maybeSingle();
        if (!perfil || !perfil.active) {
          if (activo) { logout(); setVerificando(false); }
          return;
        }
        if (activo) setUser({ id: perfil.id, name: perfil.name, email: perfil.email, role: perfil.role } as any);
      }
      if (activo) setVerificando(false);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT') logout();
    });
    return () => { activo = false; sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (verificando) {
    return <div className="h-screen flex items-center justify-center text-slate-500 text-sm">Cargando…</div>;
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}

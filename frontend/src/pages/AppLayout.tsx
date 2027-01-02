import React, { useEffect, useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import MiCuenta from '@/components/cuenta/MiCuenta';
import { motion } from 'motion/react';
import { KeyRound } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { supabase } from '@/lib/supabase';
import Sidebar, { MobileHeader, BottomNav } from '@/components/ui/Sidebar';
import { BannerConexion, useVigilante } from '@/components/ui/SinInternet';
import { BannerVersion, ZonaActualizable } from '@/components/ui/Actualizar';
import { prepararPantallas } from '@/lib/pantallas';
import { fijarUsuario, enLinea } from '@/lib/offline/red';

export default function AppLayout() {
  const { isAuthenticated, user, setUser, logout } = useAuthStore();
  const [verificando, setVerificando] = useState(true);
  const [sinDatos, setSinDatos] = useState(false);
  const location = useLocation();
  useVigilante();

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
      fijarUsuario(uid);
      if (!user) {
        const { data: perfil, error } = await supabase
          .from('users')
          .select('id, name, email, role, active, dni, clave_inicial')
          .eq('id', uid)
          .maybeSingle();
        // Falla la conexión y no hay copia del perfil: no es motivo para cerrar la sesión
        if (error && !enLinea()) { if (activo) { setSinDatos(true); setVerificando(false); } return; }
        if (!perfil || !perfil.active) {
          if (activo) { logout(); setVerificando(false); }
          return;
        }
        if (activo) setUser({ id: perfil.id, name: perfil.name, email: perfil.email, role: perfil.role, dni: perfil.dni, clave_inicial: perfil.clave_inicial } as any);
      }
      if (activo) setVerificando(false);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT') logout(true);
    });
    return () => { activo = false; sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Con la sesión lista, las demás pantallas se preparan para abrir al instante
  useEffect(() => (isAuthenticated && !verificando ? prepararPantallas() : undefined), [isAuthenticated, verificando]);

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (verificando) {
    return <div className="h-[100dvh] flex items-center justify-center text-slate-500 text-sm">Cargando…</div>;
  }

  if (sinDatos) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-lg font-bold text-slate-800">Hace falta internet para continuar</p>
        <p className="text-sm text-slate-600 max-w-md">Este equipo no tiene los datos guardados o pasaron más de 3 días sin conexión. Puedes compartir internet desde tu celular. Los registros sin enviar siguen guardados.</p>
        <button className="btn-primary" onClick={() => window.location.reload()}>Volver a intentar</button>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <MobileHeader />
        <BannerVersion />
        <BannerConexion />
        {/* En celular se deja espacio para la barra de pestañas de abajo */}
        <ZonaActualizable className="flex-1 overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          {user?.clave_inicial ? (
            // Mientras use la clave inicial (cuenta nueva o restablecida) no puede usar el sistema: primero pone una propia
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="p-4 md:p-6 max-w-4xl mx-auto">
              <div className="flex items-start gap-3 mb-5">
                <span className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><KeyRound size={20} /></span>
                <div>
                  <h1 className="text-2xl font-bold text-slate-800">Pon tu propia clave</h1>
                  <p className="text-sm text-slate-500 mt-1">Entraste con la clave inicial del taller. Cámbiala para poder usar el sistema: así nadie más puede entrar con tu DNI.</p>
                </div>
              </div>
              <MiCuenta />
            </motion.div>
          ) : (
            /* Cada pantalla entra con un desplazamiento suave y siempre visible */
            <div key={location.pathname} className="entra">
              <Outlet />
            </div>
          )}
        </ZonaActualizable>
      </div>
      <BottomNav />
    </div>
  );
}

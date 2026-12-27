import { create } from 'zustand';
import { AuthUser } from '@autobody/shared';
import { supabase, olvidarSesionGuardada } from '@/lib/supabase';
import { borrarLecturas, enLinea, fijarUsuario } from '@/lib/offline/red';
import { useCola } from '@/lib/offline/cola';
import { queryClient } from '@/lib/queryClient';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (user: AuthUser, token: string, refreshToken: string) => void;
  setUser: (user: AuthUser) => void;
  /** yaCerrada: Supabase avisó que la sesión terminó; volver a cerrarla repetiría el aviso sin fin. */
  logout: (yaCerrada?: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: localStorage.getItem('token'),
  isAuthenticated: !!localStorage.getItem('token'),

  login: (user, token, refreshToken) => {
    fijarUsuario(user.id);
    localStorage.setItem('token', token);
    localStorage.setItem('refreshToken', refreshToken);
    set({ user, token, isAuthenticated: true });
  },

  setUser: (user) => set({ user }),

  logout: (yaCerrada = false) => {
    // Sin internet no se puede avisar al servidor: se borra la sesión de este equipo
    if (yaCerrada) olvidarSesionGuardada();
    else if (enLinea()) supabase.auth.signOut().then(r => { if (r.error) olvidarSesionGuardada(); }, () => olvidarSesionGuardada());
    else olvidarSesionGuardada();
    // Nada de lo consultado queda en el equipo; lo pendiente de enviar se conserva cifrado
    fijarUsuario(null);
    void borrarLecturas();
    queryClient.clear();
    useCola.setState({ pendientes: [], deOtros: 0, resueltos: {} });
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    set({ user: null, token: null, isAuthenticated: false });
  },
}));

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Eye, EyeOff, Key, Check, AlertCircle, Contact, Lock, ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { InstallButton } from '@/components/ui/Pwa';

const SUAVE = [0.22, 1, 0.36, 1] as const;
const aparecer = (delay: number) => ({
  initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, ease: SUAVE, delay },
});

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Clave pública de Supabase (solo si la app no la trae incluida)
  const [supabaseKey, setSupabaseKey] = useState('');
  const [isKeyConfigured, setIsKeyConfigured] = useState(true);
  const [showConfig, setShowConfig] = useState(false);

  useEffect(() => {
    const key = localStorage.getItem('SUPABASE_ANON_KEY') || '';
    setSupabaseKey(key);
    const hasEnvKey = !!(import.meta as any).env?.VITE_SUPABASE_ANON_KEY;
    setIsKeyConfigured(!!key || hasEnvKey);
  }, []);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseKey.trim()) { toast.error('Ingresa una clave válida'); return; }
    localStorage.setItem('SUPABASE_ANON_KEY', supabaseKey.trim());
    toast.success('Clave guardada. Reiniciando…');
    setTimeout(() => window.location.reload(), 1000);
  };

  const mutation = useMutation({
    mutationFn: () => api.post('/auth/login', { email: usuario, password }).then(r => r.data),
    onSuccess: (data) => {
      const { user, token, refreshToken } = data.data;
      login(user, token, refreshToken);
      const nombre = String(user.name || '').split(' ').slice(-2).join(' ');
      toast.success(`Bienvenido, ${nombre.charAt(0) + nombre.slice(1).toLowerCase()}`);
      navigate(user.clave_inicial ? '/app/configuracion' : '/app/dashboard');
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || 'DNI o clave incorrectos'),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isKeyConfigured) { toast.error('Configura primero la conexión'); setShowConfig(true); return; }
    mutation.mutate();
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-gradient-to-b from-sky-50 via-white to-sky-50 flex items-center justify-center p-4">
      {/* Fondo: luces suaves que se mueven (aurora) */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="aurora-blob w-[42rem] h-[42rem] -top-60 -left-40 bg-sky-300" />
        <div className="aurora-blob w-[34rem] h-[34rem] -bottom-48 -right-32 bg-blue-400" style={{ animationDelay: '-6s' }} />
        <div className="aurora-blob w-[22rem] h-[22rem] top-1/3 left-2/3 bg-emerald-200" style={{ animationDelay: '-12s', opacity: 0.4 }} />
        {/* cuadrícula muy tenue */}
        <div className="absolute inset-0 opacity-[0.35] [background-image:linear-gradient(to_right,rgba(14,155,230,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(14,155,230,0.08)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_75%)]" />
      </div>

      <div className="relative w-full max-w-sm">
        <motion.div className="text-center mb-7" {...aparecer(0)}>
          <div className="flotar inline-block">
            <img src="logo-autobody.png" alt="M & T Auto Body" className="h-24 w-auto mx-auto drop-shadow-[0_10px_25px_rgba(14,155,230,0.25)]" />
          </div>
          <h1 className="sr-only">M &amp; T AUTO BODY S.A.C.</h1>
          <p className="text-slate-500 text-sm mt-3 tracking-wide">Sistema de gestión del taller</p>
        </motion.div>

        {!isKeyConfigured && (
          <motion.div {...aparecer(0.1)} className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 mb-4 text-amber-700 text-xs flex gap-3 items-start">
            <AlertCircle className="shrink-0 mt-0.5" size={16} />
            <div>
              <p className="font-bold mb-1">Falta la conexión con la base de datos</p>
              <button onClick={() => setShowConfig(true)} className="font-bold hover:underline">Configurar ahora →</button>
            </div>
          </motion.div>
        )}

        {showConfig && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="card p-5 mb-4 flex flex-col gap-3 overflow-hidden">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2"><Key size={16} className="text-brand-600" /> Clave pública de Supabase</h3>
            <form onSubmit={handleSaveKey} className="flex gap-2">
              <input type="text" className="input text-xs font-mono py-1.5" placeholder="eyJhbGciOiJIUzI1NiIs…" value={supabaseKey} onChange={e => setSupabaseKey(e.target.value)} required />
              <button type="submit" className="btn-primary py-1.5 px-3 shrink-0" aria-label="Guardar"><Check size={16} /></button>
            </form>
          </motion.div>
        )}

        <motion.form onSubmit={handleSubmit} {...aparecer(0.12)}
          className="borde-vivo rounded-2xl bg-white/80 backdrop-blur-xl shadow-[0_20px_60px_-15px_rgba(14,100,180,0.35)] p-6 flex flex-col gap-4">
          <motion.div {...aparecer(0.22)}>
            <label className="label" htmlFor="usuario">DNI</label>
            <div className="relative">
              <Contact size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="usuario" className="input pl-10 font-mono tracking-wider" inputMode="numeric" autoComplete="username"
                value={usuario} onChange={e => setUsuario(e.target.value.trim())} placeholder="Tu número de DNI" required autoFocus disabled={!isKeyConfigured} />
            </div>
          </motion.div>
          <motion.div {...aparecer(0.3)}>
            <label className="label" htmlFor="clave">Clave</label>
            <div className="relative">
              <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="clave" className="input pl-10 pr-12" type={showPass ? 'text' : 'password'} autoComplete="current-password"
                value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" required disabled={!isKeyConfigured} />
              <button type="button" onClick={() => setShowPass(p => !p)} aria-label={showPass ? 'Ocultar clave' : 'Mostrar clave'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-lg text-slate-500 hover:text-brand-600">
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </motion.div>
          <motion.button {...aparecer(0.38)} whileTap={{ scale: 0.97 }} type="submit" disabled={mutation.isPending || !isKeyConfigured}
            className="btn-primary w-full mt-1 group">
            {mutation.isPending
              ? <><span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" /> Ingresando…</>
              : <>Ingresar <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" /></>}
          </motion.button>
          <motion.p {...aparecer(0.44)} className="text-[11px] text-slate-500 text-center">¿Olvidaste tu clave? Pídele a Gerencia que la restablezca.</motion.p>
        </motion.form>

        <motion.div {...aparecer(0.5)}><InstallButton className="mt-4" /></motion.div>

        <motion.div {...aparecer(0.56)} className="text-center mt-6 flex flex-col gap-2">
          <button onClick={() => setShowConfig(c => !c)} className="text-xs text-slate-400 hover:text-brand-600 transition">
            {showConfig ? 'Ocultar ajustes de conexión' : 'Ajustes de conexión'}
          </button>
          <p className="text-xs text-slate-400">M &amp; T Auto Body S.A.C. · Av. Aviación Km. 6, Cerro Colorado, Arequipa</p>
        </motion.div>
      </div>
    </div>
  );
}

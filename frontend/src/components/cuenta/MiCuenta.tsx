import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { invocarUsuarios } from '@/lib/api';
import { VersionApp } from '@/components/ui/Actualizar';
import { useAuthStore } from '@/stores/authStore';
import { Field, Badge } from '@/components/ui/kit';

/** Datos de la cuenta y cambio de la propia clave. Se usa en Configuración y como pantalla obligatoria
 *  mientras la persona tenga la clave inicial. */
export default function MiCuenta() {
  const user = useAuthStore(s => s.user);
  const setUser = useAuthStore(s => s.setUser);
  const [f, setF] = useState({ actual: '', nueva: '', repetir: '' });
  const [ver, setVer] = useState(false);
  const fuerza = (c: string) => [c.length >= 8, /[A-Z]/.test(c) && /[a-z]/.test(c), /\d/.test(c), /[^A-Za-z0-9]/.test(c) || c.length >= 12].filter(Boolean).length;
  const nivel = fuerza(f.nueva);
  const cambiar = useMutation({
    mutationFn: async () => {
      const { data } = await invocarUsuarios({ action: 'cambiar_clave', actual: f.actual, nueva: f.nueva });
      if (!data?.success) throw new Error(data?.error || 'No se pudo cambiar la clave');
    },
    onSuccess: () => {
      toast.success('Listo: tu clave nueva ya funciona');
      setF({ actual: '', nueva: '', repetir: '' });
      if (user) setUser({ ...user, clave_inicial: false });
    },
    onError: (e: any) => toast.error(e.message),
  });
  const listo = f.actual && f.nueva.length >= 8 && f.nueva === f.repetir && f.nueva !== f.actual;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="card p-5">
        <p className="label">Mi cuenta</p>
        <p className="text-lg font-bold text-slate-800">{user?.name}</p>
        <p className="text-sm text-slate-500">Usuario (DNI): <span className="font-mono font-semibold text-slate-700">{user?.dni ?? user?.email}</span></p>
        <p className="text-sm text-slate-500 mt-1">Rol: <Badge tono="azul">{user?.role}</Badge></p>
        {user?.clave_inicial && <p className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">Todavía usas la clave inicial. Cámbiala ahora: cualquiera que sepa tu DNI podría entrar.</p>}
        <p className="text-xs text-slate-500 mt-4">¿Olvidaste tu clave? Pídele a Gerencia (Claudio Turpo) que la restablezca: volverá a ser la clave inicial y aquí podrás poner una nueva.</p>
      </div>
      <form className="card p-5 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (listo) cambiar.mutate(); }}>
        <p className="label">Cambiar mi clave</p>
        <Field label="Clave actual"><input className="input" type={ver ? 'text' : 'password'} autoComplete="current-password" value={f.actual} onChange={e => setF({ ...f, actual: e.target.value })} /></Field>
        <Field label="Clave nueva (mínimo 8 caracteres)">
          <input className="input" type={ver ? 'text' : 'password'} autoComplete="new-password" value={f.nueva} onChange={e => setF({ ...f, nueva: e.target.value })} />
          <div className="flex gap-1 mt-2" aria-hidden>{[0, 1, 2, 3].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i < nivel ? (nivel <= 1 ? 'bg-red-400' : nivel === 2 ? 'bg-amber-400' : 'bg-green-500') : 'bg-slate-200'}`} />)}</div>
          <span className="text-[11px] text-slate-500">{!f.nueva ? 'Mezcla mayúsculas, minúsculas y números.' : nivel <= 1 ? 'Débil' : nivel === 2 ? 'Aceptable' : 'Fuerte'}</span>
        </Field>
        <Field label="Repite la clave nueva"><input className="input" type={ver ? 'text' : 'password'} autoComplete="new-password" value={f.repetir} onChange={e => setF({ ...f, repetir: e.target.value })} /></Field>
        {f.repetir && f.nueva !== f.repetir && <p className="text-xs text-red-600">Las dos claves nuevas no coinciden</p>}
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={ver} onChange={e => setVer(e.target.checked)} /> Mostrar las claves</label>
        <button className="btn-primary" disabled={!listo || cambiar.isPending}>{cambiar.isPending ? 'Guardando…' : 'Cambiar mi clave'}</button>
      </form>
      <div className="lg:col-span-2"><VersionApp /></div>
    </div>
  );
}


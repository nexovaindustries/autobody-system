import { Cargando } from '@/components/ui/Cargando';
import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus, Search, KeyRound, Shield, UserCheck, Wrench, Briefcase, Calculator, ShoppingBag } from 'lucide-react';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { api, invocarUsuarios } from '@/lib/api';
import { UserRole, ROLE_LABELS } from '@autobody/shared';
import { useAuthStore } from '@/stores/authStore';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { Page, PageHeader, Modal, Field, Badge } from '@/components/ui/kit';

const ROLE_COLORS: Record<string, string> = {
  ADMIN: 'text-red-600 bg-red-500/10 border-red-500/30',
  GERENCIA: 'text-violet-600 bg-violet-500/10 border-violet-500/30',
  CONTABILIDAD: 'text-emerald-600 bg-emerald-500/10 border-emerald-500/30',
  VENTAS: 'text-sky-600 bg-sky-500/10 border-sky-500/30',
  RECEPCIONISTA: 'text-blue-600 bg-blue-500/10 border-blue-500/30',
  TECNICO: 'text-amber-600 bg-amber-500/10 border-amber-500/30',
};
const ROLE_ICONS: Record<string, React.ElementType> = {
  ADMIN: Shield, GERENCIA: Briefcase, CONTABILIDAD: Calculator, VENTAS: ShoppingBag, RECEPCIONISTA: UserCheck, TECNICO: Wrench,
};
// Qué ve cada rol (para elegir con criterio)
const QUE_VE: Record<UserRole, string> = {
  ADMIN: 'Todo el sistema, usuarios y claves',
  GERENCIA: 'Todo lo operativo y financiero, configuración y metas',
  CONTABILIDAD: 'Contabilidad, compras, comprobantes, caja, proveedores y personal',
  VENTAS: 'Proformas, comprobantes, caja, compras y proveedores',
  RECEPCIONISTA: 'Recepción, proformas, órdenes, caja, comprobantes y almacén',
  TECNICO: 'Recepción, proformas, órdenes, producción y almacén',
};

interface User { id: string; name: string; email: string; dni: string | null; role: UserRole; active: boolean; clave_inicial: boolean }

const resultado = async (p: Promise<{ data: any }>) => {
  const { data } = await p;
  if (!data?.success) throw new Error(data?.error || 'No se pudo completar');
  return data.data;
};

function CrearUsuario({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', dni: '', role: 'TECNICO' as UserRole });
  const b = useBorrador('usuario', f, setF);
  const m = useMutation({
    mutationFn: () => resultado(api.post('/users', f)),
    onSuccess: () => { b.limpiar(); toast.success('Usuario creado: entra con su DNI y la clave inicial'); qc.invalidateQueries({ queryKey: ['users'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title="Nuevo usuario" onClose={onClose} ancho="max-w-md">
      <AvisoBorrador b={b} />
      <div className="flex flex-col gap-3">
        <Field label="Apellidos y nombres"><input className="input uppercase" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="DNI (será su usuario)"><input className="input font-mono" inputMode="numeric" maxLength={8} value={f.dni} onChange={e => setF({ ...f, dni: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Rol">
          <select className="select" value={f.role} onChange={e => setF({ ...f, role: e.target.value as UserRole })}>
            {(Object.keys(ROLE_LABELS) as UserRole[]).map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <span className="text-[11px] text-slate-500">{QUE_VE[f.role]}</span>
        </Field>
        <p className="text-xs text-slate-500">Entrará con su DNI y la <b>clave inicial</b> del taller; al entrar, el sistema le obliga a poner una propia.</p>
      </div>
      <div className="flex gap-3 mt-5">
        <button onClick={onClose} className="btn-secondary flex-1">Cancelar</button>
        <button onClick={() => m.mutate()} disabled={m.isPending || !f.name.trim() || f.dni.length !== 8} className="btn-primary flex-1">{m.isPending ? 'Creando…' : 'Crear usuario'}</button>
      </div>
    </Modal>
  );
}

export default function UsersPage() {
  const qc = useQueryClient();
  const yo = useAuthStore(s => s.user);
  const [crear, setCrear] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [restablecer, setRestablecer] = useState<User | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: () => api.get('/users').then(r => r.data) });
  const users: User[] = data?.data ?? [];
  const refrescar = () => qc.invalidateQueries({ queryKey: ['users'] });

  const actualizar = useMutation({
    mutationFn: ({ id, ...cambios }: { id: string; role?: UserRole; active?: boolean }) => resultado(api.patch(`/users/${id}`, cambios)),
    onSuccess: () => { toast.success('Usuario actualizado'); refrescar(); },
    onError: (e: any) => toast.error(e.message),
  });
  const reset = useMutation({
    mutationFn: (u: User) => resultado(invocarUsuarios({ action: 'reset', id: u.id })),
    onSuccess: (_d, u) => { toast.success(`Clave de ${u.name.split(' ').slice(-1)[0]} restablecida a la clave inicial`); setRestablecer(null); refrescar(); },
    onError: (e: any) => toast.error(e.message),
  });

  const filas = useMemo(() => {
    const b = buscar.trim().toUpperCase();
    return users.filter(u => !b || u.name.toUpperCase().includes(b) || (u.dni ?? '').includes(b))
      .sort((a, c) => Number(c.active) - Number(a.active) || a.name.localeCompare(c.name));
  }, [users, buscar]);
  const activos = users.filter(u => u.active).length;
  const pendientes = users.filter(u => u.active && u.clave_inicial).length;

  return (
    <Page>
      <PageHeader title="Usuarios del sistema" subtitle={`${activos} activos · ${pendientes} todavía con la clave inicial`}>
        <button onClick={() => setCrear(true)} className="btn-primary gap-2"><Plus size={16} /> Nuevo usuario</button>
      </PageHeader>
      <div className="relative mb-4 max-w-md">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar por nombre o DNI" />
      </div>
      {isLoading ? <Cargando /> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filas.map((u, i) => {
            const Icon = ROLE_ICONS[u.role] ?? Shield;
            const soyYo = u.id === yo?.id;
            return (
              <motion.div key={u.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: Math.min(i, 15) * 0.025, ease: [0.22, 1, 0.36, 1] }}
                className={clsx('card p-4 flex flex-col gap-3', !u.active && 'opacity-50')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 leading-tight">{u.name}{soyYo && <span className="text-xs text-brand-600 font-normal"> (tú)</span>}</p>
                    <p className="text-sm text-slate-500 font-mono">{u.dni ?? u.email}</p>
                  </div>
                  <span className={clsx('badge border shrink-0', ROLE_COLORS[u.role])}><Icon size={11} />{u.role}</span>
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <select className="select !min-h-[36px] !py-1 text-xs flex-1 min-w-[140px]" value={u.role} disabled={soyYo || actualizar.isPending}
                    onChange={e => actualizar.mutate({ id: u.id, role: e.target.value as UserRole })} aria-label={`Rol de ${u.name}`}>
                    {(Object.keys(ROLE_LABELS) as UserRole[]).map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </select>
                  {u.clave_inicial && u.active && <Badge tono="ambar">Clave inicial</Badge>}
                </div>
                <div className="flex gap-2">
                  <button className="btn-secondary !min-h-[36px] text-xs flex-1 gap-1" disabled={!u.active} onClick={() => setRestablecer(u)}><KeyRound size={14} /> Restablecer clave</button>
                  {!soyYo && (
                    <button onClick={() => actualizar.mutate({ id: u.id, active: !u.active })}
                      className={clsx('text-xs px-3 rounded-lg border min-h-[36px] transition-colors',
                        u.active ? 'border-red-500/30 text-red-600 hover:bg-red-500/10' : 'border-green-500/30 text-green-600 hover:bg-green-500/10')}>
                      {u.active ? 'Desactivar' : 'Activar'}
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      {crear && <CrearUsuario onClose={() => setCrear(false)} />}
      {restablecer && (
        <Modal title="Restablecer clave" onClose={() => setRestablecer(null)} ancho="max-w-md">
          <p className="text-sm text-slate-700">La clave de <b>{restablecer.name}</b> volverá a ser la <b>clave inicial</b> del taller.
            Al entrar, el sistema le obligará a poner una nueva antes de usar cualquier módulo.</p>
          <div className="flex gap-3 mt-5">
            <button onClick={() => setRestablecer(null)} className="btn-secondary flex-1">Cancelar</button>
            <button onClick={() => reset.mutate(restablecer)} disabled={reset.isPending} className="btn-primary flex-1">{reset.isPending ? 'Restableciendo…' : 'Restablecer'}</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}

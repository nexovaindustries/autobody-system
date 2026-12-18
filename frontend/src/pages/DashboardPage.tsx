import React, { Suspense, lazy, useState } from 'react';
import Dashboard from '@/components/admin/Dashboard';
import { Tabs } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

// Los gráficos gerenciales se descargan solo al abrir su pestaña
const Finanzas = lazy(() => import('@/components/dashboard/Gerencial').then(m => ({ default: m.Finanzas })));
const Personal = lazy(() => import('@/components/dashboard/Gerencial').then(m => ({ default: m.Personal })));

export default function DashboardPage() {
  const rol = useAuthStore(s => s.user?.role);
  const gerencial = puede(rol, ['GERENCIA', 'CONTABILIDAD']);
  const [tab, setTab] = useState<'operacion' | 'finanzas' | 'personal'>('operacion');
  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-slate-800">Dashboard</h1>
        <p className="text-slate-500 text-sm mt-1">{gerencial ? 'Operación del taller, finanzas con metas y KPIs del personal' : 'Resumen operativo del taller'}</p>
      </div>
      {gerencial && <Tabs value={tab} onChange={setTab} opciones={[{ id: 'operacion', label: 'Operación' }, { id: 'finanzas', label: 'Finanzas y metas' }, { id: 'personal', label: 'Personal (KPI)' }]} />}
      <Suspense fallback={<div className="card h-40 animate-pulse bg-surface-800" />}>
        {tab === 'operacion' || !gerencial ? <Dashboard /> : tab === 'finanzas' ? <Finanzas /> : <Personal />}
      </Suspense>
    </div>
  );
}

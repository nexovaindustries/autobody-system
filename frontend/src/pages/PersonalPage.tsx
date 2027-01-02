import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Page, PageHeader, Modal, Tabla, Badge, Field, Tabs } from '@/components/ui/kit';
import { rpc } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const AREAS = [['PLANTA', 'Planta'], ['ADMINISTRATIVO', 'Administrativo'], ['VENTAS', 'Ventas']];

/** Gerencia edita toda la ficha. Contabilidad agrega personal (sin sueldo) y cambia de área. */
function Editar({ emp, gerencia, onClose }: { emp: any | null; gerencia: boolean; onClose: () => void }) {
  const soloArea = !gerencia && !!emp;
  const qc = useQueryClient();
  const [f, setF] = useState({ nombres: emp?.nombres ?? '', dni: emp?.dni ?? '', cargo: emp?.cargo ?? '', area: emp?.area ?? 'PLANTA',
    fecha_ingreso: emp?.fecha_ingreso ?? '', sueldo: emp?.sueldo ?? '', telefono: emp?.telefono ?? '', activo: emp?.activo ?? true });
  const b = useBorrador(emp ? `personal-${emp.id}` : 'personal', f, setF);
  const m = useMutation({
    mutationFn: async () => {
      if (soloArea) { await rpc('empleado_cambiar_area', { p_id: emp.id, p_area: f.area }); return; }
      const datos = { ...f, dni: f.dni || null, fecha_ingreso: f.fecha_ingreso || null, sueldo: !gerencia || f.sueldo === '' ? null : Number(f.sueldo), telefono: f.telefono || null };
      const { error } = emp ? await supabase.from('employees').update(datos).eq('id', emp.id) : await supabase.from('employees').insert(datos);
      if (error) throw error;
    },
    onSuccess: () => { b.limpiar(); toast.success(soloArea ? 'Área cambiada' : 'Guardado'); qc.invalidateQueries({ queryKey: ['personal'] }); onClose(); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Modal title={soloArea ? 'Cambiar de área' : emp ? 'Editar trabajador' : 'Nuevo trabajador'} onClose={onClose}>
      <AvisoBorrador b={b} />
      {soloArea ? (
        <div className="grid gap-3">
          <p className="text-sm text-slate-600"><b>{emp.nombres}</b> · {emp.cargo}</p>
          <Field label="Área"><select className="select" value={f.area} onChange={e => setF({ ...f, area: e.target.value })}>{AREAS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <p className="text-xs text-slate-500">El resto de la ficha (sueldo, cargo, estado) lo cambia Gerencia.</p>
        </div>
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Apellidos y nombres" className="sm:col-span-2"><input className="input" value={f.nombres} onChange={e => setF({ ...f, nombres: e.target.value.toUpperCase() })} /></Field>
        <Field label="DNI"><input className="input" inputMode="numeric" maxLength={8} value={f.dni} onChange={e => setF({ ...f, dni: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Área"><select className="select" value={f.area} onChange={e => setF({ ...f, area: e.target.value })}>{AREAS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Cargo"><input className="input" value={f.cargo} onChange={e => setF({ ...f, cargo: e.target.value.toUpperCase() })} placeholder="PINTOR, ARMADOR, MECATRÓNICO…" /></Field>
        <Field label="Fecha de ingreso"><input className="input" type="date" value={f.fecha_ingreso} onChange={e => setF({ ...f, fecha_ingreso: e.target.value })} /></Field>
        {gerencia && <Field label="Sueldo (S/.)"><input className="input" type="number" step="any" value={f.sueldo} onChange={e => setF({ ...f, sueldo: e.target.value })} /></Field>}
        <Field label="Celular"><input className="input" inputMode="tel" value={f.telefono} onChange={e => setF({ ...f, telefono: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={f.activo} onChange={e => setF({ ...f, activo: e.target.checked })} /> Activo</label>
      </div>
      )}
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={!f.nombres || !f.cargo || m.isPending} onClick={() => m.mutate()}>Guardar</button>
      </div>
    </Modal>
  );
}

export default function PersonalPage() {
  const [area, setArea] = useState('PLANTA');
  const [editar, setEditar] = useState<any | undefined>(undefined);
  const rol = useAuthStore(s => s.user?.role);
  const gerencia = puede(rol, ['GERENCIA']);
  const { data: filas = [], isLoading } = useQuery({ queryKey: ['personal'], queryFn: async () => (await supabase.from('employees').select('*').order('nombres')).data ?? [] });
  const lista = (filas as any[]).filter(f => f.area === area);
  const planilla = lista.filter(f => f.activo).reduce((a, f) => a + Number(f.sueldo || 0), 0);
  return (
    <Page>
      <PageHeader title="Personal" subtitle={`${(filas as any[]).filter(f => f.activo).length} trabajadores activos${gerencia ? ` · planilla del área S/. ${planilla.toLocaleString('es-PE', { minimumFractionDigits: 2 })}` : ''}`}>
        {puede(rol, ['GERENCIA', 'CONTABILIDAD']) && <button className="btn-primary gap-2" onClick={() => setEditar(null)}><Plus size={16} /> Nuevo</button>}
      </PageHeader>
      <Tabs value={area} onChange={setArea} opciones={AREAS.map(([id, label]) => ({ id, label }))} />
      <Tabla cargando={isLoading} filas={lista} clave={(f: any) => f.id} vacio="Sin personal en esta área" onFila={puede(rol, ['GERENCIA', 'CONTABILIDAD']) ? (f: any) => setEditar(f) : undefined}
        columnas={[
          { titulo: 'Trabajador', celda: (f: any) => <span className="font-semibold text-sm">{f.nombres}</span> },
          { titulo: 'Cargo', celda: (f: any) => <span className="text-xs">{f.cargo}</span> },
          { titulo: 'DNI', celda: (f: any) => <span className="font-mono text-xs">{f.dni ?? '—'}</span> },
          { titulo: 'Ingreso', celda: (f: any) => <span className="text-xs">{f.fecha_ingreso ?? '—'}</span> },
          ...(gerencia ? [{ titulo: 'Sueldo', celda: (f: any) => <span className="font-mono text-xs">{f.sueldo ? `S/. ${Number(f.sueldo).toFixed(2)}` : '—'}</span> }] : []),
          { titulo: 'Estado', celda: (f: any) => <Badge tono={f.activo ? 'verde' : 'gris'}>{f.activo ? 'Activo' : 'Cesado'}</Badge> },
        ]} />
      {editar !== undefined && <Editar emp={editar} gerencia={gerencia} onClose={() => setEditar(undefined)} />}
    </Page>
  );
}

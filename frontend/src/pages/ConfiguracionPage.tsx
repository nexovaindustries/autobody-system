import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  rpc, leerSetting, guardarSetting, fechaHora, TIPOS_CLIENTE, Tarifario, TARIFARIO_DEFECTO, Severidades, SEVERIDADES_DEFECTO, Tiempos, TIEMPOS_DEFECTO,
} from '@/lib/db';
import { Page, PageHeader, Tabs, Field, Tabla, Badge } from '@/components/ui/kit';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const NOMBRE_CORRELATIVO: Record<string, string> = { OT: 'Orden de trabajo / presupuesto (O.T.)', 'CPE-01-F001': 'Factura F001', 'CPE-03-B001': 'Boleta B001', 'CPE-07-FC01': 'Nota de crédito FC01', 'CPE-07-BC01': 'Nota de crédito BC01' };

function Tarifas({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['cfg-todo'],
    queryFn: async () => ({
      tarifario: await leerSetting<Tarifario>('tarifario', TARIFARIO_DEFECTO),
      severidades: await leerSetting<Severidades>('severidades', SEVERIDADES_DEFECTO),
      tiempos: await leerSetting<Tiempos>('tiempos', TIEMPOS_DEFECTO),
      empresa: await leerSetting<any>('empresa', {}),
    }),
  });
  const [t, setT] = useState<Tarifario>(TARIFARIO_DEFECTO);
  const [s, setS] = useState<Severidades>(SEVERIDADES_DEFECTO);
  const [ti, setTi] = useState<Tiempos>(TIEMPOS_DEFECTO);
  const [em, setEm] = useState<any>({});
  useEffect(() => { if (data) { setT(data.tarifario); setS(data.severidades); setTi(data.tiempos); setEm(data.empresa); } }, [data]);
  const guardar = useMutation({
    mutationFn: async () => { await guardarSetting('tarifario', t); await guardarSetting('severidades', s); await guardarSetting('tiempos', ti); await guardarSetting('empresa', em); },
    onSuccess: () => { toast.success('Configuración guardada'); qc.invalidateQueries({ queryKey: ['cfg-todo'] }); qc.invalidateQueries({ queryKey: ['cfg-proforma'] }); qc.invalidateQueries({ queryKey: ['empresa'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const num = (v: string) => Number(v) || 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4">
        <p className="label">Tarifario por tipo de cliente</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {TIPOS_CLIENTE.map(tc => (
            <div key={tc.id} className="border border-surface-700 rounded-lg p-3 grid grid-cols-3 gap-2 items-end">
              <p className="col-span-3 font-semibold text-sm">{tc.label}</p>
              <Field label="Moneda"><select className="select" disabled={!editable} value={t[tc.id].moneda} onChange={e => setT({ ...t, [tc.id]: { ...t[tc.id], moneda: e.target.value as any } })}><option value="PEN">S/.</option><option value="USD">US$</option></select></Field>
              <Field label="Por paño"><input className="input" type="number" step="any" disabled={!editable} value={t[tc.id].pano} onChange={e => setT({ ...t, [tc.id]: { ...t[tc.id], pano: num(e.target.value) } })} /></Field>
              <Field label="Por hora"><input className="input" type="number" step="any" disabled={!editable} value={t[tc.id].hora} onChange={e => setT({ ...t, [tc.id]: { ...t[tc.id], hora: num(e.target.value) } })} /></Field>
            </div>
          ))}
        </div>
        <Field label="Tope de paños (liviano = carro completo)" className="mt-3 max-w-xs"><input className="input" type="number" step="0.25" disabled={!editable} value={t.tope_panos_liviano} onChange={e => setT({ ...t, tope_panos_liviano: num(e.target.value) })} /></Field>
      </div>
      <div className="card p-4">
        <p className="label">Severidad del siniestro</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(['LEVE', 'MEDIO', 'FUERTE'] as const).map(k => (
            <div key={k} className="border border-surface-700 rounded-lg p-3 grid grid-cols-2 gap-2">
              <p className="col-span-2 font-semibold text-sm">{k[0] + k.slice(1).toLowerCase()}</p>
              <Field label="Fotos máx."><input className="input" type="number" disabled={!editable} value={s[k].fotos} onChange={e => setS({ ...s, [k]: { ...s[k], fotos: num(e.target.value) } })} /></Field>
              <Field label="Días evaluación"><input className="input" type="number" disabled={!editable} value={s[k].dias_evaluacion} onChange={e => setS({ ...s, [k]: { ...s[k], dias_evaluacion: num(e.target.value) } })} /></Field>
            </div>
          ))}
        </div>
      </div>
      <div className="card p-4">
        <p className="label">Tiempos estimados (días)</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Field label="Repuestos de Lima"><input className="input" type="number" disabled={!editable} value={ti.LIMA} onChange={e => setTi({ ...ti, LIMA: num(e.target.value) })} /></Field>
          <Field label="Importación (típico)"><input className="input" type="number" disabled={!editable} value={ti.IMPORTACION} onChange={e => setTi({ ...ti, IMPORTACION: num(e.target.value) })} /></Field>
          <Field label="Importación mín."><input className="input" type="number" disabled={!editable} value={ti.IMPORTACION_MIN} onChange={e => setTi({ ...ti, IMPORTACION_MIN: num(e.target.value) })} /></Field>
          <Field label="Importación máx."><input className="input" type="number" disabled={!editable} value={ti.IMPORTACION_MAX} onChange={e => setTi({ ...ti, IMPORTACION_MAX: num(e.target.value) })} /></Field>
          <Field label="En mecánico"><input className="input" type="number" disabled={!editable} value={ti.MECANICO} onChange={e => setTi({ ...ti, MECANICO: num(e.target.value) })} /></Field>
        </div>
      </div>
      <div className="card p-4">
        <p className="label">Datos de la empresa (proformas y comprobantes)</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Razón social"><input className="input" disabled={!editable} value={em.razon_social ?? ''} onChange={e => setEm({ ...em, razon_social: e.target.value })} /></Field>
          <Field label="RUC"><input className="input font-mono" disabled={!editable} maxLength={11} value={em.ruc ?? ''} onChange={e => setEm({ ...em, ruc: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Dirección" className="sm:col-span-2"><input className="input" disabled={!editable} value={em.direccion ?? ''} onChange={e => setEm({ ...em, direccion: e.target.value })} /></Field>
          <Field label="Teléfono"><input className="input" disabled={!editable} value={em.telefono ?? ''} onChange={e => setEm({ ...em, telefono: e.target.value })} /></Field>
          <Field label="Correo"><input className="input" disabled={!editable} value={em.email ?? ''} onChange={e => setEm({ ...em, email: e.target.value })} /></Field>
        </div>
      </div>
      {editable && <div className="flex justify-end"><button className="btn-primary gap-2" disabled={guardar.isPending} onClick={() => guardar.mutate()}><Save size={16} /> Guardar configuración</button></div>}
    </div>
  );
}

function Correlativos({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const { data: filas = [] } = useQuery({ queryKey: ['correlativos'], queryFn: () => rpc<any[]>('ver_correlativos') });
  const ajustar = useMutation({
    mutationFn: ({ clave, actual }: { clave: string; actual: number }) => {
      const v = window.prompt(`Último número usado en ${clave} (solo puede avanzar; hoy va en ${actual})`, String(actual));
      if (!v) throw new Error('Cancelado');
      return rpc('ajustar_correlativo', { p_clave: clave, p_ultimo: Number(v) });
    },
    onSuccess: () => { toast.success('Correlativo actualizado'); qc.invalidateQueries({ queryKey: ['correlativos'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <>
      <p className="text-sm text-slate-600 mb-3">El día de arranque, iguala aquí los números con los últimos usados en el Excel / sistema anterior. Solo pueden avanzar, para nunca duplicar.</p>
      <Tabla filas={(filas as any[]).filter(f => !f.clave.startsWith('ASI-'))} clave={(f: any) => f.clave}
        columnas={[
          { titulo: 'Correlativo', celda: (f: any) => NOMBRE_CORRELATIVO[f.clave] ?? f.clave },
          { titulo: 'Último usado', celda: (f: any) => <span className="font-mono font-bold">{f.ultimo}</span> },
          { titulo: 'Siguiente', celda: (f: any) => <span className="font-mono">{Number(f.ultimo) + 1}</span> },
          { titulo: 'Actualizado', celda: (f: any) => <span className="text-xs">{fechaHora(f.updated_at)}</span> },
          { titulo: '', celda: (f: any) => editable ? <button className="btn-secondary text-xs px-3" onClick={() => ajustar.mutate({ clave: f.clave, actual: Number(f.ultimo) })}>Ajustar</button> : null },
        ]} />
    </>
  );
}

function Pagadores({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [n, setN] = useState({ nombre: '', tipo: 'SEGURO', ruc: '' });
  const { data: filas = [] } = useQuery({ queryKey: ['pagadores-todos'], queryFn: async () => (await supabase.from('pagadores').select('*').order('tipo').order('nombre')).data ?? [] });
  const crear = useMutation({
    mutationFn: async () => { const { error } = await supabase.from('pagadores').insert({ ...n, ruc: n.ruc || null }); if (error) throw error; },
    onSuccess: () => { toast.success('Agregado'); setN({ nombre: '', tipo: 'SEGURO', ruc: '' }); qc.invalidateQueries({ queryKey: ['pagadores-todos'] }); qc.invalidateQueries({ queryKey: ['pagadores'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const activar = useMutation({
    mutationFn: async (p: any) => { const { error } = await supabase.from('pagadores').update({ activo: !p.activo }).eq('id', p.id); if (error) throw error; },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pagadores-todos'] }); qc.invalidateQueries({ queryKey: ['pagadores'] }); },
  });
  return (
    <>
      {editable && (
        <div className="card p-4 mb-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
          <Field label="Nombre"><input className="input" value={n.nombre} onChange={e => setN({ ...n, nombre: e.target.value })} /></Field>
          <Field label="Tipo"><select className="select" value={n.tipo} onChange={e => setN({ ...n, tipo: e.target.value })}><option value="SEGURO">Seguro</option><option value="RENTING">Renting</option><option value="MINERIA">Minería</option><option value="EMPRESA">Empresa</option></select></Field>
          <Field label="RUC"><input className="input font-mono" maxLength={11} value={n.ruc} onChange={e => setN({ ...n, ruc: e.target.value.replace(/\D/g, '') })} /></Field>
          <button className="btn-primary" disabled={!n.nombre || crear.isPending} onClick={() => crear.mutate()}>Agregar</button>
        </div>
      )}
      <Tabla filas={filas as any[]} clave={(p: any) => p.id}
        columnas={[
          { titulo: 'Nombre', celda: (p: any) => p.nombre },
          { titulo: 'Tipo', celda: (p: any) => <Badge tono={p.tipo === 'SEGURO' ? 'azul' : p.tipo === 'RENTING' ? 'violeta' : 'ambar'}>{p.tipo}</Badge> },
          { titulo: 'RUC', celda: (p: any) => <span className="font-mono text-xs">{p.ruc ?? '—'}</span> },
          { titulo: 'Estado', celda: (p: any) => editable ? <button className="text-xs underline" onClick={() => activar.mutate(p)}>{p.activo ? 'Activo' : 'Inactivo'}</button> : (p.activo ? 'Activo' : 'Inactivo') },
        ]} />
    </>
  );
}

function Sunat({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const { data: cfg } = useQuery({ queryKey: ['cfg-sunat'], queryFn: () => leerSetting<any>('sunat', {}) });
  const { data: estado } = useQuery({
    queryKey: ['sunat-estado'], staleTime: 60_000,
    queryFn: async () => (await supabase.functions.invoke('sunat', { body: { accion: 'estado' } })).data as any,
  });
  const [c, setC] = useState({ cuenta_bn: '', porcentaje: '12', minimo: '700', codigo: '020', credito_dias: '30' });
  useEffect(() => {
    if (!cfg) return;
    setC({ cuenta_bn: cfg.detraccion?.cuenta_bn ?? '', porcentaje: String(cfg.detraccion?.porcentaje ?? 12), minimo: String(cfg.detraccion?.minimo ?? 700),
      codigo: cfg.detraccion?.codigo ?? '020', credito_dias: String(cfg.credito_dias ?? 30) });
  }, [cfg]);
  const guardar = useMutation({
    mutationFn: () => guardarSetting('sunat', { ...(cfg ?? {}), credito_dias: Number(c.credito_dias) || 30,
      detraccion: { cuenta_bn: c.cuenta_bn.trim(), porcentaje: Number(c.porcentaje) || 12, minimo: Number(c.minimo) || 700, codigo: c.codigo.trim() || '020' } }),
    onSuccess: () => { toast.success('Guardado'); qc.invalidateQueries({ queryKey: ['cfg-sunat'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const vence = estado?.certificado?.vence ? new Date(estado.certificado.vence) : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 text-sm">
        <p className="font-semibold mb-2">Envío a SUNAT</p>
        {!estado ? <p className="text-slate-500">Consultando…</p> : estado.configurado ? (
          <div className="flex flex-col gap-1">
            <p><Badge tono={estado.endpoint === 'PRODUCCION' ? 'verde' : 'rojo'}>{estado.endpoint === 'PRODUCCION' ? 'PRODUCCIÓN' : 'PRUEBAS'}</Badge></p>
            <p className="text-xs text-slate-600">Certificado: {estado.certificado?.sujeto}</p>
            {vence && <p className={'text-xs ' + (vence < new Date() ? 'text-amber-700 font-semibold' : 'text-slate-600')}>
              Vence: {vence.toLocaleDateString('es-PE')}{vence < new Date() ? ' · vencido (SUNAT aún lo acepta; conviene renovarlo)' : ''}</p>}
          </div>
        ) : (
          <p className="text-amber-700">Sin configurar. El certificado (.pfx), su clave y la clave SOL se cargan como secretos de la función <b>sunat</b> en Supabase; nunca en esta pantalla.</p>
        )}
      </div>
      <div className="card p-4">
        <p className="font-semibold text-sm mb-3">Detracciones y crédito</p>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          <Field label="Cuenta de detracciones (Banco de la Nación)" className="sm:col-span-2"><input className="input font-mono" disabled={!editable} value={c.cuenta_bn} onChange={e => setC({ ...c, cuenta_bn: e.target.value })} placeholder="00-xxx-xxxxxx" /></Field>
          <Field label="Código del bien/servicio"><input className="input font-mono" disabled={!editable} value={c.codigo} onChange={e => setC({ ...c, codigo: e.target.value })} /></Field>
          <Field label="Porcentaje"><input className="input text-right" type="number" step="any" disabled={!editable} value={c.porcentaje} onChange={e => setC({ ...c, porcentaje: e.target.value })} /></Field>
          <Field label="Desde (S/)"><input className="input text-right" type="number" disabled={!editable} value={c.minimo} onChange={e => setC({ ...c, minimo: e.target.value })} /></Field>
          <Field label="Crédito por defecto (días)"><input className="input text-right" type="number" disabled={!editable} value={c.credito_dias} onChange={e => setC({ ...c, credito_dias: e.target.value })} /></Field>
        </div>
        <p className="text-xs text-slate-500 mt-2">Código 020 = mantenimiento y reparación de bienes muebles (catálogo 54). Sin la cuenta, la factura registra la detracción pero el XML no la declara.</p>
        {editable && <div className="flex justify-end mt-3"><button className="btn-primary gap-2" disabled={guardar.isPending} onClick={() => guardar.mutate()}><Save size={16} /> Guardar</button></div>}
      </div>
    </div>
  );
}

export default function ConfiguracionPage() {
  const [tab, setTab] = useState<'tarifas' | 'correlativos' | 'pagadores' | 'sunat'>('tarifas');
  const rol = useAuthStore(s => s.user?.role);
  const editable = puede(rol, ['GERENCIA']);
  return (
    <Page>
      <PageHeader title="Configuración" subtitle={editable ? 'Tarifario, severidades, tiempos, correlativos y pagadores' : 'Solo lectura (edita Gerencia)'} />
      <Tabs value={tab} onChange={setTab} opciones={[{ id: 'tarifas', label: 'Tarifas y tiempos' }, { id: 'correlativos', label: 'Correlativos' }, { id: 'pagadores', label: 'Aseguradoras y flotas' }, { id: 'sunat', label: 'SUNAT' }]} />
      {tab === 'tarifas' && <Tarifas editable={editable} />}
      {tab === 'correlativos' && <Correlativos editable={editable} />}
      {tab === 'pagadores' && <Pagadores editable={editable} />}
      {tab === 'sunat' && <Sunat editable={editable} />}
    </Page>
  );
}

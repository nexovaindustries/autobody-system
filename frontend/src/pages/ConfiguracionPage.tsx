import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Save, KeyRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import MiCuenta from '@/components/cuenta/MiCuenta';
import {
  rpc, leerSetting, guardarSetting, fechaHora, TIPOS_CLIENTE, Tarifario, TARIFARIO_DEFECTO, Severidades, SEVERIDADES_DEFECTO, Tiempos, TIEMPOS_DEFECTO,
  Metas as MetasT, METAS_DEFECTO,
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
        <div className="flex flex-wrap gap-3 mt-3">
          <Field label="Tope de paños (liviano = carro completo)" className="max-w-xs"><input className="input" type="number" step="0.25" disabled={!editable} value={t.tope_panos_liviano} onChange={e => setT({ ...t, tope_panos_liviano: num(e.target.value) })} /></Field>
          <Field label="Descuento corporativo (%)" className="max-w-xs"><input className="input" type="number" step="0.5" min="0" max="30" disabled={!editable} value={t.descuento_corporativo_pct ?? 5} onChange={e => setT({ ...t, descuento_corporativo_pct: num(e.target.value) })} /></Field>
        </div>
        <p className="text-xs text-slate-500 mt-2">Cada aseguradora o flota puede tener su propio precio por paño y por hora en la pestaña Aseguradoras y flotas; si se deja vacío, usa el de su tipo.</p>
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
  const { data: filas = [], isLoading } = useQuery({ queryKey: ['correlativos'], queryFn: () => rpc<any[]>('ver_correlativos') });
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
      <Tabla cargando={isLoading} filas={(filas as any[]).filter(f => !f.clave.startsWith('ASI-'))} clave={(f: any) => f.clave}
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

function FilaPagador({ p, editable, base }: { p: any; editable: boolean; base: Tarifario }) {
  const qc = useQueryClient();
  const tipoBase = (p.tipo === 'EMPRESA' ? 'MINERIA' : p.tipo) as keyof Omit<Tarifario, 'tope_panos_liviano' | 'descuento_corporativo_pct'>;
  const def = (base as any)[tipoBase] ?? TARIFARIO_DEFECTO.PARTICULAR;
  const [f, setF] = useState({ moneda: p.moneda ?? '', pano: p.tarifa_pano ?? '', hora: p.tarifa_hora ?? '' });
  const cambiado = (f.moneda || '') !== (p.moneda ?? '') || String(f.pano) !== String(p.tarifa_pano ?? '') || String(f.hora) !== String(p.tarifa_hora ?? '');
  const guardar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('pagadores').update({
        moneda: f.moneda || null, tarifa_pano: f.pano === '' ? null : Number(f.pano), tarifa_hora: f.hora === '' ? null : Number(f.hora),
      }).eq('id', p.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success(`Precios de ${p.nombre} guardados`); qc.invalidateQueries({ queryKey: ['pagadores-todos'] }); qc.invalidateQueries({ queryKey: ['pagadores'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const activar = useMutation({
    mutationFn: async () => { const { error } = await supabase.from('pagadores').update({ activo: !p.activo }).eq('id', p.id); if (error) throw error; },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pagadores-todos'] }); qc.invalidateQueries({ queryKey: ['pagadores'] }); },
  });
  const sim = (f.moneda || def.moneda) === 'USD' ? 'US$' : 'S/.';
  return (
    <tr className="border-b border-surface-700 last:border-0">
      <td className="px-3 py-2"><p className={p.activo ? 'font-medium' : 'text-slate-400'}>{p.nombre}</p>{p.ruc && <p className="font-mono text-[11px] text-slate-500">{p.ruc}</p>}</td>
      <td className="px-3 py-2"><Badge tono={p.tipo === 'SEGURO' ? 'azul' : p.tipo === 'RENTING' ? 'violeta' : 'ambar'}>{p.tipo}</Badge></td>
      <td className="px-3 py-2">
        <select className="select min-w-[110px]" disabled={!editable} value={f.moneda} onChange={e => setF({ ...f, moneda: e.target.value })}>
          <option value="">{def.moneda === 'USD' ? 'US$' : 'S/.'} (tipo)</option><option value="PEN">S/.</option><option value="USD">US$</option>
        </select>
      </td>
      <td className="px-3 py-2"><input className="input w-28 text-right" type="number" step="any" min="0" disabled={!editable} value={f.pano} placeholder={`${def.pano}`} onChange={e => setF({ ...f, pano: e.target.value })} aria-label={`Precio por paño ${p.nombre}`} /></td>
      <td className="px-3 py-2"><input className="input w-28 text-right" type="number" step="any" min="0" disabled={!editable} value={f.hora} placeholder={`${def.hora}`} onChange={e => setF({ ...f, hora: e.target.value })} aria-label={`Precio por hora ${p.nombre}`} /></td>
      <td className="px-3 py-2 text-xs text-slate-500 whitespace-nowrap">{f.pano === '' && f.hora === '' && !f.moneda ? 'Usa la del tipo' : `${sim} ${f.pano === '' ? def.pano : f.pano} paño · ${f.hora === '' ? def.hora : f.hora} h`}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        {editable && cambiado && <button className="btn-primary text-xs px-3 min-h-[36px] mr-2" disabled={guardar.isPending} onClick={() => guardar.mutate()}>Guardar</button>}
        {editable ? <button className="text-xs underline" onClick={() => activar.mutate()}>{p.activo ? 'Activo' : 'Inactivo'}</button> : (p.activo ? 'Activo' : 'Inactivo')}
      </td>
    </tr>
  );
}

function Pagadores({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [n, setN] = useState({ nombre: '', tipo: 'SEGURO', ruc: '' });
  const [tipo, setTipo] = useState('');
  const { data: filas = [] } = useQuery({ queryKey: ['pagadores-todos'], queryFn: async () => (await supabase.from('pagadores').select('*').order('tipo').order('nombre')).data ?? [] });
  const { data: base = TARIFARIO_DEFECTO } = useQuery({ queryKey: ['cfg-tarifario'], queryFn: () => leerSetting<Tarifario>('tarifario', TARIFARIO_DEFECTO) });
  const crear = useMutation({
    mutationFn: async () => { const { error } = await supabase.from('pagadores').insert({ ...n, nombre: n.nombre.trim(), ruc: n.ruc || null }); if (error) throw error; },
    onSuccess: () => { toast.success('Agregado'); setN({ nombre: '', tipo: 'SEGURO', ruc: '' }); qc.invalidateQueries({ queryKey: ['pagadores-todos'] }); qc.invalidateQueries({ queryKey: ['pagadores'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const visibles = (filas as any[]).filter(p => !tipo || p.tipo === tipo);
  return (
    <>
      {editable && (
        <div className="card p-4 mb-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
          <Field label="Nueva aseguradora / flota"><input className="input" value={n.nombre} onChange={e => setN({ ...n, nombre: e.target.value })} /></Field>
          <Field label="Tipo"><select className="select" value={n.tipo} onChange={e => setN({ ...n, tipo: e.target.value })}><option value="SEGURO">Seguro</option><option value="RENTING">Renting</option><option value="MINERIA">Minería</option><option value="EMPRESA">Empresa</option></select></Field>
          <Field label="RUC"><input className="input font-mono" maxLength={11} value={n.ruc} onChange={e => setN({ ...n, ruc: e.target.value.replace(/\D/g, '') })} /></Field>
          <button className="btn-primary" disabled={!n.nombre.trim() || crear.isPending} onClick={() => crear.mutate()}>Agregar</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select className="select w-auto" value={tipo} onChange={e => setTipo(e.target.value)}>
          <option value="">Todos los tipos</option><option value="SEGURO">Seguros</option><option value="RENTING">Renting</option><option value="MINERIA">Minería</option><option value="EMPRESA">Empresas</option>
        </select>
        <p className="text-xs text-slate-500">Precio propio por paño y por hora (sin IGV). Vacío = el del tipo de cliente (gris). La proforma lo toma al elegir la aseguradora o flota.</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-surface-700 text-left text-xs text-slate-500 uppercase">
            <th className="px-3 py-2">Aseguradora / flota</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2">Moneda</th>
            <th className="px-3 py-2">Por paño</th><th className="px-3 py-2">Por hora</th><th className="px-3 py-2">Se cobra</th><th className="px-3 py-2">Estado</th>
          </tr></thead>
          <tbody>{visibles.map(p => <FilaPagador key={p.id} p={p} editable={editable} base={base} />)}</tbody>
        </table>
      </div>
    </>
  );
}

function Metas({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['metas'], queryFn: () => leerSetting<MetasT>('metas', METAS_DEFECTO) });
  const [m, setM] = useState<MetasT>(METAS_DEFECTO);
  useEffect(() => { if (data) setM({ ...METAS_DEFECTO, ...data }); }, [data]);
  const guardar = useMutation({
    mutationFn: () => guardarSetting('metas', m),
    onSuccess: () => { toast.success('Metas guardadas'); qc.invalidateQueries({ queryKey: ['metas'] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const campo = (k: keyof MetasT, label: string, ayuda: string, step = '1') => (
    <Field label={label}>
      <input className="input text-right" type="number" step={step} min="0" disabled={!editable} value={m[k]} onChange={e => setM({ ...m, [k]: Number(e.target.value) || 0 })} />
      <span className="text-[11px] text-slate-500">{ayuda}</span>
    </Field>
  );
  return (
    <div className="card p-4">
      <p className="label">Metas mensuales del dashboard</p>
      <p className="text-xs text-slate-500 mb-3">Vienen cargadas con el promedio real de 2025 como punto de partida. El dashboard compara cada mes contra estas metas.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {campo('ventas_mes', 'Ventas del mes (S/.)', 'Sin IGV. 2025: 213,937/mes', '1000')}
        {campo('ebitda_pct', 'Margen EBITDA (%)', 'EBITDA ÷ ventas. 2025: 9.1%', '0.5')}
        {campo('costo_variable_pct', 'Costo variable máx. (%)', 'Materiales, repuestos y terceros ÷ ventas. 2025: 54.8%', '0.5')}
        {campo('costo_fijo_mes', 'Costo fijo máx. (S/.)', 'Planilla, administración y ventas. 2025: 77,148/mes', '1000')}
        {campo('facturas_mes', 'Comprobantes del mes', 'Facturas y boletas. 2025: 114/mes')}
      </div>
      {editable && <div className="flex justify-end mt-4"><button className="btn-primary gap-2" disabled={guardar.isPending} onClick={() => guardar.mutate()}><Save size={16} /> Guardar metas</button></div>}
    </div>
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

/** Habla con la función "ruc"; el error llega como texto legible. */
async function servicioRuc(body: { accion: 'clave_estado' } | { accion: 'clave_guardar'; clave: string }) {
  const { data, error } = await supabase.functions.invoke('ruc', { body });
  if (error || !data) throw new Error('No se pudo conectar con el servicio. Intente de nuevo');
  if (data.error) throw new Error(data.error);
  return data as { guardada: boolean; fecha: string | null; probada?: boolean };
}

/** Clave del servicio de consulta de RUC: se pega una vez, se guarda cifrada en el servidor y no vuelve al navegador. */
function ConsultaRuc() {
  const qc = useQueryClient();
  const { data: estado, error, isFetching, refetch } = useQuery({ queryKey: ['ruc-clave'], queryFn: () => servicioRuc({ accion: 'clave_estado' }) });
  const [clave, setClave] = useState(''), [cambiar, setCambiar] = useState(false), [ocupado, setOcupado] = useState(false);
  const limpia = clave.trim();
  // Sin useMutation: React Query dejaría la clave en su memoria después de guardarla
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ocupado || limpia.length < 10) return;
    setOcupado(true);
    try {
      const r = await servicioRuc({ accion: 'clave_guardar', clave: limpia });
      setClave(''); setCambiar(false);
      qc.setQueryData(['ruc-clave'], { guardada: r.guardada, fecha: r.fecha });
      if (r.probada) toast.success('Clave guardada y funcionando');
      else toast('Clave guardada, pero el servicio no respondió a la prueba. Valide un RUC en unos minutos.', { duration: 8000 });
    } catch (err: any) { toast.error(err.message); } finally { setOcupado(false); }
  };
  return (
    <div className="card p-4 text-sm max-w-xl">
      <p className="font-semibold mb-1">Consulta de RUC</p>
      <p className="text-xs text-slate-500 mb-3">Activa el botón «Validar en SUNAT» de clientes, proveedores y compras. La clave se saca en decolecta.com.</p>
      {error && !estado ? (
        <div className="flex flex-wrap items-center gap-2"><p className="text-red-600">{(error as Error).message}</p><button type="button" className="btn-secondary" disabled={isFetching} onClick={() => refetch()}>Reintentar</button></div>
      ) : !estado ? <p className="text-slate-500">Consultando…</p> : (<>
        <p className="flex flex-wrap items-center gap-2">
          <Badge tono={estado.guardada ? 'verde' : 'rojo'}>{estado.guardada ? 'Clave guardada' : 'Sin clave'}</Badge>
          {estado.fecha && <span className="text-slate-600">el {fechaHora(estado.fecha)}</span>}
        </p>
        {estado.guardada && !cambiar ? <button type="button" className="btn-secondary mt-3" onClick={() => setCambiar(true)}>Reemplazar clave</button> : (
          <form className="flex flex-col gap-3 mt-3" autoComplete="off" onSubmit={guardar}>
            <Field label={estado.guardada ? 'Clave nueva' : 'Clave del servicio'}>
              <input className="input font-mono" type="password" name="clave-servicio-ruc" autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                placeholder="Mantenga presionado y elija Pegar" value={clave} onChange={e => setClave(e.target.value)} />
            </Field>
            <p className="text-xs text-slate-500">Se guarda cifrada en el servidor. Después nadie puede verla, solo reemplazarla.</p>
            <div className="flex flex-wrap justify-end gap-2">
              {cambiar && <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => { setClave(''); setCambiar(false); }}>Cancelar</button>}
              <button className="btn-primary gap-2" disabled={ocupado || limpia.length < 10}><KeyRound size={16} /> {ocupado ? 'Probando la clave…' : 'Guardar clave'}</button>
            </div>
          </form>
        )}
      </>)}
    </div>
  );
}

export default function ConfiguracionPage() {
  const rol = useAuthStore(s => s.user?.role);
  const claveInicial = useAuthStore(s => s.user?.clave_inicial);
  // Las pestañas del taller las ve quien ya las veía; "Mi cuenta" la ven todos (y abre ahí si aún usa la clave inicial)
  const veTaller = puede(rol, ['GERENCIA', 'CONTABILIDAD', 'VENTAS']);
  const [tab, setTab] = useState<'cuenta' | 'tarifas' | 'correlativos' | 'pagadores' | 'metas' | 'sunat' | 'ruc'>(veTaller && !claveInicial ? 'tarifas' : 'cuenta');
  const editable = puede(rol, ['GERENCIA']);
  const opciones = [
    ...(veTaller ? [{ id: 'tarifas' as const, label: 'Tarifas y tiempos' }, { id: 'correlativos' as const, label: 'Correlativos' }, { id: 'pagadores' as const, label: 'Aseguradoras y flotas' }, { id: 'metas' as const, label: 'Metas' }, { id: 'sunat' as const, label: 'SUNAT' }] : []),
    ...(editable ? [{ id: 'ruc' as const, label: 'Consulta RUC' }] : []),
    { id: 'cuenta' as const, label: 'Mi cuenta' },
  ];
  return (
    <Page>
      <PageHeader title="Configuración" subtitle={!veTaller ? 'Tu cuenta y tu clave' : editable ? 'Tarifario, severidades, tiempos, correlativos, pagadores y tu cuenta' : 'Solo lectura (edita Gerencia) · tu cuenta'} />
      <Tabs value={tab} onChange={setTab} opciones={opciones} />
      {tab === 'cuenta' && <MiCuenta />}
      {veTaller && tab === 'tarifas' && <Tarifas editable={editable} />}
      {veTaller && tab === 'correlativos' && <Correlativos editable={editable} />}
      {veTaller && tab === 'pagadores' && <Pagadores editable={editable} />}
      {veTaller && tab === 'metas' && <Metas editable={editable} />}
      {veTaller && tab === 'sunat' && <Sunat editable={editable} />}
      {editable && tab === 'ruc' && <ConsultaRuc />}
    </Page>
  );
}

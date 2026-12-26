import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Plus, FileText, Printer, BarChart3, Pencil } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { rpc, leerOPaquete, fechaHora, SEVERIDADES } from '@/lib/db';
import { useBorrador, AvisoBorrador } from '@/lib/borrador';
import { enviar, useCola, archivosLocales, Archivo } from '@/lib/offline/cola';
import { Page, PageHeader, Modal, Tabla, Badge, SelectorMes, rangoMes } from '@/components/ui/kit';
import FirmaPad, { FirmaPadRef } from '@/components/ui/FirmaPad';
import { TIPOS_VEHICULO, TipoVehiculo } from '@/components/vehicle/vehicleZonesConfig';
import DaniosIngreso from '@/components/vehicle/DaniosIngreso';
import { Danio, TIPOS_DANIO, leerDanios, nombreDanio, detalleDanio } from '@/lib/danios';
import SelectorCliente from '@/components/ui/SelectorCliente';
import LogoImpreso, { imprimirCuandoCargue } from '@/components/ui/LogoImpreso';
import { enLinea, useRed } from '@/lib/offline/red';
import { buscarPorPlaca, buscarCliente } from '@/lib/maestros';
import HistorialAnterior from '@/components/historial/HistorialAnterior';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';
import clsx from 'clsx';
import { guardarContactos, leerContactos, Contacto } from '@/lib/contacto';
import ContactosEditor from '@/components/ui/ContactosEditor';

// Inventario de ingreso AB-OP-F-01
const INVENTARIO: Record<string, string[]> = {
  EXTERIOR: ['Faros', 'Lunas', 'Espejos', 'Emblemas', 'Antena', 'Fender', 'Pisaderas', 'Seguro de ruedas'],
  INTERIOR: ['Espejo', 'Tapasoles', 'Reloj', 'Llave de contacto', 'Radio', 'Parlantes', 'Pisos', 'Pestillos', 'Botiquín', 'Porta vasos'],
  MOTOR: ['Tapa de combustible', 'Radiador', 'Líquido de frenos', 'Fusibles', 'Varilla de aceite'],
  VARIOS: ['Llanta de repuesto', 'Gata', 'Palancas', 'Llave de ruedas', 'Triángulos', 'Extintor', 'Herramientas',
    'Tarjeta de propiedad', 'SOAT', 'Cámara de retroceso', 'Sensores', 'Claxon',
    'Conos', 'Tacos', 'Circulina', 'Pértiga', 'Pico y pala', 'Cable de batería', 'Cable de remolque'],
};
const GRUPO_LABEL: Record<string, string> = { EXTERIOR: 'Exteriores', INTERIOR: 'Interior', MOTOR: 'Motor', VARIOS: 'Varios' };
const COMBUSTIBLE = ['E', '1/4', '1/2', '3/4', 'F'];
const INDICADORES: Record<string, { label: string; tono: any }> = {
  INGRESO: { label: 'En taller', tono: 'azul' },
  INGRESO_GARANTIA: { label: 'Garantía', tono: 'violeta' },
  PENDIENTE_PAGO: { label: 'Pend. pago', tono: 'ambar' },
  SALIDA: { label: 'Salió', tono: 'verde' },
  SALIDA_GARANTIA: { label: 'Salió (garantía)', tono: 'verde' },
  PERDIDA: { label: 'Pérdida', tono: 'rojo' },
  ANULADO: { label: 'Anulado', tono: 'gris' },
};

type ItemInv = { presente: boolean | null; cantidad: string };

/** Registrar un ingreso nuevo o, con `editar`, corregir uno ya registrado. */
function FormIngreso({ onClose, onCreado, editar: ed }: { onClose: () => void; onCreado: (r: any) => void; editar?: any }) {
  const [cliente, setCliente] = useState({ nombre: ed?.cliente?.nombre ?? '', dni_ruc: ed?.cliente?.dni_ruc ?? '', telefono: ed?.cliente?.telefono?.replace(/^-$/, '') ?? '', email: ed?.cliente?.email ?? '' });
  const [vehiculo, setVehiculo] = useState({ placa: ed?.vehiculo?.placa ?? '', marca: ed?.vehiculo?.marca ?? '', modelo: ed?.vehiculo?.modelo ?? '', anio: String(ed?.vehiculo?.anio ?? ''),
    color: ed?.vehiculo?.color ?? '', kilometraje: String(ed?.kilometraje ?? ''), tipo: ed?.vehiculo?.tipo || 'LIVIANO' });
  const [tipoCliente, setTipoCliente] = useState<string>(ed?.tipo_cliente || 'PARTICULAR');
  const [aseguradora, setAseguradora] = useState<string>(ed?.aseguradora ?? '');
  const [empresaFlota, setEmpresaFlota] = useState<string>(ed?.empresa_flota ?? '');
  const [contactos, setContactos] = useState<Contacto[]>(() => leerContactos(ed?.contacto));
  const [severidad, setSeveridad] = useState<string>(ed?.severidad || 'LEVE');
  const [servicio, setServicio] = useState<string>(ed?.tipo_servicio ?? '');
  const [combustible, setCombustible] = useState<string>(ed ? ed.combustible ?? '' : '1/2');
  const [traslado, setTraslado] = useState(!!ed?.autoriza_traslado);
  const [obs, setObs] = useState<string>(ed?.observaciones ?? '');
  const [danios, setDanios] = useState<Danio[]>(() => leerDanios(ed?.danios));
  const [inv, setInv] = useState<Record<string, ItemInv>>(() =>
    Object.fromEntries((ed?.items ?? []).map((i: any) => [`${i.grupo}|${i.item}`, { presente: i.presente, cantidad: i.cantidad == null ? '' : String(i.cantidad) }])));
  // Las firmas no se autoguardan: son trazos y se vuelven a pedir
  const b = useBorrador(ed ? `ingreso-corregir-${ed.id}-${ed.editado_at ?? ''}` : 'ingreso', { cliente, vehiculo, tipoCliente, aseguradora, empresaFlota, contactos, severidad, servicio, combustible, traslado, obs, inv, danios }, v => {
    setCliente(v.cliente); setVehiculo(v.vehiculo); setTipoCliente(v.tipoCliente); setAseguradora(v.aseguradora); setEmpresaFlota(v.empresaFlota); setContactos(v.contactos);
    setSeveridad(v.severidad); setServicio(v.servicio); setCombustible(v.combustible); setTraslado(v.traslado); setObs(v.obs); setInv(v.inv); setDanios(leerDanios(v.danios));
  });
  const red = useRed(s => s.enLinea);
  const [anteriores, setAnteriores] = useState(0);
  const [verHistorial, setVerHistorial] = useState(false);
  const firmaRecep = useRef<FirmaPadRef>(null);
  const firmaCli = useRef<FirmaPadRef>(null);

  const { data: pagadores = [] } = useQuery({
    queryKey: ['pagadores'],
    queryFn: () => leerOPaquete<any[]>(supabase.from('pagadores').select('id, nombre, tipo, moneda, tarifa_pano, tarifa_hora').eq('activo', true).order('nombre'), p => p.pagadores),
  });

  // La O.T. se asigna al registrar; aquí se muestra la que sigue, y se actualiza por si otra persona registra antes
  const { data: proximaOt, isError: sinOt } = useQuery({
    queryKey: ['proxima-ot'], queryFn: () => rpc<number>('proxima_ot'), enabled: !ed && red, staleTime: 0, refetchInterval: 20_000, retry: 1,
  });

  const firma = async (pad: FirmaPadRef | null, nombre: string): Promise<Archivo[]> => {
    const blob = pad && !pad.vacia() ? await pad.aBlob() : null;
    return blob ? [{ nombre, tipo: 'image/png', blob }] : [];
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!vehiculo.placa) throw new Error('Falta la placa');
      if (!cliente.nombre) throw new Error('Falta el nombre del cliente / propietario');
      if (tipoCliente !== 'PARTICULAR' && !aseguradora) throw new Error('Elige la aseguradora / empresa que paga');
      if (ed && !enLinea()) throw new Error('Para corregir un ingreso ya registrado necesitas internet');
      const firmas = [...await firma(firmaRecep.current, 'recepcionista'), ...await firma(firmaCli.current, 'cliente')];
      // Se recorre lo marcado y no la lista: al corregir no se pierde un ítem que ya no esté en el formato
      const items = Object.entries(inv).map(([k, v]) => {
        const [grupo, ...resto] = k.split('|');
        return { grupo, item: resto.join('|'), presente: v.presente ?? null, cantidad: v.cantidad || null };
      }).filter(i => i.presente !== null || i.cantidad);
      const p = {
        cliente, vehiculo, tipo_cliente: tipoCliente, aseguradora: tipoCliente === 'PARTICULAR' ? 'Particular' : aseguradora,
        empresa_flota: empresaFlota, contacto: guardarContactos(contactos), severidad, tipo_servicio: servicio, combustible, autoriza_traslado: traslado,
        observaciones: obs, items, danios,
      };
      if (ed) {
        const rutas: Record<string, string> = {};
        for (const f of firmas) {
          const path = `${ed.id}/${f.nombre}-${Date.now()}.png`;
          const { error } = await supabase.storage.from('firmas').upload(path, f.blob, { contentType: f.tipo });
          if (error) throw new Error('No se pudo subir la firma. Vuelve a guardar');
          rutas[`firma_${f.nombre}_path`] = path;
        }
        const r = await rpc('editar_checkin', { p_id: ed.id, p: { ...p, ...rutas, editado_at: ed.editado_at ?? null } });
        return { corregido: true, ...r };
      }
      // Con internet se registra al momento; sin internet queda guardado en el equipo con un número provisional
      return enviar('INGRESO', `${vehiculo.placa} · ${cliente.nombre}`, p, firmas,
        prov => ({ ...p, numero_ot: prov, fecha: new Date().toISOString(), kilometraje: vehiculo.kilometraje || null }));
    },
    onSuccess: (r: any) => {
      b.limpiar();
      if (r.corregido) {
        toast.success(`Ingreso O.T. ${r.numero_ot} corregido`);
        r.avisos?.forEach((a: string) => toast(a, { icon: '⚠️', duration: 9000 }));
        return onCreado(r);
      }
      if (r.enviado) toast.success(`Ingreso registrado: O.T. ${r.resultado.numero_ot}`);
      else toast.success(`Ingreso guardado en este equipo como ${r.provisional}. La O.T. se asigna al volver internet`, { duration: 7000 });
      onCreado(r);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const setItem = (k: string, cambios: Partial<ItemInv>) => setInv(p => ({ ...p, [k]: { presente: p[k]?.presente ?? null, cantidad: p[k]?.cantidad ?? '', ...cambios } }));

  return (
    <Modal title={ed ? `Corregir ingreso vehicular (AB-OP-F-01) · O.T. ${ed.numero_ot}`
      : `Nuevo ingreso vehicular (AB-OP-F-01) · ${!red || sinOt ? 'O.T. se asigna al enviar' : `O.T. ${proximaOt ?? '…'}`}`} onClose={onClose} ancho="max-w-4xl">
      <AvisoBorrador b={b} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SelectorCliente tipo={tipoCliente} aseguradora={aseguradora} pagadores={pagadores} onChange={(t, a) => { setTipoCliente(t); setAseguradora(a); }} />
        <label className="block"><span className="label">Flota (si aplica)</span><input className="input" value={empresaFlota} onChange={e => setEmpresaFlota(e.target.value)} /></label>
        <label className="block"><span className="label">Severidad</span>
          <select className="select" value={severidad} onChange={e => setSeveridad(e.target.value)}>{SEVERIDADES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="block sm:col-span-2"><span className="label">Propietario / cliente *</span><input className="input" value={cliente.nombre} onChange={e => setCliente(p => ({ ...p, nombre: e.target.value }))} /></label>
        <label className="block"><span className="label">DNI / RUC</span><input className="input" inputMode="numeric" maxLength={11} value={cliente.dni_ruc} onChange={e => setCliente(p => ({ ...p, dni_ruc: e.target.value.replace(/\D/g, '') }))}
          onBlur={async () => { const c = await buscarCliente(cliente.dni_ruc); if (c) setCliente(p => ({ ...p, nombre: p.nombre || c.nombre, telefono: p.telefono || (c.telefono ?? ''), email: p.email || (c.email ?? '') })); }} /></label>
        <label className="block"><span className="label">Celular</span><input className="input" inputMode="tel" value={cliente.telefono} onChange={e => setCliente(p => ({ ...p, telefono: e.target.value }))} /></label>
        <label className="block"><span className="label">Correo</span><input className="input" type="email" value={cliente.email} onChange={e => setCliente(p => ({ ...p, email: e.target.value }))} /></label>
        <ContactosEditor className="sm:col-span-2 lg:col-span-4" value={contactos} onChange={setContactos} />
        <label className="block sm:col-span-2"><span className="label">Tipo de siniestro / servicio</span><input className="input" value={servicio} onChange={e => setServicio(e.target.value.toUpperCase())} placeholder="SINIESTRO LATERAL LH, MANTENIMIENTO…" /></label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mt-3">
        <label className="block"><span className="label">Placa *</span><input className="input font-mono uppercase" value={vehiculo.placa} onChange={e => setVehiculo(p => ({ ...p, placa: e.target.value.toUpperCase() }))}
          onBlur={async () => {
            const r = await buscarPorPlaca(vehiculo.placa);
            if (!r) return;
            if (r.vehiculo) setVehiculo(p => ({ ...p, marca: p.marca || r.vehiculo!.marca, modelo: p.modelo || r.vehiculo!.modelo, anio: p.anio || (r.vehiculo!.anio ? String(r.vehiculo!.anio) : ''),
              color: p.color || (r.vehiculo!.color ?? ''), tipo: r.vehiculo!.tipo || p.tipo }));
            if (r.cliente) setCliente(p => p.nombre ? p : { nombre: r.cliente!.nombre, dni_ruc: r.cliente!.dni_ruc ?? '', telefono: r.cliente!.telefono ?? '', email: r.cliente!.email ?? '' });
            setAnteriores(r.anteriores);
          }} />
          {anteriores > 0 && <button type="button" className="text-[11px] text-brand-700 font-semibold mt-1" onClick={() => setVerHistorial(true)}>{anteriores} proforma(s) anteriores</button>}
        </label>
        <label className="block"><span className="label">Tipo</span><select className="select" value={vehiculo.tipo} onChange={e => setVehiculo(p => ({ ...p, tipo: e.target.value }))}>{TIPOS_VEHICULO.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label className="block"><span className="label">Marca</span><input className="input" value={vehiculo.marca} onChange={e => setVehiculo(p => ({ ...p, marca: e.target.value }))} /></label>
        <label className="block"><span className="label">Modelo</span><input className="input" value={vehiculo.modelo} onChange={e => setVehiculo(p => ({ ...p, modelo: e.target.value }))} /></label>
        <label className="block"><span className="label">Año</span><input className="input" inputMode="numeric" value={vehiculo.anio} onChange={e => setVehiculo(p => ({ ...p, anio: e.target.value }))} /></label>
        <label className="block"><span className="label">Color</span><input className="input" value={vehiculo.color} onChange={e => setVehiculo(p => ({ ...p, color: e.target.value }))} /></label>
        <label className="block"><span className="label">Kilometraje</span><input className="input" inputMode="numeric" value={vehiculo.kilometraje} onChange={e => setVehiculo(p => ({ ...p, kilometraje: e.target.value }))} /></label>
      </div>

      <div className="flex flex-wrap items-end gap-4 mt-3">
        <div><span className="label">Combustible</span>
          <div className="flex rounded-lg border border-surface-700 overflow-hidden">
            {COMBUSTIBLE.map(c => <button key={c} type="button" onClick={() => setCombustible(c)} className={clsx('px-4 min-h-[44px] font-bold text-sm', combustible === c ? 'bg-brand-500 text-white' : 'bg-white text-slate-600')}>{c}</button>)}
          </div></div>
        <label className="flex items-center gap-2 min-h-[44px] text-sm"><input type="checkbox" className="w-5 h-5" checked={traslado} onChange={e => setTraslado(e.target.checked)} /> Autoriza traslado a otro local</label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        {Object.entries(INVENTARIO).map(([grupo, lista]) => (
          <div key={grupo} className="border border-surface-700 rounded-lg">
            <p className="bg-surface-800 px-3 py-2 text-xs font-bold uppercase">{GRUPO_LABEL[grupo]}</p>
            {lista.map(item => {
              const k = `${grupo}|${item}`; const v = inv[k];
              return (
                <div key={k} className="flex items-center gap-2 px-3 py-1.5 border-t border-surface-750 text-sm">
                  <span className="flex-1">{item}</span>
                  {([true, false] as const).map(sn => (
                    <button key={String(sn)} type="button" onClick={() => setItem(k, { presente: v?.presente === sn ? null : sn })}
                      className={clsx('w-12 min-h-[36px] rounded border text-xs font-bold', v?.presente === sn ? (sn ? 'bg-green-500 border-green-500 text-white' : 'bg-red-500 border-red-500 text-white') : 'bg-white border-surface-700 text-slate-500')}>
                      {sn ? 'Sí' : 'No'}
                    </button>
                  ))}
                  <input className="w-14 min-h-[36px] border border-surface-700 rounded text-center text-xs" inputMode="numeric" placeholder="Cant." value={v?.cantidad ?? ''} onChange={e => setItem(k, { cantidad: e.target.value.replace(/\D/g, '') })} />
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <DaniosIngreso tipoVehiculo={vehiculo.tipo as TipoVehiculo} value={danios} onChange={setDanios} />

      <label className="block mt-4"><span className="label">Observaciones</span>
        <textarea className="input resize-none" rows={3} value={obs} onChange={e => setObs(e.target.value)} /></label>

      {ed && (ed.firma_recepcionista_path || ed.firma_cliente_path) && <p className="text-xs text-slate-500 mt-4">Las firmas ya guardadas se conservan. Firma de nuevo solo si el cliente debe aceptar el cambio.</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        <FirmaPad ref={firmaRecep} titulo="Firma del recepcionista" />
        <FirmaPad ref={firmaCli} titulo="Firma del cliente" />
      </div>

      {verHistorial && <HistorialAnterior busquedaInicial={vehiculo.placa} onClose={() => setVerHistorial(false)} />}
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="btn-primary" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
          {mutation.isPending ? 'Guardando…' : ed ? 'Guardar corrección' : 'Registrar ingreso'}
        </button>
      </div>
    </Modal>
  );
}

/** Impresión del check-in AB-OP-F-01 */
function PrintCheckin({ ck, onListo }: { ck: any; onListo: () => void }) {
  const [firmas, setFirmas] = useState<{ r?: string; c?: string }>({});
  useEffect(() => {
    (async () => {
      if (ck.pendiente) {
        const l = await archivosLocales(ck.pendiente);
        setFirmas({ r: l.find(x => x.nombre === 'recepcionista')?.url, c: l.find(x => x.nombre === 'cliente')?.url });
      }
      const paths = [ck.firma_recepcionista_path, ck.firma_cliente_path].filter(Boolean);
      if (paths.length) {
        const { data } = await supabase.storage.from('firmas').createSignedUrls(paths, 600);
        const m = Object.fromEntries((data || []).map((d: any) => [d.path, d.signedUrl]));
        setFirmas({ r: m[ck.firma_recepcionista_path], c: m[ck.firma_cliente_path] });
      }
      imprimirCuandoCargue(onListo);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const root = document.getElementById('print-root');
  if (!root) return null;
  const items: any[] = ck.items || [];
  const danios = leerDanios(ck.danios);
  // Lo que no está en la lista actual (ingresos con un formato anterior) también se imprime
  const listaDe = (g: string) => [...INVENTARIO[g], ...items.filter(x => x.grupo === g && !INVENTARIO[g].includes(x.item)).map(x => x.item)];
  const td = 'border border-gray-300 px-2 py-0.5';
  return createPortal(
    <div className="print-only hidden print:block w-full max-w-[800px] mx-auto p-6 text-black bg-white text-[11px]">
      <div className="flex justify-between items-center border-b-2 border-black pb-2 mb-2">
        <LogoImpreso alto={48} />
        <p className="font-black text-base">RECEPCIÓN DE VEHÍCULO · {ck.pendiente ? <>N° provisional {ck.numero_ot}</> : <>O.T. {ck.numero_ot}</>}</p>
        <p className="text-right">AB-OP-F-01 · <b>{ck.pendiente ? ck.numero_ot : `O.T. ${ck.numero_ot}`}</b><br />{fechaHora(ck.fecha)}{ck.editado_at && <><br /><span className="text-[9px]">Corregido {fechaHora(ck.editado_at)}</span></>}</p>
      </div>
      <table className="w-full border-collapse mb-2"><tbody>
        <tr><td className={td + ' font-semibold'}>Propietario</td><td className={td}>{ck.cliente?.nombre}</td><td className={td + ' font-semibold'}>Placa</td><td className={td + ' font-mono font-bold'}>{ck.vehiculo?.placa}</td></tr>
        <tr><td className={td + ' font-semibold'}>DNI/RUC · Cel.</td><td className={td}>{ck.cliente?.dni_ruc ?? '—'} · {ck.cliente?.telefono}</td><td className={td + ' font-semibold'}>Vehículo</td><td className={td}>{ck.vehiculo?.marca} {ck.vehiculo?.modelo} {ck.vehiculo?.color ?? ''}</td></tr>
        <tr><td className={td + ' font-semibold'}>Cliente / Cía.</td><td className={td}>{ck.aseguradora}{ck.empresa_flota ? ` / ${ck.empresa_flota}` : ''}</td><td className={td + ' font-semibold'}>Km · Combustible</td><td className={td}>{ck.kilometraje ?? '—'} · {ck.combustible ?? '—'}</td></tr>
        <tr><td className={td + ' font-semibold'}>Servicio</td><td className={td}>{ck.tipo_servicio ?? '—'}</td><td className={td + ' font-semibold'}>Severidad · Traslado</td><td className={td}>{ck.severidad ?? '—'} · {ck.autoriza_traslado ? 'Sí autoriza' : 'No autoriza'}</td></tr>
      </tbody></table>
      <div className="grid grid-cols-2 gap-2 items-start">
        {Object.keys(INVENTARIO).map(g => (
          <table key={g} className="w-full border-collapse"><tbody>
            <tr><td colSpan={3} className="border border-gray-400 bg-gray-100 font-bold px-2">{GRUPO_LABEL[g]}</td></tr>
            {listaDe(g).map(it => {
              const v = items.find(x => x.grupo === g && x.item === it);
              return <tr key={it}><td className={td}>{it}</td><td className={td + ' text-center w-10'}>{v?.presente === true ? 'Sí' : v?.presente === false ? 'No' : ''}</td><td className={td + ' text-center w-10'}>{v?.cantidad ?? ''}</td></tr>;
            })}
          </tbody></table>
        ))}
      </div>
      {danios.length > 0 && (
        <table className="w-full border-collapse mt-2"><tbody>
          <tr><td colSpan={3} className="border border-gray-400 bg-gray-100 font-bold px-2">Estado del vehículo</td></tr>
          {TIPOS_DANIO.map(t => danios.filter(d => d.tipo === t.id).map((d, i, l) => (
            <tr key={`${d.zonaId}|${d.subcomponenteId}`}>
              {i === 0 && <td rowSpan={l.length} className={td + ' font-semibold w-36 align-top'}>{t.label}</td>}
              <td className={td}>{nombreDanio(d)}</td><td className={td + ' w-1/3'}>{detalleDanio(d)}</td>
            </tr>)))}
        </tbody></table>
      )}
      {ck.observaciones && <p className="mt-2 border border-gray-300 p-2"><b>Observaciones:</b> {ck.observaciones}</p>}
      <p className="mt-2 text-[9px] text-gray-600">El cliente declara conforme el estado e inventario de ingreso descrito. Autobody no se responsabiliza por objetos de valor no declarados.</p>
      <div className="flex justify-around mt-6 text-center">
        <div>{firmas.r && <img src={firmas.r} alt="" className="h-16 mx-auto" />}<div className="w-48 border-b border-gray-500" /><p className="font-bold">Recepcionista</p></div>
        <div>{firmas.c && <img src={firmas.c} alt="" className="h-16 mx-auto" />}<div className="w-48 border-b border-gray-500" /><p className="font-bold">Cliente</p></div>
      </div>
    </div>, root);
}

export default function RecepcionPage() {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [nuevo, setNuevo] = useState(false);
  const [corregir, setCorregir] = useState<any>(null);
  const [imprimir, setImprimir] = useState<any>(null);
  const [verEstad, setVerEstad] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rol = useAuthStore(s => s.user?.role);
  const recepcion = puede(rol, ['RECEPCIONISTA', 'VENTAS']);

  const { data: filas = [], isLoading, isError } = useQuery({
    queryKey: ['ingresos', anio, mes],
    queryFn: async () => {
      const [ini, fin] = rangoMes(anio, mes);
      const { data, error } = await supabase.from('vehicle_checkins')
        .select('*, cliente:customers(nombre, dni_ruc, telefono, email), vehiculo:vehicles(placa, marca, modelo, color, anio, tipo), items:checkin_items(*)')
        .gte('fecha', ini).lt('fecha', fin).order('numero_ot', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const pendientes = useCola(s => s.pendientes);
  const sinEnviar = pendientes.filter(p => p.tipo === 'INGRESO');
  const proformaDe = new Set(pendientes.map(p => p.payload.checkin_op).filter(Boolean));

  const salida = useMutation({
    mutationFn: ({ id, indicador }: { id: string; indicador: string }) => rpc('marcar_salida', { p_checkin_id: id, p_indicador: indicador }),
    onSuccess: () => { toast.success('Actualizado'); qc.invalidateQueries({ queryKey: ['ingresos'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const estad = useMemo(() => {
    const porInd: Record<string, number> = {}; const porCli: Record<string, number> = {};
    filas.forEach((f: any) => { porInd[f.indicador] = (porInd[f.indicador] || 0) + 1; const c = f.aseguradora || 'Particular'; porCli[c] = (porCli[c] || 0) + 1; });
    return { porInd, porCli: Object.entries(porCli).sort((a, b) => b[1] - a[1]) };
  }, [filas]);

  return (
    <Page>
      <PageHeader title="Ingreso y salida vehicular" subtitle={`${filas.length} ingreso(s) en el mes`}>
        <SelectorMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />
        <button className="btn-secondary gap-2" onClick={() => setVerEstad(v => !v)}><BarChart3 size={16} /> Estadística</button>
        {recepcion && <button className="btn-primary gap-2" onClick={() => setNuevo(true)}><Plus size={16} /> Nuevo ingreso</button>}
      </PageHeader>

      {verEstad && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
          <div className="card p-4"><p className="label">Movimiento del mes</p>
            {Object.entries(INDICADORES).map(([k, v]) => (
              <div key={k} className="flex justify-between text-sm py-1 border-b border-surface-750 last:border-0"><span>{v.label}</span>
                <span className="font-mono">{estad.porInd[k] || 0} · {filas.length ? Math.round(100 * (estad.porInd[k] || 0) / filas.length) : 0}%</span></div>
            ))}</div>
          <div className="card p-4"><p className="label">Vehículos por cliente</p>
            {estad.porCli.map(([c, nro]) => (
              <div key={c} className="flex justify-between text-sm py-1 border-b border-surface-750 last:border-0"><span>{c}</span>
                <span className="font-mono">{nro} · {Math.round(100 * nro / filas.length)}%</span></div>
            ))}</div>
        </div>
      )}

      {sinEnviar.length > 0 && (
        <div className="card p-4 mb-4 border-amber-300">
          <p className="label">Sin enviar ({sinEnviar.length})</p>
          {sinEnviar.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
              <span className="font-mono font-semibold text-amber-800">{p.provisional}</span>
              <span className="flex-1 min-w-[160px]">{p.titulo}</span>
              <span className="text-xs text-slate-500">{fechaHora(new Date(p.creado).toISOString())}</span>
              {recepcion && !proformaDe.has(p.id) && <button className="btn-secondary px-2 text-xs gap-1" onClick={() => navigate(`/app/cotizaciones?checkin=op:${p.id}`)}><FileText size={14} /> Proforma</button>}
              <button className="btn-secondary px-2 text-xs gap-1" onClick={() => setImprimir({ ...p.vista, pendiente: p.id })}><Printer size={14} /> Imprimir</button>
            </div>
          ))}
        </div>
      )}

      {isLoading ? <div className="card h-32 animate-pulse" /> : (
        <Tabla
          filas={filas as any[]}
          clave={(f: any) => f.id}
          vacio={isError ? 'No se pudo cargar la lista. Se mostrará al volver internet.' : 'Sin ingresos en este mes'}
          columnas={[
            { titulo: 'O.T.', celda: (f: any) => <span className="font-mono font-bold text-brand-700">{f.numero_ot}</span> },
            { titulo: 'Ingreso', celda: (f: any) => <span className="text-xs">{fechaHora(f.fecha)}</span> },
            { titulo: 'Placa', celda: (f: any) => <span className="font-mono">{f.vehiculo?.placa}</span> },
            { titulo: 'Vehículo', celda: (f: any) => <span className="text-xs">{f.vehiculo?.marca} {f.vehiculo?.modelo}{f.vehiculo?.tipo !== 'LIVIANO' ? ` · ${f.vehiculo?.tipo}` : ''}</span> },
            { titulo: 'Cliente', celda: (f: any) => <span className="text-xs">{f.aseguradora || 'Particular'}{f.empresa_flota ? ` / ${f.empresa_flota}` : ''}</span> },
            { titulo: 'Propietario', celda: (f: any) => <span className="text-xs">{f.cliente?.nombre}<br /><span className="text-slate-500">{f.cliente?.telefono}</span></span> },
            { titulo: 'Severidad', celda: (f: any) => f.severidad ? <Badge tono={f.severidad === 'FUERTE' ? 'rojo' : f.severidad === 'MEDIO' ? 'ambar' : 'verde'}>{f.severidad}</Badge> : '—' },
            { titulo: 'Servicio', celda: (f: any) => <span className="text-xs">{f.tipo_servicio ?? '—'}</span> },
            { titulo: 'Estado', celda: (f: any) => <Badge tono={INDICADORES[f.indicador]?.tono}>{INDICADORES[f.indicador]?.label ?? f.indicador}</Badge> },
            { titulo: 'Salida', celda: (f: any) => <span className="text-xs">{fechaHora(f.fecha_salida)}</span> },
            {
              titulo: 'Acciones', celda: (f: any) => (
                <div className="flex flex-wrap gap-1 justify-end" onClick={e => e.stopPropagation()}>
                  {!f.cotizacion_id && recepcion && (
                    <button className="btn-secondary px-2 text-xs gap-1" onClick={() => navigate(`/app/cotizaciones?checkin=${f.id}`)}><FileText size={14} /> Proforma</button>
                  )}
                  {recepcion && f.indicador !== 'SALIDA' && (
                    <select className="border border-surface-700 rounded text-xs min-h-[40px] px-1" value="" onChange={e => e.target.value && salida.mutate({ id: f.id, indicador: e.target.value })}>
                      <option value="">Estado…</option>
                      {Object.entries(INDICADORES).filter(([k]) => k !== f.indicador).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  )}
                  {recepcion && <button className="btn-ghost px-2" title="Corregir ingreso" aria-label={`Corregir ingreso O.T. ${f.numero_ot}`} onClick={() => setCorregir(f)}><Pencil size={15} /></button>}
                  <button className="btn-ghost px-2" title="Imprimir AB-OP-F-01" onClick={() => setImprimir(f)}><Printer size={15} /></button>
                </div>
              ),
            },
          ]}
        />
      )}

      {(nuevo || corregir) && <FormIngreso key={corregir?.id ?? 'nuevo'} editar={corregir ?? undefined} onClose={() => { setNuevo(false); setCorregir(null); }} onCreado={() => {
        setNuevo(false); setCorregir(null);
        for (const k of ['ingresos', 'ingresos-sin-proforma', 'quotations', 'orders', 'ingreso-orden']) qc.invalidateQueries({ queryKey: [k] });
      }} />}
      {imprimir && <PrintCheckin ck={imprimir} onListo={() => setImprimir(null)} />}
    </Page>
  );
}


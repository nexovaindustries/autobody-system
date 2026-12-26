import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { hoyLima } from '@/lib/db';
import { rucValido } from '@/lib/documentos';
import { Badge, Field } from '@/components/ui/kit';
import { BuscadorCuenta, NombreCuenta } from '@/components/ui/Buscador';
import { useAuthStore } from '@/stores/authStore';
import { puede } from '@autobody/shared';

const AMARRES = {
  PROVEEDOR: [['42.1.2.001', 'Terceros'], ['43.1.2.001', 'Empresa relacionada'], ['42.4.1.001', 'Recibos por honorarios']],
  CLIENTE: [['12.1.2.001', 'Terceros'], ['13.1.2.001', 'Empresa relacionada']],
} as const;
export const amarreValido = (ambito: 'PROVEEDOR' | 'CLIENTE', c: string) => !c || (ambito === 'PROVEEDOR' ? /^4[2-6]\./ : /^1[2-7]\./).test(c);

/** Cuenta por pagar o por cobrar propia del tercero: con ella se arma el asiento de sus comprobantes. */
export function CuentaAmarre({ ambito, valor, onChange }: { ambito: 'PROVEEDOR' | 'CLIENTE'; valor: string; onChange: (v: string) => void }) {
  const edita = puede(useAuthStore(s => s.user?.role), ['CONTABILIDAD']), anio = Number(hoyLima().slice(0, 4));
  return (
    <Field label="Cuenta de amarre" className="sm:col-span-2">
      {edita && <div className="flex flex-wrap gap-2 mb-1.5">{AMARRES[ambito].map(([c, t]) => <button key={c} type="button" className={`${valor === c ? 'btn-primary' : 'btn-secondary'} text-xs min-h-[34px]`} onClick={() => onChange(valor === c ? '' : c)}>{t}</button>)}</div>}
      <BuscadorCuenta valor={valor} anio={anio} disabled={!edita} placeholder={`Vacía = ${AMARRES[ambito][0][0]} terceros`} onTexto={onChange} onElegir={c => onChange(c.codigo)} /><NombreCuenta codigo={valor} anio={anio} />
      {!amarreValido(ambito, valor) && <span className="text-xs text-red-600">Elija una cuenta por {ambito === 'PROVEEDOR' ? 'pagar (42 a 46)' : 'cobrar (12 a 17)'}</span>}
      {!edita && <span className="block text-[11px] text-slate-500">La cambia Contabilidad</span>}
    </Field>
  );
}

export interface DatosRuc { ruc: string; razon_social: string; estado: string | null; condicion: string | null; direccion: string | null }
/** Consulta el RUC en el servicio configurado. Sin servicio, ofrece la página pública de SUNAT. */
export function ValidarRuc({ ruc, onDatos }: { ruc: string; onDatos: (d: DatosRuc) => void }) {
  const [r, setR] = useState<{ ruc: string; datos?: DatosRuc; aviso?: string } | null>(null), [ocupado, setOcupado] = useState(false);
  if (!rucValido(ruc)) return null;
  const consultar = async () => {
    setOcupado(true);
    try {
      const { data, error } = await supabase.functions.invoke('ruc', { body: { ruc } });
      if (error || !data) setR({ ruc, aviso: 'No se pudo consultar ahora' });
      else if (data.datos) { setR({ ruc, datos: data.datos }); onDatos(data.datos); }
      else setR({ ruc, aviso: data.error ?? 'No se pudo consultar ahora' });
    } catch { setR({ ruc, aviso: 'No se pudo consultar ahora' }); } finally { setOcupado(false); }
  };
  const x = r?.ruc === ruc ? r : null, d = x?.datos;
  const bien = d && /^ACTIVO/i.test(d.estado ?? '') && /^HABIDO/i.test(d.condicion ?? '');
  return (
    <div className="mt-1.5 text-xs">
      <button type="button" className="btn-secondary text-xs min-h-[34px]" disabled={ocupado} onClick={consultar}>{ocupado ? 'Consultando…' : 'Validar en SUNAT'}</button>
      {d && <p className="mt-1.5 flex flex-wrap items-center gap-1"><Badge tono={bien ? 'verde' : 'rojo'}>{[d.estado, d.condicion].filter(Boolean).join(' · ') || 'Sin estado'}</Badge>{!bien && <span className="text-red-600">Revise antes de comprarle: su factura puede no dar crédito fiscal.</span>}</p>}
      {x?.aviso && <p className="mt-1.5 text-amber-700">{x.aviso}. <a className="underline font-semibold inline-flex items-center gap-1" href="https://e-consultaruc.sunat.gob.pe/cl-ti-itmrconsruc/FrameCriterioBusquedaWeb.jsp" target="_blank" rel="noreferrer">Ver en la página de SUNAT <ExternalLink size={12} /></a></p>}
    </div>
  );
}

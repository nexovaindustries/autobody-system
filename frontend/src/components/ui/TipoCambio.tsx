import React, { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc, fecha as f_, hoyLima } from '@/lib/db';
import { Field } from '@/components/ui/kit';

export interface TC { fecha: string; compra: number; venta: number; exacto: boolean; vigente: boolean }
export const useTipoCambio = (fecha: string, activo = true) => useQuery({
  queryKey: ['tipo-cambio', fecha], enabled: activo && /^\d{4}-\d{2}-\d{2}$/.test(fecha), staleTime: 5 * 60_000,
  queryFn: () => rpc<TC | null>('tipo_cambio_fecha', { p_fecha: fecha }),
});

/** Tipo de cambio que se carga solo con el de la fecha (venta). Si la persona escribe otro, se respeta. */
export function CampoTC({ fecha, valor, onChange, activo = true, usar = 'venta', className, disabled }: {
  fecha: string; valor: string; onChange: (v: string) => void; activo?: boolean; usar?: 'venta' | 'compra'; className?: string; disabled?: boolean;
}) {
  const { data } = useTipoCambio(fecha, activo);
  const auto = useRef<string | null>(null);
  const propuesto = data?.vigente ? String(Number(data[usar])) : '';
  useEffect(() => {
    if (!activo || disabled || !propuesto) return;
    if (valor === '' || valor === auto.current) { auto.current = propuesto; if (valor !== propuesto) onChange(propuesto); }
  }, [propuesto, activo, fecha]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = (v: number) => Number(v).toFixed(3);
  return (
    <Field label="Tipo de cambio" className={className}>
      <input className="input text-right font-mono" type="number" step="0.001" min="0" value={valor} disabled={disabled} onChange={e => onChange(e.target.value)} />
      {activo && data !== undefined && (data?.vigente
        ? <span className={`block text-[11px] ${data.exacto ? 'text-slate-500' : 'text-amber-700'}`}>
            {data.exacto ? `Del ${f_(data.fecha)}` : `${fecha > hoyLima() ? 'Fecha futura' : 'Sin T.C. ese día'}: es el del ${f_(data.fecha)}`} · compra {n(data.compra)} · venta {n(data.venta)}
            {Number(valor) !== Number(propuesto) && !disabled && <button type="button" className="ml-1 font-semibold text-brand-700 underline" onClick={() => { auto.current = propuesto; onChange(propuesto); }}>Usar {n(Number(propuesto))}</button>}
          </span>
        : <span className="block text-[11px] text-amber-700">No hay tipo de cambio registrado para esa fecha: escríbalo o regístrelo en Contabilidad › Tipo de cambio.</span>)}
    </Field>
  );
}

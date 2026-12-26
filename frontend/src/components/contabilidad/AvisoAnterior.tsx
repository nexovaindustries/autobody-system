import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '@/lib/db';
import { MESES } from '@/components/contabilidad/TablaReporte';

/** Un mes con asientos nuevos deja de mostrar lo que se trajo del sistema anterior: se avisa antes de mezclar. */
export default function AvisoAnterior({ periodos }: { periodos: string[] }) {
  const unicos = [...new Set(periodos)].filter(p => /^\d{6}$/.test(p)).sort(), anios = [...new Set(unicos.map(p => p.slice(0, 4)))];
  const { data = [] } = useQuery({ queryKey: ['meses-anterior', anios], enabled: anios.length > 0, queryFn: async () => (await Promise.all(anios.map(async a => ((await rpc<number[] | null>('meses_sistema_anterior', { p_anio: Number(a) })) ?? []).map(m => `${a}${String(m).padStart(2, '0')}`)))).flat() });
  const choca = unicos.filter(p => data.includes(p));
  if (!choca.length) return null;
  return <p className="rounded-lg border border-red-300 bg-red-50 text-red-800 p-3 text-sm my-3"><b>Cuidado:</b> {choca.map(p => `${MESES[Number(p.slice(4)) - 1].toLowerCase()} ${p.slice(0, 4)}`).join(', ')} todavía se {choca.length > 1 ? 'muestran' : 'muestra'} con los datos del sistema anterior. Al registrar aquí el primer asiento de ese mes, los reportes pasan a leer solo lo de este sistema y lo anterior de ese mes deja de verse hasta hacer el traspaso.</p>;
}

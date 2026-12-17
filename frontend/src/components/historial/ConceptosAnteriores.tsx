import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const TIPOS: [string, string][] = [['', 'Todos'], ['PL', 'Planchado'], ['PI', 'Pintura'], ['PA', 'Paños'], ['ME', 'Mecánica'], ['EL', 'Electricidad'], ['RE', 'Repuestos'], ['AD', 'Adicionales']];

/** Catálogo de conceptos del sistema anterior (consulta). */
export default function ConceptosAnteriores() {
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const { data: filas = [], isFetching } = useQuery({
    queryKey: ['baremo-conceptos', q, tipo],
    queryFn: async () => {
      let c = supabase.from('baremo_conceptos').select('codigo, tipo_nombre, descripcion, unidad, niveles, liviano, pesado').order('descripcion').limit(100);
      if (tipo) c = c.eq('tipo', tipo);
      if (q.trim()) c = c.ilike('descripcion', `%${q.trim().replace(/[%,()]/g, ' ')}%`);
      return (await c).data ?? [];
    },
  });
  return (
    <div className="card p-4 mt-6">
      <h2 className="font-semibold text-slate-800">Conceptos del sistema anterior</h2>
      <p className="text-xs text-slate-500 mb-3">2,925 conceptos del baremo que usaba el taller (niveles 1-4 = valores por nivel de daño). Solo consulta.</p>
      <div className="flex flex-wrap gap-2 mb-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Buscar concepto…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <select className="select w-44" value={tipo} onChange={e => setTipo(e.target.value)}>{TIPOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <p className="text-xs text-slate-500 mb-2">{isFetching ? 'Buscando…' : `${filas.length}${filas.length === 100 ? '+' : ''} concepto(s)`}</p>
      <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-900"><tr className="text-left text-xs text-slate-500 border-b">
            {['Código', 'Tipo', 'Descripción', 'Unidad', 'Niv. 1', 'Niv. 2', 'Niv. 3', 'Niv. 4', 'Uso'].map(h => <th key={h} className="py-2 px-2">{h}</th>)}</tr></thead>
          <tbody>
            {(filas as any[]).map(c => (
              <tr key={c.codigo} className="border-b border-surface-800">
                <td className="py-1.5 px-2 font-mono text-xs">{c.codigo}</td>
                <td className="py-1.5 px-2 text-xs">{c.tipo_nombre}</td>
                <td className="py-1.5 px-2">{c.descripcion}</td>
                <td className="py-1.5 px-2 text-xs">{c.unidad ?? ''}</td>
                {[0, 1, 2, 3].map(i => <td key={i} className="py-1.5 px-2 text-right font-mono text-xs">{Number(c.niveles?.[i] ?? 0) || ''}</td>)}
                <td className="py-1.5 px-2 text-xs">{[c.liviano && 'Liviano', c.pesado && 'Pesado'].filter(Boolean).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

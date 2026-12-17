import ConceptosAnteriores from '@/components/historial/ConceptosAnteriores';
import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Save, RotateCcw } from 'lucide-react';
import { INTERVENTION_LABELS } from '@autobody/shared';
import { api } from '@/lib/api';
import { Baremo, CATEGORIAS, DEFAULT_BAREMO, TIPOS_TRABAJO, mergeBaremo } from '@/lib/baremo';

export default function BaremoPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<{ success: boolean; data: Baremo }>({
    queryKey: ['baremo'],
    queryFn: () => api.get('/settings/baremo').then(r => r.data),
  });

  const [form, setForm] = useState<Baremo>(DEFAULT_BAREMO);
  useEffect(() => { if (data?.data) setForm(data.data); }, [data]);

  const mutation = useMutation({
    mutationFn: (b: Baremo) => api.patch('/settings/baremo', b).then(r => r.data),
    onSuccess: () => {
      toast.success('Baremo guardado');
      queryClient.invalidateQueries({ queryKey: ['baremo'] });
    },
    onError: () => toast.error('No se pudo guardar el baremo'),
  });

  const setHora = (cat: string, tipo: string, v: string) =>
    setForm(p => ({ ...p, horas: { ...p.horas, [cat]: { ...(p.horas as any)[cat], [tipo]: v === '' ? 0 : Number(v) } } }));

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Baremo de Horas Hombre</h1>
          <p className="text-slate-500 text-sm mt-1 max-w-2xl">
            Horas que toma cada trabajo según el tipo de pieza. Al armar una proforma, cada ítem toma
            sus horas de esta tabla y la mano de obra se calcula como horas × valor hora.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-secondary gap-2"
            onClick={() => { setForm(mergeBaremo(null)); toast('Valores de referencia cargados. Guarda para aplicarlos.'); }}
          >
            <RotateCcw size={16} /> Valores de referencia
          </button>
          <button type="button" className="btn-primary gap-2" disabled={mutation.isPending || isLoading} onClick={() => mutation.mutate(form)}>
            <Save size={16} /> {mutation.isPending ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </div>

      <div className="card p-4 mb-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-3">
          <span className="label mb-0">Valor hora hombre</span>
          <span className="text-slate-500 text-sm">S/.</span>
          <input
            type="number"
            min="0"
            step="any"
            className="input w-28 text-right"
            value={form.valorHora}
            onChange={e => setForm(p => ({ ...p, valorHora: Number(e.target.value) }))}
          />
        </label>
        <p className="text-xs text-slate-500">Se propone en cada proforma nueva; ahí se puede cambiar para un caso puntual.</p>
      </div>

      <div className="card p-4 mb-4">
        <p className="label">Factor por nivel de daño</p>
        <p className="text-xs text-slate-500 mb-3">
          Multiplica las horas de Planchado, Masilla y pintura y Reparación según el daño. Pérdida cotiza la pieza como Reemplazo.
        </p>
        <div className="flex flex-wrap gap-4">
          {(['LEVE', 'MODERADO', 'FUERTE'] as const).map(k => (
            <label key={k} className="flex items-center gap-2 text-sm text-slate-700">
              <span className="w-20">{k === 'LEVE' ? 'Leve' : k === 'MODERADO' ? 'Moderado' : 'Fuerte'}</span>
              <span className="text-slate-400">×</span>
              <input
                type="number" min="0" step="any"
                className="input w-24 text-right"
                value={form.factores[k]}
                onChange={e => setForm(p => ({ ...p, factores: { ...p.factores, [k]: Number(e.target.value) } }))}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700">
              <th className="text-left px-4 py-3 text-xs text-slate-500 uppercase font-semibold min-w-[220px]">Tipo de pieza</th>
              {TIPOS_TRABAJO.map(t => (
                <th key={t} className="text-right px-3 py-3 text-xs text-slate-500 uppercase font-semibold">
                  {(INTERVENTION_LABELS as any)[t] ?? t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CATEGORIAS.map(c => (
              <tr key={c.id} className="table-row">
                <td className="px-4 py-2">
                  <p className="font-semibold text-slate-800 text-sm">{c.label}</p>
                  <p className="text-[11px] text-slate-500">{c.ejemplo}</p>
                </td>
                {TIPOS_TRABAJO.map(t => (
                  <td key={t} className="px-3 py-2 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="bg-surface-800 border border-surface-700 rounded px-2 py-1.5 text-xs text-right w-16 min-h-[36px] text-slate-800"
                      value={form.horas[c.id][t]}
                      onChange={e => setHora(c.id, t, e.target.value)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500 mt-3">
        Valores en horas (0.5 = media hora). Los de referencia son un punto de partida: ajústalos a la tabla
        oficial que use el taller o la aseguradora.
      </p>
      <ConceptosAnteriores />
    </div>
  );
}

import React from 'react';

/** Los que elige el taller a diario van directo; el resto se busca por grupo. */
const DIRECTOS = [
  { label: 'La Positiva', clave: 'positiva' }, { label: 'Pacífico', clave: 'pacifico' },
  { label: 'Rímac', clave: 'rimac' }, { label: 'Mapfre', clave: 'mapfre' },
];
const OTROS = [
  { id: 'SEGURO', label: 'Otro seguro' }, { id: 'RENTING', label: 'Renting' }, { id: 'MINERIA', label: 'Minería / empresa' },
];
const ETIQUETA: Record<string, string> = { SEGURO: 'Cía. de seguro *', RENTING: 'Flota / renting *', MINERIA: 'Empresa *' };
const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const directoDe = (nombre?: string) => DIRECTOS.find(d => normal(nombre ?? '').includes(d.clave));

/** Tipo de cliente: Particular, La Positiva, Pacífico, Rímac o Mapfre en un solo paso.
 *  Por dentro sigue siendo tipo (SEGURO, RENTING…) + quién paga, que es lo que usan las tarifas y los reportes. */
export default function SelectorCliente({ tipo, aseguradora, pagadores, onChange }: {
  tipo: string; aseguradora: string; pagadores: any[]; onChange: (tipo: string, aseguradora: string) => void;
}) {
  const directo = tipo === 'SEGURO' ? directoDe(aseguradora) : undefined;
  const valor = tipo === 'PARTICULAR' ? 'PARTICULAR' : directo ? `D:${directo.clave}` : tipo;
  const elegir = (v: string) => {
    if (v === 'PARTICULAR') return onChange('PARTICULAR', 'Particular');
    const d = v.startsWith('D:') ? DIRECTOS.find(x => x.clave === v.slice(2)) : undefined;
    if (!d) return onChange(v, '');
    onChange('SEGURO', pagadores.find(p => p.tipo === 'SEGURO' && directoDe(p.nombre) === d)?.nombre ?? d.label);
  };
  const lista = pagadores.filter(p => tipo === 'MINERIA' ? ['MINERIA', 'EMPRESA'].includes(p.tipo) : p.tipo === tipo && !(tipo === 'SEGURO' && directoDe(p.nombre))).map(p => p.nombre);
  // Un pagador que ya no está activo se sigue mostrando al corregir
  if (aseguradora && !lista.includes(aseguradora)) lista.unshift(aseguradora);
  return (
    <>
      <label className="block"><span className="label">Tipo de cliente *</span>
        <select className="select" value={valor} onChange={e => elegir(e.target.value)}>
          <option value="PARTICULAR">Particular</option>
          {DIRECTOS.map(d => <option key={d.clave} value={`D:${d.clave}`}>{d.label}</option>)}
          <optgroup label="Otros">{OTROS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>
        </select></label>
      {tipo !== 'PARTICULAR' && !directo && (
        <label className="block"><span className="label">{ETIQUETA[tipo] ?? 'Paga *'}</span>
          <select className="select" value={aseguradora} onChange={e => onChange(tipo, e.target.value)}>
            <option value="">Elegir…</option>{lista.map(n => <option key={n} value={n}>{n}</option>)}
          </select></label>
      )}
    </>
  );
}

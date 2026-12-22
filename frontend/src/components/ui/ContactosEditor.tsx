import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Contacto, CONTACTO_VACIO } from '@/lib/contacto';

/** Lista de contactos de la empresa / aseguradora: se pueden agregar los que hagan falta. */
export default function ContactosEditor({ value, onChange, className = '' }: { value: Contacto[]; onChange: (v: Contacto[]) => void; className?: string }) {
  const filas = value.length ? value : [{ ...CONTACTO_VACIO }];
  const cambiar = (i: number, campo: keyof Contacto, v: string) => onChange(filas.map((c, j) => (j === i ? { ...c, [campo]: v } : c)));
  const quitar = (i: number) => onChange(filas.filter((_, j) => j !== i));
  return (
    <div className={`rounded-lg border border-surface-700 p-3 ${className}`}>
      <div className="flex items-center justify-between mb-2">
        <p className="label mb-0">Contactos de la empresa / aseguradora</p>
        <button type="button" className="text-xs font-semibold text-brand-700 flex items-center gap-1 min-h-[32px]" onClick={() => onChange([...filas, { ...CONTACTO_VACIO }])}>
          <Plus size={14} /> Agregar contacto
        </button>
      </div>
      <div className="flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {filas.map((c, i) => (
            <motion.div key={i} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              className="grid grid-cols-1 sm:grid-cols-[1.3fr_1fr_0.9fr_1.2fr_auto] gap-2 items-center">
              <input className="input" placeholder="Nombre" value={c.nombre} onChange={e => cambiar(i, 'nombre', e.target.value)} aria-label={`Nombre del contacto ${i + 1}`} />
              <input className="input" placeholder="Cargo (perito, ejecutivo…)" value={c.cargo} onChange={e => cambiar(i, 'cargo', e.target.value)} aria-label={`Cargo del contacto ${i + 1}`} />
              <input className="input" placeholder="Número" inputMode="tel" value={c.telefono} onChange={e => cambiar(i, 'telefono', e.target.value)} aria-label={`Número del contacto ${i + 1}`} />
              <input className="input" placeholder="Correo" type="email" value={c.email} onChange={e => cambiar(i, 'email', e.target.value)} aria-label={`Correo del contacto ${i + 1}`} />
              <button type="button" className="w-10 h-10 flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10 disabled:opacity-30 justify-self-end"
                onClick={() => quitar(i)} disabled={filas.length === 1 && !Object.values(c).some(Boolean)} aria-label={`Quitar contacto ${i + 1}`}>
                <Trash2 size={16} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

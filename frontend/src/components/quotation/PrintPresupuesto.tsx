import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { leerSetting } from '@/lib/db';
import { NIVEL_LABEL } from '@/lib/baremo';
import LogoImpreso from '@/components/ui/LogoImpreso';
import { contactosTexto } from '@/lib/contacto';

/** Presupuesto en formato AB-OP-F-02 (proformas por secciones, formato 3). */
export default function PrintPresupuesto({ q }: { q: any }) {
  const { data: empresa } = useQuery({
    queryKey: ['empresa'],
    queryFn: () => leerSetting<any>('empresa', { razon_social: 'AUTOBODY SAC', ruc: '', direccion: 'Av. Aviación Km. 6 Interior, Cerro Colorado - Arequipa' }),
    staleTime: 10 * 60 * 1000,
  });
  const usd = q.moneda === 'USD';
  const sim = usd ? 'US$' : 'S/.';
  const f2 = (v: any) => Number(v || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const items: any[] = [...(q.items || [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  // Tiempo por área en días de 6 HH (cada paño de pintura cuenta 3 h)
  const hh = (s: string) => items.filter(i => i.seccion === s).reduce((a, i) => a + Number(i.horasHombre || 0), 0);
  const hhPintura = items.filter(i => i.seccion === 'PINTURA').reduce((a, i) => a + Number(i.panos || 0), 0) * 3;
  const tiempos = ([['Planchado', hh('PLANCHADO')], ['Pintura', hhPintura], ['Mecánica', hh('MECANICA')]] as [string, number][])
    .filter(([, h]) => h > 0).map(([area, h]) => ({ area, dias: Math.ceil(h / 6) }));
  const sec = (s: string) => items.filter(i => i.seccion === s);
  const sub = (s: string) => sec(s).reduce((a, i) => a + Number(i.subtotal || 0), 0);
  const numero = q.numero_ot ? String(q.numero_ot).padStart(6, '0') : q.numero;
  const fechaDoc = new Date(q.createdAt).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const fotos = (q.fotos || []).filter((f: any) => f.url);
  const th = 'border border-gray-400 px-2 py-1 text-left font-bold bg-gray-100';
  const td = 'border border-gray-300 px-2 py-1';

  const Encabezado = ({ titulo }: { titulo: string }) => (
    <tr><td colSpan={8} className="border border-gray-400 bg-sky-100 px-2 py-1 font-bold text-[11px] uppercase">{titulo}</td></tr>
  );
  const Subtotal = ({ s, span }: { s: string; span: number }) => (
    <tr><td colSpan={span} className="border border-gray-300 px-2 py-1 text-right font-semibold">Sub Total</td>
      <td className="border border-gray-300 px-2 py-1 text-right font-mono font-bold">{f2(sub(s))}</td></tr>
  );

  return (
    <div className="print-only hidden print:block w-full max-w-[800px] mx-auto p-6 text-black bg-white font-sans text-[11px]">
      {/* Encabezado AB-OP-F-02 */}
      <table className="w-full border-collapse mb-3">
        <tbody>
          <tr>
            <td rowSpan={5} className="border border-gray-400 w-1/4 p-2 text-center align-middle">
              <LogoImpreso alto={64} className="mx-auto" />
            </td>
            <td className="border border-gray-400 text-center font-bold">FORMATO</td>
            <td className="border border-gray-400 px-2 font-semibold w-28">CÓDIGO:</td>
            <td className="border border-gray-400 px-2 w-28">AB-OP-F-02</td>
          </tr>
          <tr>
            <td rowSpan={4} className="border border-gray-400 text-center text-xl font-black tracking-wide">PRESUPUESTO</td>
            <td className="border border-gray-400 px-2 font-semibold">FECHA</td><td className="border border-gray-400 px-2">{fechaDoc}</td>
          </tr>
          <tr><td className="border border-gray-400 px-2 font-semibold">VERSIÓN</td><td className="border border-gray-400 px-2">1</td></tr>
          <tr><td className="border border-gray-400 px-2 font-semibold">REVISADO POR:</td><td className="border border-gray-400 px-2">Jefe de taller</td></tr>
          <tr><td className="border border-gray-400 px-2 font-semibold">APROBADO POR:</td><td className="border border-gray-400 px-2">GG</td></tr>
        </tbody>
      </table>

      <p className="text-center text-base font-black mb-2">PRESUPUESTO N° {numero}</p>
      {q.editado_at && <p className="text-center text-[10px] -mt-1 mb-2">Corregido el {new Date(q.editado_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}. Reemplaza a las versiones anteriores.</p>}
      {String(q.numero).startsWith('PROV-') && <p className="text-center text-[10px] -mt-1 mb-2">{q.numero_ot ? `Código ${q.numero}. ` : ''}Número provisional: el definitivo se asigna al registrarse en el sistema.</p>}

      <table className="w-full border-collapse mb-3">
        <tbody>
          <tr><td className={td + ' font-semibold w-24'}>Placa:</td><td className={td + ' font-mono font-bold'}>{q.vehiculo?.placa}</td>
            <td className={td + ' font-semibold w-28'}>Cliente:</td><td className={td}>{q.cliente?.nombre}</td></tr>
          <tr><td className={td + ' font-semibold'}>Marca:</td><td className={td}>{q.vehiculo?.marca}</td>
            <td className={td + ' font-semibold'}>Contacto:</td><td className={td}>{contactosTexto(q.contacto).length ? contactosTexto(q.contacto).map((c, i) => <div key={i}>{c}</div>) : q.cliente?.nombre}</td></tr>
          <tr><td className={td + ' font-semibold'}>Modelo:</td><td className={td}>{q.vehiculo?.modelo}</td>
            <td className={td + ' font-semibold'}>Celular:</td><td className={td}>{q.cliente?.telefono}</td></tr>
          <tr><td className={td + ' font-semibold'}>Kilometraje:</td><td className={td}>{q.vehiculo?.kilometraje ?? '—'}</td>
            <td className={td + ' font-semibold'}>Fecha:</td><td className={td}>{fechaDoc}</td></tr>
          <tr><td className={td + ' font-semibold'}>Color:</td><td className={td}>{q.vehiculo?.color ?? '—'}</td>
            <td className={td + ' font-semibold'}>Cía. de seguro:</td><td className={td}>{q.aseguradora}{q.empresa_flota ? ` / ${q.empresa_flota}` : ''}{q.numeroSiniestro ? ` · Sin. ${q.numeroSiniestro}` : ''}</td></tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mb-1">
        <tbody>
          {sec('REPUESTO').length > 0 && (
            <>
              <Encabezado titulo={sec('REPUESTO').some(i => i.usa_alternativo) ? 'Repuestos (incluye alternativos)' : 'Repuestos'} />
              <tr><th className={th + ' w-12'}>Cant.</th><th className={th + ' w-14'}>Medida</th><th className={th} colSpan={4}>Detalle</th><th className={th + ' w-20 text-right'}>Costo Unit.</th><th className={th + ' w-24 text-right'}>Costo Total</th></tr>
              {sec('REPUESTO').map(i => (
                <tr key={i.id}>
                  <td className={td + ' text-right'}>{Number(i.cantidad ?? 1)}</td><td className={td}>{i.medida ?? 'Pza.'}</td>
                  <td className={td} colSpan={4}>{i.descripcion}{i.usa_alternativo ? ' (alternativo)' : ''}</td>
                  <td className={td + ' text-right font-mono'}>{f2(i.usa_alternativo ? i.costo_alternativo : i.costo_unitario)}</td>
                  <td className={td + ' text-right font-mono'}>{f2(i.subtotal)}</td>
                </tr>
              ))}
              <Subtotal s="REPUESTO" span={7} />
            </>
          )}
          {[['PLANCHADO', 'Mano de obra planchado'], ['MECANICA', 'Mano de obra mecánica y eléctrica']].map(([s, t]) => sec(s).length > 0 && (
            <React.Fragment key={s}>
              <Encabezado titulo={t} />
              <tr><th className={th + ' w-12'}>Item</th><th className={th} colSpan={6}>Detalle</th><th className={th + ' text-right'}>Costo Total</th></tr>
              {sec(s).map((i, k) => (
                <tr key={i.id}><td className={td + ' text-center'}>{k + 1}</td>
                  <td className={td} colSpan={6}>{i.descripcion}{i.nivelDanio ? ` · daño ${String((NIVEL_LABEL as any)[i.nivelDanio] || '').toLowerCase()}` : ''}</td>
                  <td className={td + ' text-right font-mono'}>{f2(i.subtotal)}</td></tr>
              ))}
              <Subtotal s={s} span={7} />
            </React.Fragment>
          ))}
          {sec('PINTURA').length > 0 && (
            <>
              <Encabezado titulo="Mano de obra pintura" />
              <tr><th className={th + ' w-12'}>Item</th><th className={th} colSpan={4}>Detalle</th><th className={th + ' w-16 text-right'}>Paño</th><th className={th + ' w-20 text-right'}>Cost. Unit.</th><th className={th + ' text-right'}>Costo Total</th></tr>
              {sec('PINTURA').map((i, k) => (
                <tr key={i.id}><td className={td + ' text-center'}>{k + 1}</td><td className={td} colSpan={4}>{i.descripcion}</td>
                  <td className={td + ' text-right'}>{Number(i.panos || 0).toFixed(2)}</td><td className={td + ' text-right font-mono'}>{f2(i.costo_unitario)}</td>
                  <td className={td + ' text-right font-mono'}>{f2(i.subtotal)}</td></tr>
              ))}
              <Subtotal s="PINTURA" span={7} />
            </>
          )}
        </tbody>
      </table>

      <table className="w-full border-collapse mt-3">
        <tbody>
          {Number(q.descuento) > 0 && <>
            <tr><td className="w-2/3" /><td className={td + ' font-semibold text-right'}>Sub Total</td><td className={td + ' text-right font-mono'}>{sim} {f2(Number(q.subtotal) + Number(q.descuento))}</td></tr>
            <tr><td /><td className={td + ' font-semibold text-right'}>Dscto. corporativo {Number(q.descuento_pct)}%</td><td className={td + ' text-right font-mono'}>− {sim} {f2(q.descuento)}</td></tr>
          </>}
          <tr><td className="w-2/3" /><td className={td + ' font-semibold text-right'}>Valor Venta</td><td className={td + ' text-right font-mono'}>{sim} {f2(q.subtotal)}</td></tr>
          <tr><td /><td className={td + ' font-semibold text-right'}>IGV</td><td className={td + ' text-right font-mono'}>{sim} {f2(q.igv)}</td></tr>
          <tr><td className="text-[10px] italic pr-2">Los montos están expresados en {usd ? 'dólares' : 'soles'} + IGV{usd && Number(q.tipoCambio) > 0 ? ` · T.C. ref. S/. ${Number(q.tipoCambio).toFixed(3)}` : ''}</td>
            <td className={td + ' font-black text-right'}>Precio Venta</td><td className={td + ' text-right font-mono font-black'}>{sim} {f2(q.total)}</td></tr>
        </tbody>
      </table>

      <div className="mt-4 border border-gray-300 rounded p-2 text-[10px] leading-relaxed">
        <p><b>Tiempo estimado:</b> {q.dias_trabajo ?? q.tiempoEstimadoDias} días de trabajo
          {tiempos.length > 0 && <> ({tiempos.map(t => `${t.area} ${t.dias} día${t.dias === 1 ? '' : 's'}`).join(' · ')})</>}
          {Number(q.dias_repuestos) > 0 && <> + {q.dias_repuestos} días de repuestos ({q.origen_repuestos === 'IMPORTACION' ? 'importación' : 'Lima'})</>}
          {Number(q.dias_mecanico) > 0 && <> + {q.dias_mecanico} días en mecánico</>}
          {q.fecha_entrega_estimada && <> · <b>Entrega aproximada:</b> {new Date(q.fecha_entrega_estimada + 'T12:00:00').toLocaleDateString('es-PE')}</>}.
          {' '}<b>Validez:</b> {q.validezDias} días.
          {q.tipo_pintura && <> <b>Pintura:</b> {({ SOLIDO: 'sólido', METALICO: 'metálico', TRICAPA: 'tricapa' } as Record<string, string>)[q.tipo_pintura] ?? q.tipo_pintura}.</>}</p>
        {q.notas && <p className="mt-1"><b>Notas:</b> {q.notas}</p>}
        <p className="mt-1 text-gray-500">{empresa?.razon_social}{empresa?.ruc ? ` · RUC ${empresa.ruc}` : ''} · {empresa?.direccion}</p>
      </div>

      <div className="flex justify-around items-end gap-12 mt-14 text-center">
        <div><div className="w-48 border-b border-gray-500 mb-1" /><p className="font-bold">Jefe de taller</p></div>
        <div><div className="w-48 border-b border-gray-500 mb-1" /><p className="font-bold">Aceptación del cliente / aseguradora</p></div>
      </div>

      {fotos.length > 0 && (
        <div style={{ breakBefore: 'page' }} className="pt-4">
          <p className="font-bold mb-2 uppercase">Anexo fotográfico · Presupuesto N° {numero}</p>
          <div className="grid grid-cols-2 gap-2">
            {fotos.map((f: any, i: number) => (
              <figure key={f.id || i} className="border border-gray-300 p-1" style={{ breakInside: 'avoid' }}>
                <img src={f.url} alt="" className="w-full h-56 object-contain bg-gray-50" />
                <figcaption className="text-[9px] text-gray-600 mt-0.5">Foto {i + 1}{f.zonaLabel ? ` · ${f.zonaLabel}` : ''}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

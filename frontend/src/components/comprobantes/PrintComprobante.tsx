import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { montoEnLetras } from '@/lib/letras';
import LogoImpreso from '@/components/ui/LogoImpreso';

const NOMBRE: Record<string, string> = { '01': 'FACTURA ELECTRÓNICA', '03': 'BOLETA DE VENTA ELECTRÓNICA', '07': 'NOTA DE CRÉDITO ELECTRÓNICA' };
const TIPO_DOC: Record<string, string> = { '6': 'RUC', '1': 'DNI', '4': 'C.E.', '0': 'DOC.' };
const NC_MOTIVO: Record<string, string> = {
  '01': 'Anulación de la operación', '02': 'Anulación por error en el RUC', '03': 'Corrección por error en la descripción', '04': 'Descuento global',
  '05': 'Descuento por ítem', '06': 'Devolución total', '07': 'Devolución por ítem', '09': 'Disminución en el valor', '10': 'Otros conceptos',
};
const f2 = (n: any) => Number(n ?? 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaPe = (d: string) => d ? d.slice(0, 10).split('-').reverse().join('/') : '';

/** Representación impresa del comprobante electrónico (A4), con QR según SUNAT. */
export default function PrintComprobante({ cpe, items, empresa, referencia, cuentaBn }: {
  cpe: any; items: any[]; empresa: any; referencia?: any; cuentaBn?: string;
}) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [qr, setQr] = useState('');
  useEffect(() => { setRoot(document.getElementById('print-root')); }, []);
  useEffect(() => {
    // RUC | TIPO | SERIE | NÚMERO | IGV | TOTAL | FECHA | TIPO DOC. ADQUIRENTE | NÚM. DOC. ADQUIRENTE | HASH |
    const texto = [empresa?.ruc, cpe.tipo, cpe.serie, cpe.numero, f2(cpe.igv).replace(/,/g, ''), f2(cpe.total).replace(/,/g, ''),
      fechaPe(cpe.fecha_emision), cpe.receptor_tipo_doc ?? '', cpe.receptor_doc ?? '', cpe.hash ?? ''].join('|') + '|';
    QRCode.toDataURL(texto, { margin: 0, width: 220, errorCorrectionLevel: 'Q' }).then(setQr).catch(() => setQr(''));
  }, [cpe, empresa]);
  if (!root) return null;
  const sim = cpe.moneda === 'USD' ? 'US$' : 'S/';
  return createPortal(
    <div className="print-only hidden print:block w-full max-w-[800px] mx-auto p-6 text-black bg-white font-sans text-[11px]">
      <div className="flex items-start gap-4 mb-4">
        <div className="flex-1">
          <LogoImpreso alto={64} className="mb-2" />
          <p className="font-bold text-[13px]">{empresa?.razon_social}</p>
          <p>{empresa?.direccion_fiscal || empresa?.direccion}{empresa?.distrito ? ` - ${empresa.distrito}` : ''}{empresa?.departamento ? ` - ${empresa.departamento}` : ''}</p>
          {empresa?.telefono && <p>Teléfono: {empresa.telefono}</p>}
          {empresa?.email && <p>Correo: {empresa.email}</p>}
        </div>
        <div className="border-2 border-black rounded p-3 text-center w-64">
          <p className="font-bold text-[13px]">R.U.C. {empresa?.ruc}</p>
          <p className="font-bold text-[13px] my-1 bg-gray-100 py-1">{NOMBRE[cpe.tipo]}</p>
          <p className="font-bold text-[14px]">{cpe.serie}-{String(cpe.numero).padStart(8, '0')}</p>
        </div>
      </div>

      <table className="w-full mb-3 border border-gray-400">
        <tbody>
          <tr><td className="px-2 py-1 w-36 font-semibold">Señor(es):</td><td className="px-2 py-1">{cpe.receptor_nombre}</td>
            <td className="px-2 py-1 w-32 font-semibold">Fecha de emisión:</td><td className="px-2 py-1 w-28">{fechaPe(cpe.fecha_emision)}</td></tr>
          <tr><td className="px-2 py-1 font-semibold">{TIPO_DOC[cpe.receptor_tipo_doc] ?? 'Documento'}:</td><td className="px-2 py-1">{cpe.receptor_doc || '-'}</td>
            <td className="px-2 py-1 font-semibold">Moneda:</td><td className="px-2 py-1">{cpe.moneda === 'USD' ? 'DÓLARES' : 'SOLES'}</td></tr>
          {cpe.receptor_direccion && <tr><td className="px-2 py-1 font-semibold">Dirección:</td><td className="px-2 py-1" colSpan={3}>{cpe.receptor_direccion}</td></tr>}
          {cpe.tipo === '01' && <tr><td className="px-2 py-1 font-semibold">Forma de pago:</td><td className="px-2 py-1">{cpe.forma_pago === 'CREDITO' ? 'Crédito' : 'Contado'}</td>
            <td className="px-2 py-1 font-semibold">{cpe.fecha_vencimiento ? 'Vencimiento:' : ''}</td><td className="px-2 py-1">{fechaPe(cpe.fecha_vencimiento)}</td></tr>}
          {(cpe.placa || cpe.orden_compra) && <tr><td className="px-2 py-1 font-semibold">Placa:</td><td className="px-2 py-1">{cpe.placa}</td>
            <td className="px-2 py-1 font-semibold">{cpe.orden_compra ? 'Orden de compra:' : ''}</td><td className="px-2 py-1">{cpe.orden_compra}</td></tr>}
          {cpe.tipo === '07' && referencia && <tr><td className="px-2 py-1 font-semibold">Documento que modifica:</td>
            <td className="px-2 py-1">{referencia.tipo === '01' ? 'Factura' : 'Boleta'} {referencia.serie}-{String(referencia.numero).padStart(8, '0')}</td>
            <td className="px-2 py-1 font-semibold">Motivo:</td><td className="px-2 py-1">{NC_MOTIVO[cpe.nc_codigo] ?? cpe.nc_codigo} · {cpe.motivo}</td></tr>}
        </tbody>
      </table>

      <table className="w-full border-collapse mb-3">
        <thead>
          <tr className="bg-gray-100">
            {['Cant.', 'Unidad', 'Descripción', 'V. unitario', 'P. unitario', 'Importe'].map(h => <th key={h} className="border border-gray-400 px-2 py-1 text-left">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {items.map(l => (
            <tr key={l.item}>
              <td className="border border-gray-300 px-2 py-1 text-right">{Number(l.cantidad)}</td>
              <td className="border border-gray-300 px-2 py-1">{l.unidad === 'NIU' ? 'UND' : 'SERV'}</td>
              <td className="border border-gray-300 px-2 py-1">{l.descripcion}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{Number(l.valor_unitario).toFixed(2)}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{(Number(l.total) / Number(l.cantidad)).toFixed(2)}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{f2(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex gap-4">
        <div className="flex-1">
          <p className="font-semibold mb-2">SON: {montoEnLetras(Number(cpe.total), cpe.moneda)}</p>
          {cpe.detraccion_monto > 0 && (
            <p className="mb-2 border border-gray-400 p-2">Operación sujeta al Sistema de Pago de Obligaciones Tributarias (detracción {Number(cpe.detraccion_porcentaje)}%):
              S/ {f2(cpe.detraccion_monto)}{cuentaBn ? ` · Cta. Banco de la Nación ${cuentaBn}` : ''}</p>
          )}
          {cpe.cuotas?.length > 0 && <p className="mb-2">Cuota 1: {sim} {f2(cpe.cuotas[0].monto)} · vence {fechaPe(cpe.cuotas[0].vence)}</p>}
          <div className="flex items-center gap-3 mt-3">
            {qr && <img src={qr} alt="QR" className="w-24 h-24" />}
            <div className="text-[9px] text-gray-700">
              <p>Representación impresa de la {NOMBRE[cpe.tipo]?.toLowerCase()}.</p>
              <p>Consulte su validez en www.sunat.gob.pe</p>
              {cpe.hash && <p className="font-mono mt-1">Resumen: {cpe.hash}</p>}
              {cpe.sunat_estado !== 'ACEPTADO' && <p className="font-bold mt-1">Estado SUNAT: {cpe.sunat_estado}</p>}
            </div>
          </div>
        </div>
        <table className="w-64 border-collapse self-start">
          <tbody>
            <tr><td className="border border-gray-300 px-2 py-1">Op. gravada</td><td className="border border-gray-300 px-2 py-1 text-right">{sim} {f2(cpe.base)}</td></tr>
            <tr><td className="border border-gray-300 px-2 py-1">IGV 18%</td><td className="border border-gray-300 px-2 py-1 text-right">{sim} {f2(cpe.igv)}</td></tr>
            <tr className="font-bold bg-gray-100"><td className="border border-gray-400 px-2 py-1">Importe total</td><td className="border border-gray-400 px-2 py-1 text-right">{sim} {f2(cpe.total)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>,
    root,
  );
}

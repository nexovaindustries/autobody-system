// Prueba local del núcleo SUNAT: lee pfx RC2-40, arma factura y NC, firma, verifica con xml-crypto.
// Necesita: npm i node-forge fflate xml-crypto @xmldom/xmldom, y un pfx de prueba (openssl pkcs12 -export -legacy ...). No usar el certificado real.
// Uso: node prueba.mjs [beta]   (con "beta" envía al ambiente de pruebas de SUNAT con MODDATOS)
import fs from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';

const src = fs.readFileSync('./sunat.ts', 'utf8')
  .replace("'npm:node-forge@1.3.1'", "'node-forge'").replace("'npm:fflate@0.8.2'", "'fflate'");
fs.writeFileSync('./sunat_node.mts', src);
const S = await import('./sunat_node.mts');

const cert = S.leerPfx(fs.readFileSync('./prueba_rc2.pfx').toString('base64'), 'clave123');
console.log('pfx RC2-40 leído:', cert.sujeto, '| vence', cert.vence.toISOString().slice(0, 10));

const empresa = { ruc: '20455385327', razon_social: 'M & T AUTO BODY S.A.C.', nombre_comercial: 'AUTO BODY',
  direccion: 'AV. AVIACION KM. 6', ubigeo: '040104', departamento: 'AREQUIPA', provincia: 'AREQUIPA', distrito: 'CERRO COLORADO' };
const hoy = new Date(Date.now() - 5 * 3600e3).toISOString();
const factura = {
  tipo: '01', serie: 'F001', numero: 999001, fecha: hoy.slice(0, 10), hora: hoy.slice(11, 19), moneda: 'PEN',
  receptor: { tipo_doc: '6', numero: '20100047218', nombre: 'BANCO DE CREDITO DEL PERU' },
  base: 1000, igv: 180, total: 1180, forma_pago: 'CREDITO', cuotas: [{ monto: 1180, vence: '2027-01-30' }], orden_compra: 'OT 12524',
  lineas: [
    { descripcion: 'SERVICIO DE PLANCHADO Y PINTURA - PLACA ABC-123 - O.T. 12524', cantidad: 1, unidad: 'ZZ', valor_unitario: 600, base: 600, igv: 108, total: 708 },
    { descripcion: 'REPUESTOS: PARACHOQUE DELANTERO & SOPORTES <ORIGINAL>', cantidad: 2, unidad: 'NIU', valor_unitario: 200, base: 400, igv: 72, total: 472 },
  ],
};
const nc = {
  tipo: '07', serie: 'FC01', numero: 999001, fecha: factura.fecha, hora: factura.hora, moneda: 'PEN',
  receptor: factura.receptor, base: 100, igv: 18, total: 118, referencia: { tipo: '01', serie: 'F001', numero: 999001 },
  nc_codigo: '09', motivo: 'DESCUENTO POR DEMORA EN ENTREGA',
  lineas: [{ descripcion: 'DESCUENTO SOBRE SERVICIO', cantidad: 1, unidad: 'ZZ', valor_unitario: 100, base: 100, igv: 18, total: 118 }],
};

for (const c of [factura, nc]) {
  const { xml, hash } = S.firmar(S.construirXml(empresa, c), c.tipo, cert);
  fs.writeFileSync(`${S.nombreArchivo(empresa.ruc, c)}.xml`, xml);
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const sigNode = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0];
  const sx = new SignedXml({ publicCert: fs.readFileSync('prueba.crt', 'utf8') });
  sx.loadSignature(sigNode);
  let ok = false, err = '';
  try { ok = sx.checkSignature(xml); } catch (e) { err = e.message; }
  console.log(`${c.serie}-${c.numero}: firma válida según xml-crypto = ${ok}${err ? ' · ' + err : ''} | hash ${hash.slice(0, 12)}… | ${xml.length} bytes`);
}
// Bajas: comunicación (RA) y resumen diario (RC) con respuesta simulada de SUNAT
const comun = { correlativo: 1, fecha_envio: factura.fecha, fecha_documento: factura.fecha, motivo: 'ERROR EN DATOS & MONTO', moneda: 'PEN', base: 1000, igv: 180, total: 1180 };
for (const b of [
  { ...comun, clase: 'RA', tipo: '01', serie: 'F001', numero: 999001, receptor: { tipo_doc: '6', numero: '20100047218' } },
  { ...comun, clase: 'RC', tipo: '07', serie: 'BC01', numero: 5, receptor: { tipo_doc: '1', numero: '12345678' }, referencia: { tipo: '03', serie: 'B001', numero: 9 } },
]) {
  const { xml } = S.firmar(S.construirBaja(empresa, b), b.clase, cert);
  const sx = new SignedXml({ publicCert: fs.readFileSync('prueba.crt', 'utf8') });
  sx.loadSignature(new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0]);
  let ok = false, err = '';
  try { ok = sx.checkSignature(xml); } catch (e) { err = e.message; }
  const env = await S.enviarBaja(empresa, b, { solUsuario: 'X', solClave: 'Y', endpoint: 'http://x' }, cert, async () => new Response('<r><ticket>123</ticket></r>'));
  const est = async (c) => (await S.consultarTicket(empresa.ruc, '123', { solUsuario: 'X', solClave: 'Y', endpoint: 'http://x' }, async () => new Response(`<r><status><statusCode>${c}</statusCode></status></r>`))).estado;
  console.log(`${S.idBaja(b)}: firma válida = ${ok}${err ? ' · ' + err : ''} | ticket ${env.ticket} | 98 → ${await est('98')} · 0 → ${await est('0')} · 99 → ${await est('99')}`);
}
console.log('letras:', S.montoEnLetras(1180, 'PEN'), '|', S.montoEnLetras(21521.05, 'USD'), '|', S.montoEnLetras(1001000.5, 'PEN'));

if (process.argv[2] === 'beta') {
  const cred = { pfxBase64: '', pfxClave: '', solUsuario: 'MODDATOS', solClave: 'moddatos', endpoint: 'https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService' };
  for (const c of [factura, nc]) {
    const r = await S.enviar(empresa, c, cred, cert);
    console.log(`BETA ${r.nombre}: ${r.estado} · código ${r.codigo} · ${r.descripcion}${r.notas.length ? ' · notas: ' + r.notas.join(' | ') : ''}`);
    if (r.cdrZip) fs.writeFileSync(`R-${r.nombre}.zip`, r.cdrZip);
  }
}

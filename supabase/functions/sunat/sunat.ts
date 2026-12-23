// Núcleo de facturación electrónica SUNAT (SEE - Del contribuyente).
// UBL 2.1, firma XMLDSig RSA-SHA256 (C14N inclusiva, firma envuelta), ZIP y SOAP (sendBill).
// Sin dependencias de Supabase: se prueba igual en Node y corre en la Edge Function (Deno).
import forge from 'npm:node-forge@1.3.1';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'npm:fflate@0.8.2';

// ───────────────────────── Tipos ─────────────────────────
export interface Empresa {
  ruc: string;
  razon_social: string;
  nombre_comercial?: string;
  direccion?: string;
  ubigeo?: string;
  departamento?: string;
  provincia?: string;
  distrito?: string;
}

export interface LineaCpe {
  descripcion: string;
  cantidad: number;
  unidad?: string;          // ZZ servicio, NIU unidad
  valor_unitario: number;   // sin IGV
  base: number;
  igv: number;
  total: number;
  codigo?: string;
}

export interface Comprobante {
  tipo: '01' | '03' | '07';
  serie: string;
  numero: number;
  fecha: string;            // AAAA-MM-DD
  hora: string;             // HH:MM:SS
  moneda: 'PEN' | 'USD';
  receptor: { tipo_doc: string; numero: string; nombre: string; direccion?: string };
  base: number;
  igv: number;
  total: number;
  forma_pago?: 'CONTADO' | 'CREDITO';
  cuotas?: { monto: number; vence: string }[];
  detraccion?: { codigo: string; porcentaje: number; monto_pen: number; cuenta: string };
  orden_compra?: string;
  lineas: LineaCpe[];
  // Nota de crédito
  referencia?: { tipo: '01' | '03'; serie: string; numero: number };
  nc_codigo?: string;       // catálogo 09
  motivo?: string;
}

export interface Credenciales {
  pfxBase64: string;
  pfxClave: string;
  solUsuario: string;       // usuario secundario (sin el RUC)
  solClave: string;
  endpoint: string;
}

export interface Resultado {
  estado: 'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE' | 'OBSERVADO';
  codigo: string;
  descripcion: string;
  notas: string[];
  hash: string;
  xml: string;
  cdrZip?: Uint8Array;
  nombre: string;
}

// ───────────────────────── XML canónico ─────────────────────────
// Se escribe directamente en forma canónica (C14N 1.0): sin espacios entre nodos,
// atributos ordenados, etiquetas vacías abiertas y cerradas, texto escapado como C14N.
const escTexto = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escAttr = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  .replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');

type Hijo = string | false | null | undefined;
function el(nombre: string, attrs: Record<string, string | number | undefined> | null, ...hijos: Hijo[]): string {
  const a = Object.entries(attrs ?? {}).filter(([, v]) => v !== undefined && v !== '')
    .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => ` ${k}="${escAttr(String(v))}"`).join('');
  return `<${nombre}${a}>${hijos.filter(Boolean).join('')}</${nombre}>`;
}
const t = (nombre: string, texto: string | number, attrs?: Record<string, string | number | undefined>) => el(nombre, attrs ?? null, escTexto(String(texto)));

const NS_COMUNES = {
  'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  'xmlns:ds': 'http://www.w3.org/2000/09/xmldsig#',
  'xmlns:ext': 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
};
type TipoXml = Comprobante['tipo'] | 'RA' | 'RC';
const NS_SAC = 'urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1';
const NS_RAIZ: Record<TipoXml, string> = { RA: 'urn:sunat:names:specification:ubl:peru:schema:xsd:VoidedDocuments-1', RC: 'urn:sunat:names:specification:ubl:peru:schema:xsd:SummaryDocuments-1',
  '01': 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2', '03': 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2', '07': 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2' };

// Declaraciones en orden C14N: primero xmlns, luego xmlns:prefijo en orden alfabético
function declaraciones(tipo: TipoXml): string {
  const ns = tipo === 'RA' || tipo === 'RC' ? { ...NS_COMUNES, 'xmlns:sac': NS_SAC } : NS_COMUNES;
  const pares: [string, string][] = [['xmlns', NS_RAIZ[tipo]], ...Object.entries(ns).sort(([a], [b]) => (a < b ? -1 : 1))];
  return pares.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
}

// ───────────────────────── Utilidades ─────────────────────────
const m2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const dec = (n: number, max = 10) => {
  const s = Number(n).toFixed(max).replace(/0+$/, '').replace(/\.$/, '');
  return s.includes('.') && s.split('.')[1].length < 2 ? Number(n).toFixed(2) : (s.includes('.') ? s : Number(n).toFixed(2));
};
// Texto para SUNAT: sin caracteres de control
const limpio = (s: string) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();

const UNIDADES = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE',
  'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIUNO', 'VEINTIDOS', 'VEINTITRES', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISEIS',
  'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];
function menorMil(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  const c = Math.floor(n / 100), r = n % 100;
  const resto = r < 30 ? UNIDADES[r] : DECENAS[Math.floor(r / 10)] + (r % 10 ? ' Y ' + UNIDADES[r % 10] : '');
  return [CENTENAS[c], resto].filter(Boolean).join(' ');
}
export function enLetras(n: number): string {
  if (n === 0) return 'CERO';
  const millones = Math.floor(n / 1_000_000), miles = Math.floor((n % 1_000_000) / 1000), resto = n % 1000;
  const partes: string[] = [];
  if (millones) partes.push(millones === 1 ? 'UN MILLON' : `${menorMil(millones).replace(/UNO$/, 'UN')} MILLONES`);
  if (miles) partes.push(miles === 1 ? 'MIL' : `${menorMil(miles).replace(/UNO$/, 'UN')} MIL`);
  if (resto) partes.push(menorMil(resto));
  return partes.join(' ');
}
export function montoEnLetras(total: number, moneda: string): string {
  const entero = Math.floor(Math.round(total * 100) / 100);
  const cent = Math.round((total - entero) * 100);
  return `${enLetras(entero)} CON ${String(cent).padStart(2, '0')}/100 ${moneda === 'USD' ? 'DOLARES AMERICANOS' : 'SOLES'}`;
}

export const nombreArchivo = (ruc: string, c: Pick<Comprobante, 'tipo' | 'serie' | 'numero'>) => `${ruc}-${c.tipo}-${c.serie}-${c.numero}`;

// ───────────────────────── UBL 2.1 ─────────────────────────
function esquemaIgv() {
  return el('cac:TaxScheme', null,
    t('cbc:ID', '1000', { schemeAgencyName: 'PE:SUNAT', schemeName: 'Codigo de tributos', schemeURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo05' }),
    t('cbc:Name', 'IGV'), t('cbc:TaxTypeCode', 'VAT'));
}

function proveedor(e: Empresa): string {
  return el('cac:AccountingSupplierParty', null, el('cac:Party', null,
    el('cac:PartyIdentification', null, t('cbc:ID', e.ruc, { schemeAgencyName: 'PE:SUNAT', schemeID: '6', schemeName: 'Documento de Identidad', schemeURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06' })),
    el('cac:PartyName', null, t('cbc:Name', limpio(e.nombre_comercial || e.razon_social))),
    el('cac:PartyLegalEntity', null,
      t('cbc:RegistrationName', limpio(e.razon_social)),
      el('cac:RegistrationAddress', null,
        e.ubigeo && t('cbc:ID', e.ubigeo, { schemeAgencyName: 'PE:INEI', schemeName: 'Ubigeos' }),
        t('cbc:AddressTypeCode', '0000', { listAgencyName: 'PE:SUNAT', listName: 'Establecimientos anexos' }),
        e.provincia && t('cbc:CityName', limpio(e.provincia)),
        e.departamento && t('cbc:CountrySubentity', limpio(e.departamento)),
        e.distrito && t('cbc:District', limpio(e.distrito)),
        e.direccion && el('cac:AddressLine', null, t('cbc:Line', limpio(e.direccion))),
        el('cac:Country', null, t('cbc:IdentificationCode', 'PE', { listAgencyName: 'United Nations Economic Commission for Europe', listID: 'ISO 3166-1', listName: 'Country' }))))));
}

function cliente(c: Comprobante): string {
  const r = c.receptor;
  return el('cac:AccountingCustomerParty', null, el('cac:Party', null,
    el('cac:PartyIdentification', null, t('cbc:ID', r.numero || '-', { schemeAgencyName: 'PE:SUNAT', schemeID: r.tipo_doc, schemeName: 'Documento de Identidad', schemeURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06' })),
    el('cac:PartyLegalEntity', null,
      t('cbc:RegistrationName', limpio(r.nombre) || 'CLIENTES VARIOS'),
      r.direccion && el('cac:RegistrationAddress', null, el('cac:AddressLine', null, t('cbc:Line', limpio(r.direccion)))))));
}

function firmante(e: Empresa): string {
  return el('cac:Signature', null,
    t('cbc:ID', 'SignatureSP'),
    el('cac:SignatoryParty', null,
      el('cac:PartyIdentification', null, t('cbc:ID', e.ruc)),
      el('cac:PartyName', null, t('cbc:Name', limpio(e.razon_social)))),
    el('cac:DigitalSignatureAttachment', null, el('cac:ExternalReference', null, t('cbc:URI', '#SignatureSP'))));
}

function totalImpuestos(c: Comprobante): string {
  const cur = { currencyID: c.moneda };
  return el('cac:TaxTotal', null,
    t('cbc:TaxAmount', m2(c.igv), cur),
    el('cac:TaxSubtotal', null,
      t('cbc:TaxableAmount', m2(c.base), cur),
      t('cbc:TaxAmount', m2(c.igv), cur),
      el('cac:TaxCategory', null, esquemaIgv())));
}

function totales(c: Comprobante): string {
  const cur = { currencyID: c.moneda };
  return el('cac:LegalMonetaryTotal', null,
    t('cbc:LineExtensionAmount', m2(c.base), cur),
    t('cbc:TaxInclusiveAmount', m2(c.total), cur),
    t('cbc:PayableAmount', m2(c.total), cur));
}

function linea(c: Comprobante, l: LineaCpe, i: number): string {
  const cur = { currencyID: c.moneda };
  const nc = c.tipo === '07';
  const precioConIgv = l.cantidad ? l.total / l.cantidad : l.total;
  return el(nc ? 'cac:CreditNoteLine' : 'cac:InvoiceLine', null,
    t('cbc:ID', i + 1),
    t(nc ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', dec(l.cantidad, 4),
      { unitCode: l.unidad || 'ZZ', unitCodeListAgencyName: 'United Nations Economic Commission for Europe', unitCodeListID: 'UN/ECE rec 20' }),
    t('cbc:LineExtensionAmount', m2(l.base), cur),
    el('cac:PricingReference', null, el('cac:AlternativeConditionPrice', null,
      t('cbc:PriceAmount', dec(precioConIgv, 6), cur),
      t('cbc:PriceTypeCode', '01', { listAgencyName: 'PE:SUNAT', listName: 'Tipo de Precio', listURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo16' }))),
    el('cac:TaxTotal', null,
      t('cbc:TaxAmount', m2(l.igv), cur),
      el('cac:TaxSubtotal', null,
        t('cbc:TaxableAmount', m2(l.base), cur),
        t('cbc:TaxAmount', m2(l.igv), cur),
        el('cac:TaxCategory', null,
          t('cbc:Percent', '18'),
          t('cbc:TaxExemptionReasonCode', '10', { listAgencyName: 'PE:SUNAT', listName: 'Afectacion del IGV', listURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo07' }),
          esquemaIgv()))),
    el('cac:Item', null,
      t('cbc:Description', limpio(l.descripcion).slice(0, 500) || 'SERVICIO'),
      l.codigo && el('cac:SellersItemIdentification', null, t('cbc:ID', limpio(l.codigo)))),
    el('cac:Price', null, t('cbc:PriceAmount', dec(l.valor_unitario, 6), cur)));
}

function formaPago(c: Comprobante): string {
  const cur = { currencyID: c.moneda };
  if (c.tipo !== '01') return '';
  if (c.forma_pago !== 'CREDITO' || !c.cuotas?.length) {
    return el('cac:PaymentTerms', null, t('cbc:ID', 'FormaPago'), t('cbc:PaymentMeansID', 'Contado'));
  }
  const neto = c.cuotas.reduce((a, q) => a + q.monto, 0);
  return el('cac:PaymentTerms', null, t('cbc:ID', 'FormaPago'), t('cbc:PaymentMeansID', 'Credito'), t('cbc:Amount', m2(neto), cur))
    + c.cuotas.map((q, i) => el('cac:PaymentTerms', null, t('cbc:ID', 'FormaPago'), t('cbc:PaymentMeansID', `Cuota${String(i + 1).padStart(3, '0')}`),
      t('cbc:Amount', m2(q.monto), cur), t('cbc:PaymentDueDate', q.vence))).join('');
}

/** XML del comprobante sin firma (ExtensionContent vacío), ya en forma canónica. */
export function construirXml(e: Empresa, c: Comprobante): string {
  const nc = c.tipo === '07';
  const detr = !nc && c.tipo === '01' && c.detraccion && c.detraccion.monto_pen > 0 && c.detraccion.cuenta ? c.detraccion : null;
  const cuerpo = [
    el('ext:UBLExtensions', null, el('ext:UBLExtension', null, el('ext:ExtensionContent', null))),
    t('cbc:UBLVersionID', '2.1'),
    t('cbc:CustomizationID', '2.0', { schemeAgencyName: 'PE:SUNAT' }),
    t('cbc:ID', `${c.serie}-${c.numero}`),
    t('cbc:IssueDate', c.fecha),
    t('cbc:IssueTime', c.hora),
    !nc && c.tipo === '01' && c.forma_pago === 'CREDITO' && c.cuotas?.length ? t('cbc:DueDate', c.cuotas[c.cuotas.length - 1].vence) : '',
    !nc && t('cbc:InvoiceTypeCode', c.tipo, { listAgencyName: 'PE:SUNAT', listID: detr ? '1001' : '0101', listName: 'Tipo de Documento', listURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01' }),
    t('cbc:Note', montoEnLetras(c.total, c.moneda), { languageLocaleID: '1000' }),
    detr && t('cbc:Note', 'OPERACION SUJETA AL SISTEMA DE PAGO DE OBLIGACIONES TRIBUTARIAS', { languageLocaleID: '2006' }),
    t('cbc:DocumentCurrencyCode', c.moneda, { listAgencyName: 'United Nations Economic Commission for Europe', listID: 'ISO 4217 Alpha', listName: 'Currency' }),
    nc && c.referencia && el('cac:DiscrepancyResponse', null,
      t('cbc:ReferenceID', `${c.referencia.serie}-${c.referencia.numero}`),
      t('cbc:ResponseCode', c.nc_codigo || '01', { listAgencyName: 'PE:SUNAT', listName: 'Tipo de nota de credito', listURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo09' }),
      t('cbc:Description', limpio(c.motivo || 'ANULACION DE LA OPERACION'))),
    !nc && c.orden_compra && limpio(c.orden_compra).replace(/[^A-Za-z0-9-]/g, '') && el('cac:OrderReference', null, t('cbc:ID', limpio(c.orden_compra).replace(/[^A-Za-z0-9-]/g, '').slice(0, 20))),
    nc && c.referencia && el('cac:BillingReference', null, el('cac:InvoiceDocumentReference', null,
      t('cbc:ID', `${c.referencia.serie}-${c.referencia.numero}`),
      t('cbc:DocumentTypeCode', c.referencia.tipo, { listAgencyName: 'PE:SUNAT', listName: 'Tipo de Documento', listURI: 'urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01' }))),
    firmante(e),
    proveedor(e),
    cliente(c),
    detr && el('cac:PaymentMeans', null, t('cbc:ID', 'Detraccion'), t('cbc:PaymentMeansCode', '001'),
      el('cac:PayeeFinancialAccount', null, t('cbc:ID', detr.cuenta))),
    detr && el('cac:PaymentTerms', null, t('cbc:ID', 'Detraccion'), t('cbc:PaymentMeansID', detr.codigo),
      t('cbc:PaymentPercent', dec(detr.porcentaje, 2)), t('cbc:Amount', m2(detr.monto_pen), { currencyID: 'PEN' })),
    formaPago(c),
    totalImpuestos(c),
    totales(c),
    ...c.lineas.map((l, i) => linea(c, l, i)),
  ];
  const raiz = nc ? 'CreditNote' : 'Invoice';
  return `<${raiz}${declaraciones(c.tipo)}>${cuerpo.filter(Boolean).join('')}</${raiz}>`;
}

// ───────────────────────── Certificado y firma ─────────────────────────
export interface Certificado { llave: any; certB64: string; sujeto: string; vence: Date }

/** Abre el .pfx tolerando lo que suele colarse al copiarlo: cabeceras "-----BEGIN …-----" (certutil),
 *  prefijos como "data:…;base64,", doble base64 y bytes de relleno al final. */
function abrirPfx(texto: string, clave: string): any {
  const b64 = (s: string) => s.replace(/-----[^-]+-----/g, '').replace(/^data:[^,]*,/i, '').replace(/[^A-Za-z0-9+/=]/g, '');
  const limpio = b64(texto.trim());
  const candidatos = [limpio];
  const ini = limpio.indexOf('MII');
  if (ini > 0) candidatos.push(limpio.slice(ini));
  let ultimo = '';
  for (const c of candidatos) {
    let der = forge.util.decode64(c);
    if (der.charCodeAt(0) !== 0x30 && /^[A-Za-z0-9+/=\s]+$/.test(der.slice(0, 200))) der = forge.util.decode64(b64(der));
    try {
      return forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der, { parseAllBytes: false }), false, clave);
    } catch (e) {
      ultimo = (e as Error).message;
      if (/password|MAC|decrypt/i.test(ultimo)) throw new Error('La clave del certificado (SUNAT_PFX_CLAVE) no corresponde al .pfx');
    }
  }
  throw new Error(`SUNAT_PFX_BASE64 no es un .pfx en base64: ${texto.length} caracteres, empieza con "${limpio.slice(0, 4)}" ` +
    `y termina con "${limpio.slice(-2)}" (un .pfx suele empezar con "MII"). Detalle: ${ultimo}`);
}

/** Lee el .pfx (incluye el formato antiguo RC2-40 / 3DES que usan los certificados SUNAT). */
export function leerPfx(pfxBase64: string, clave: string): Certificado {
  const p12 = abrirPfx(pfxBase64, clave);
  const llaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certs = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const llave: any = llaves[0]?.key;
  if (!llave) throw new Error('El .pfx no trae la llave privada');
  // El certificado del firmante es el que corresponde a la llave
  const propio = certs.find((b: any) => {
    const pub: any = b.cert?.publicKey;
    return pub && pub.n.equals(llave.n) && pub.e.equals(llave.e);
  }) ?? certs[0];
  if (!propio?.cert) throw new Error('El .pfx no trae el certificado');
  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(propio.cert)).getBytes();
  return {
    llave,
    certB64: forge.util.encode64(certDer),
    sujeto: propio.cert.subject.attributes.map((a: any) => `${a.shortName ?? a.name}=${a.value}`).join(', '),
    vence: propio.cert.validity.notAfter,
  };
}

const sha256B64 = (s: string) => { const md = forge.md.sha256.create(); md.update(s, 'utf8'); return forge.util.encode64(md.digest().getBytes()); };

/** Firma envuelta (enveloped) RSA-SHA256 dentro de ext:ExtensionContent. */
export function firmar(xmlCanonico: string, tipo: TipoXml, cert: Certificado): { xml: string; hash: string } {
  const hueco = '<ext:ExtensionContent></ext:ExtensionContent>';
  if (xmlCanonico.split(hueco).length !== 2) throw new Error('El XML debe tener un único ExtensionContent vacío');
  // Con la transformación enveloped, el digest se calcula sobre el documento sin la firma: justo este XML
  const digest = sha256B64(xmlCanonico);
  const interiorSignedInfo =
    '<ds:CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></ds:CanonicalizationMethod>' +
    '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod>' +
    '<ds:Reference URI=""><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></ds:Transform></ds:Transforms>' +
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>' +
    `<ds:DigestValue>${digest}</ds:DigestValue></ds:Reference>`;
  // C14N inclusiva de un subconjunto: SignedInfo hereda todas las declaraciones de espacio de nombres de sus ancestros
  const signedInfoCanonico = `<ds:SignedInfo${declaraciones(tipo)}>${interiorSignedInfo}</ds:SignedInfo>`;
  const md = forge.md.sha256.create();
  md.update(signedInfoCanonico, 'utf8');
  const valor = forge.util.encode64(cert.llave.sign(md));
  const firma = `<ds:Signature Id="SignatureSP"><ds:SignedInfo>${interiorSignedInfo}</ds:SignedInfo>` +
    `<ds:SignatureValue>${valor}</ds:SignatureValue>` +
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${cert.certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></ds:Signature>`;
  const xml = '<?xml version="1.0" encoding="UTF-8"?>' + xmlCanonico.replace(hueco, `<ext:ExtensionContent>${firma}</ext:ExtensionContent>`);
  return { xml, hash: digest };
}

// ───────────────────────── ZIP y SOAP ─────────────────────────
const aB64 = (u8: Uint8Array) => forge.util.binary.base64.encode(u8);
const deB64 = (s: string) => forge.util.binary.base64.decode(s);

export function comprimir(nombre: string, xml: string): Uint8Array {
  return zipSync({ [`${nombre}.xml`]: strToU8(xml) }, { level: 9 });
}

/** Usuario SOL secundario tal como lo espera SUNAT: sin espacios, en mayúsculas y sin el RUC delante
 *  (en el sobre va RUC + usuario; si se cargó con el RUC incluido, quedaría duplicado). */
export function usuarioSol(ruc: string, usuario: string): string {
  let u = String(usuario ?? '').replace(/\s+/g, '').toUpperCase();
  if (u.startsWith(ruc) && u.length > ruc.length) u = u.slice(ruc.length);
  return u;
}

function sobre(cred: Credenciales, ruc: string, cuerpo: string): string {
  return '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="http://service.sunat.gob.pe" ' +
    'xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">' +
    `<soapenv:Header><wsse:Security><wsse:UsernameToken><wsse:Username>${escTexto(ruc + usuarioSol(ruc, cred.solUsuario))}</wsse:Username>` +
    `<wsse:Password>${escTexto(cred.solClave)}</wsse:Password></wsse:UsernameToken></wsse:Security></soapenv:Header>` +
    `<soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;
}

const entre = (xml: string, etiqueta: string) => {
  const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${etiqueta}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${etiqueta}>`));
  return m ? m[1].trim() : '';
};
const desescapar = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Interpreta el CDR (ApplicationResponse) de SUNAT. */
export function leerCdr(zip: Uint8Array): { codigo: string; descripcion: string; notas: string[] } {
  const archivos = unzipSync(zip);
  const nombre = Object.keys(archivos).find(n => /\.xml$/i.test(n));
  if (!nombre) throw new Error('El CDR no trae XML');
  const xml = strFromU8(archivos[nombre]);
  const respuesta = entre(xml, 'DocumentResponse');
  const notas = [...xml.matchAll(/<cbc:Note[^>]*>([\s\S]*?)<\/cbc:Note>/g)].map(m => desescapar(m[1].trim()));
  return { codigo: entre(respuesta, 'ResponseCode'), descripcion: desescapar(entre(respuesta, 'Description')), notas };
}

/** Clasifica un código de SUNAT: 0 aceptado; 4000+ aceptado con observaciones; 2000-3999 rechazo; resto, reintentar. */
export function clasificar(codigo: string): Resultado['estado'] {
  const n = Number(codigo);
  if (!Number.isFinite(n)) return 'PENDIENTE';
  if (n === 0 || n >= 4000) return 'ACEPTADO';
  if (n >= 2000 && n < 4000) return 'RECHAZADO';
  if (n === 1033) return 'OBSERVADO';   // ya registrado antes: hay que consultar su CDR
  return 'PENDIENTE';
}

/** Prueba el usuario y la clave SOL sin emitir nada: manda un ZIP vacío. SUNAT valida primero el usuario
 *  (0102-0111 = credenciales o perfil) y recién después el archivo (0151-0161 = archivo, o sea, credenciales OK). */
export async function probarCredenciales(ruc: string, cred: Credenciales, fetchFn: typeof fetch = fetch):
  Promise<{ ok: boolean; codigo: string; descripcion: string }> {
  const nombre = `${ruc}-01-F001-1`;
  const zip = zipSync({}, { level: 9 });
  const cuerpo = `<ser:sendBill><fileName>${nombre}.zip</fileName><contentFile>${aB64(zip)}</contentFile></ser:sendBill>`;
  let texto = '';
  try {
    const r = await fetchFn(cred.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=UTF-8', SOAPAction: 'urn:sendBill' }, body: sobre(cred, ruc, cuerpo) });
    texto = await r.text();
  } catch (err) {
    return { ok: false, codigo: 'RED', descripcion: `Sin conexión con SUNAT: ${(err as Error).message}` };
  }
  const faultcode = entre(texto, 'faultcode');
  const faultstring = desescapar(entre(texto, 'faultstring'));
  const codigo = (faultcode.match(/(\d{3,4})\s*$/) || faultstring.match(/^\s*(\d{3,4})/) || [])[1] ?? '';
  const n = Number(codigo);
  if (!codigo) return { ok: false, codigo: 'HTTP', descripcion: `Respuesta inesperada de SUNAT: ${(faultstring || texto).slice(0, 300)}` };
  if (n >= 102 && n <= 111) return { ok: false, codigo, descripcion: faultstring || 'Usuario o clave SOL no aceptados' };
  return { ok: true, codigo, descripcion: `Usuario SOL aceptado (SUNAT rechazó el paquete vacío de prueba: ${faultstring})` };
}

/** Firma, comprime y envía (sendBill). Nunca lanza por un error de SUNAT: lo devuelve clasificado. */
export async function enviar(e: Empresa, c: Comprobante, cred: Credenciales, cert: Certificado, fetchFn: typeof fetch = fetch): Promise<Resultado> {
  const nombre = nombreArchivo(e.ruc, c);
  const { xml, hash } = firmar(construirXml(e, c), c.tipo, cert);
  const zip = comprimir(nombre, xml);
  const cuerpo = `<ser:sendBill><fileName>${nombre}.zip</fileName><contentFile>${aB64(zip)}</contentFile></ser:sendBill>`;
  let texto = '';
  try {
    const r = await fetchFn(cred.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=UTF-8', SOAPAction: 'urn:sendBill' }, body: sobre(cred, e.ruc, cuerpo) });
    texto = await r.text();
  } catch (err) {
    return { estado: 'PENDIENTE', codigo: 'RED', descripcion: `Sin conexión con SUNAT: ${(err as Error).message}`, notas: [], hash, xml, nombre };
  }
  const app = entre(texto, 'applicationResponse');
  if (app) {
    const cdrZip = deB64(app);
    const cdr = leerCdr(cdrZip);
    return { estado: clasificar(cdr.codigo), codigo: cdr.codigo, descripcion: cdr.descripcion, notas: cdr.notas, hash, xml, cdrZip, nombre };
  }
  const faultcode = entre(texto, 'faultcode');
  const faultstring = desescapar(entre(texto, 'faultstring'));
  const codigo = (faultcode.match(/(\d{3,4})\s*$/) || faultstring.match(/^\s*(\d{3,4})/) || [])[1] ?? '';
  if (!faultcode && !faultstring) {
    return { estado: 'PENDIENTE', codigo: 'HTTP', descripcion: `Respuesta inesperada de SUNAT: ${texto.slice(0, 300)}`, notas: [], hash, xml, nombre };
  }
  return { estado: codigo ? clasificar(codigo) : 'PENDIENTE', codigo: codigo || faultcode, descripcion: faultstring || faultcode, notas: [], hash, xml, nombre };
}

// ───────────────────────── Baja de comprobantes ─────────────────────────
// Facturas (y sus notas): comunicación de baja (RA). Boletas (y sus notas): resumen diario (RC) con estado 3 = anular.
// Van por sendSummary, que devuelve un ticket; el resultado se consulta con getStatus.
export interface Baja {
  clase: 'RA' | 'RC';
  correlativo: number;
  fecha_envio: string;       // AAAA-MM-DD
  fecha_documento: string;   // fecha de emisión del comprobante
  tipo: Comprobante['tipo'];
  serie: string;
  numero: number;
  motivo: string;
  // Solo para el resumen diario
  moneda: 'PEN' | 'USD';
  base: number;
  igv: number;
  total: number;
  receptor: { tipo_doc: string; numero: string };
  referencia?: { tipo: '01' | '03'; serie: string; numero: number };
}

export const idBaja = (b: Pick<Baja, 'clase' | 'fecha_envio' | 'correlativo'>) => `${b.clase}-${b.fecha_envio.replace(/-/g, '')}-${b.correlativo}`;

export function construirBaja(e: Empresa, b: Baja): string {
  const ra = b.clase === 'RA', cur = { currencyID: b.moneda };
  const detalle = ra
    ? el('sac:VoidedDocumentsLine', null,
      t('cbc:LineID', 1), t('cbc:DocumentTypeCode', b.tipo), t('sac:DocumentSerialID', b.serie), t('sac:DocumentNumberID', b.numero),
      t('sac:VoidReasonDescription', limpio(b.motivo).slice(0, 100)))
    : el('sac:SummaryDocumentsLine', null,
      t('cbc:LineID', 1), t('cbc:DocumentTypeCode', b.tipo), t('cbc:ID', `${b.serie}-${b.numero}`),
      el('cac:AccountingCustomerParty', null, t('cbc:CustomerAssignedAccountID', b.receptor.numero || '-'), t('cbc:AdditionalAccountID', b.receptor.tipo_doc)),
      b.referencia && el('cac:BillingReference', null, el('cac:InvoiceDocumentReference', null,
        t('cbc:ID', `${b.referencia.serie}-${b.referencia.numero}`), t('cbc:DocumentTypeCode', b.referencia.tipo))),
      el('cac:Status', null, t('cbc:ConditionCode', '3')),
      t('sac:TotalAmount', m2(b.total), cur),
      el('sac:BillingPayment', null, t('cbc:PaidAmount', m2(b.base), cur), t('cbc:InstructionID', '01')),
      el('cac:TaxTotal', null, t('cbc:TaxAmount', m2(b.igv), cur),
        el('cac:TaxSubtotal', null, t('cbc:TaxAmount', m2(b.igv), cur),
          el('cac:TaxCategory', null, el('cac:TaxScheme', null, t('cbc:ID', '1000'), t('cbc:Name', 'IGV'), t('cbc:TaxTypeCode', 'VAT'))))));
  const cuerpo = [
    el('ext:UBLExtensions', null, el('ext:UBLExtension', null, el('ext:ExtensionContent', null))),
    t('cbc:UBLVersionID', '2.0'),
    t('cbc:CustomizationID', ra ? '1.0' : '1.1'),
    t('cbc:ID', idBaja(b)),
    t('cbc:ReferenceDate', b.fecha_documento),
    t('cbc:IssueDate', b.fecha_envio),
    firmante(e),
    el('cac:AccountingSupplierParty', null, t('cbc:CustomerAssignedAccountID', e.ruc), t('cbc:AdditionalAccountID', '6'),
      el('cac:Party', null, el('cac:PartyLegalEntity', null, t('cbc:RegistrationName', limpio(e.razon_social))))),
    detalle,
  ];
  const raiz = ra ? 'VoidedDocuments' : 'SummaryDocuments';
  return `<${raiz}${declaraciones(b.clase)}>${cuerpo.join('')}</${raiz}>`;
}

const falla = (texto: string) => {
  const faultcode = entre(texto, 'faultcode'), faultstring = desescapar(entre(texto, 'faultstring'));
  const codigo = (faultcode.match(/(\d{3,4})\s*$/) || faultstring.match(/^\s*(\d{3,4})/) || [])[1] ?? '';
  return { codigo, descripcion: faultstring || faultcode || `Respuesta inesperada de SUNAT: ${texto.slice(0, 300)}` };
};

/** Envía la baja (sendSummary). Sin ticket y sin rechazo = se vuelve a intentar con el mismo identificador. */
export async function enviarBaja(e: Empresa, b: Baja, cred: Credenciales, cert: Certificado, fetchFn: typeof fetch = fetch):
  Promise<{ ticket: string; codigo: string; descripcion: string; xml: string; nombre: string; rechazada: boolean }> {
  const nombre = `${e.ruc}-${idBaja(b)}`;
  const { xml } = firmar(construirBaja(e, b), b.clase, cert);
  const cuerpo = `<ser:sendSummary><fileName>${nombre}.zip</fileName><contentFile>${aB64(comprimir(nombre, xml))}</contentFile></ser:sendSummary>`;
  let texto = '';
  try {
    const r = await fetchFn(cred.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=UTF-8', SOAPAction: 'urn:sendSummary' }, body: sobre(cred, e.ruc, cuerpo) });
    texto = await r.text();
  } catch (err) {
    return { ticket: '', codigo: 'RED', descripcion: `Sin conexión con SUNAT: ${(err as Error).message}`, xml, nombre, rechazada: false };
  }
  const ticket = entre(texto, 'ticket');
  if (ticket) return { ticket, codigo: '0', descripcion: '', xml, nombre, rechazada: false };
  const f = falla(texto);
  return { ticket: '', ...f, xml, nombre, rechazada: clasificar(f.codigo) === 'RECHAZADO' };
}

/** Consulta el ticket: 98 = en proceso, 0 = aceptado, 99 = con errores (el motivo viene en el CDR). */
export async function consultarTicket(ruc: string, ticket: string, cred: Credenciales, fetchFn: typeof fetch = fetch):
  Promise<{ estado: 'EN_PROCESO' | 'ACEPTADA' | 'RECHAZADA'; codigo: string; descripcion: string; cdrZip?: Uint8Array }> {
  let texto = '';
  try {
    const r = await fetchFn(cred.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=UTF-8', SOAPAction: 'urn:getStatus' },
      body: sobre(cred, ruc, `<ser:getStatus><ticket>${escTexto(ticket)}</ticket></ser:getStatus>`) });
    texto = await r.text();
  } catch (err) {
    return { estado: 'EN_PROCESO', codigo: 'RED', descripcion: `Sin conexión con SUNAT: ${(err as Error).message}` };
  }
  const codigo = entre(texto, 'statusCode');
  if (!codigo) return { estado: 'EN_PROCESO', ...falla(texto) };
  if (Number(codigo) === 98) return { estado: 'EN_PROCESO', codigo, descripcion: 'SUNAT la está procesando' };
  const contenido = entre(texto, 'content');
  let cdrZip: Uint8Array | undefined, cdr = { codigo: '', descripcion: '', notas: [] as string[] };
  try { if (contenido) { cdrZip = deB64(contenido); cdr = leerCdr(cdrZip); } } catch { cdrZip = undefined; }
  // Manda el CDR; sin CDR legible solo vale un 0
  const ok = cdr.codigo ? clasificar(cdr.codigo) === 'ACEPTADO' : Number(codigo) === 0;
  return { estado: ok ? 'ACEPTADA' : 'RECHAZADA', codigo: cdr.codigo || codigo, descripcion: cdr.descripcion || desescapar(contenido).slice(0, 300) || `Código ${codigo}`, cdrZip };
}

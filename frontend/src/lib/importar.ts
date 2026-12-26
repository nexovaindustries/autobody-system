/** Lectura de archivos de otros sistemas (Excel, CSV, txt y zip). Nada se envía: todo ocurre en el equipo. */
const p2 = (v: number | string) => String(v).padStart(2, '0');
export const normal = (s: any) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** "1,234.56", "1.234,56", "(50.00)", "S/ 50-" → número. Vacío o texto → 0. */
export function aNum(v: any): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').trim(); if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^-|-$/.test(s.replace(/[^\d-]/g, ''));
  s = s.replace(/[^\d.,]/g, '');
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c > p) s = /,\d{3}$/.test(s) && p < 0 ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const x = Number(s); return Number.isFinite(x) ? (neg ? -x : x) : 0;
}

const MES3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
/** Fecha peruana (día/mes/año), ISO o número de serie de Excel → AAAA-MM-DD. Lo que no es fecha → ''. */
export function aIso(v: any): string {
  let a = 0, m = 0, d = 0;
  if (typeof v === 'number') {
    if (v < 30000 || v > 80000) return '';
    const x = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000); a = x.getUTCFullYear(); m = x.getUTCMonth() + 1; d = x.getUTCDate();
  } else {
    const s = String(v ?? '').trim(); let r: RegExpExecArray | null;
    if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) [a, m, d] = [+r[1], +r[2], +r[3]];
    else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(s))) [d, m, a] = [+r[1], +r[2], +r[3]];
    else if ((r = /^(\d{1,2})[-/ .]*([a-zA-Z]{3})[a-zA-Z]*\.?[-/ .]*(?:de )?(\d{4}|\d{2})(?!\d)/.exec(s))) { d = +r[1]; m = MES3.indexOf(normal(r[2]).replace('SET', 'SEP')) + 1; a = +r[3]; }
    if (a && a < 100) a += 2000;
  }
  const x = new Date(Date.UTC(a, m - 1, d));
  return a > 1990 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${a}-${p2(m)}-${p2(d)}` : '';
}

/** Primera hoja con datos, como tabla de valores sin formato. */
export async function leerExcel(archivo: File): Promise<any[][]> {
  const XLSX = await import('xlsx');
  const texto = /\.(csv|txt)$/i.test(archivo.name);
  const wb = texto ? XLSX.read(decodificar(new Uint8Array(await archivo.arrayBuffer())), { type: 'string', raw: true }) : XLSX.read(await archivo.arrayBuffer(), { cellDates: false });
  let mejor: any[][] = [];
  for (const n of wb.SheetNames) {
    const g: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: false });
    if (g.length > mejor.length) mejor = g;
  }
  if (!mejor.length) throw new Error('El archivo no trae datos');
  return mejor;
}

/** Los archivos de SUNAT y de los bancos vienen en UTF-8 o en Windows-1252. */
function decodificar(b: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\ufeff/, ''); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** Contenido de los .txt o .csv de un archivo suelto o de un .zip. */
export async function leerTextos(archivo: File): Promise<string[]> {
  const b = new Uint8Array(await archivo.arrayBuffer());
  if (!(b[0] === 0x50 && b[1] === 0x4b)) return [decodificar(b)];
  const XLSX = await import('xlsx');
  const z = XLSX.CFB.read(b as any, { type: 'array' as any });
  const out = z.FileIndex.filter((f: any, i: number) => /\.(txt|csv)$/i.test(z.FullPaths[i] || f.name) && f.content?.length).map((f: any) => decodificar(Uint8Array.from(f.content as any)));
  if (!out.length) throw new Error('El .zip no trae ningún archivo .txt');
  return out;
}

// ───────────── SIRE: Registro de Compras Electrónico ─────────────
export interface CompraSire {
  periodo: string; car: string; fecha: string; vence: string; doc_tipo: string; serie: string; numero: string; tipo_doc: string; ruc: string; razon: string;
  base: number; igv: number; no_gravado: number; total: number; moneda: 'PEN' | 'USD'; tc: number; total_soles: number; igv_pct: number; detraccion: boolean;
  ref_tipo: string; ref_serie: string; ref_numero: string; ref_fecha: string; aviso: string;
}
const CAMPOS_SIRE: Record<string, RegExp> = {
  periodo: /^PERIODO/, car: /^CAR SUNAT|^CAR$/, fecha: /^FECHA (DE )?EMISION( DEL? .*)?$/, vence: /^FECHA (DE )?(VCTO|VENC)/, doc_tipo: /^TIPO (CP|DE CP|COMPROBANTE)/, serie: /^SERIE (DEL )?(CDP|CP)( DOC)?/, numero: /^NRO CP|^NUMERO (DEL )?CP/,
  tipo_doc: /^TIPO (DE )?DOC IDENT/, ruc: /^(NRO|NUMERO) (DE )?DOC IDENT/, bdg: /^BI GRAVADO DG$/, idg: /^IGV IPM DG$/, bdgng: /^BI GRAVADO DGNG$/, idgng: /^IGV IPM DGNG$/, bdng: /^BI GRAVADO DNG$/, idng: /^IGV IPM DNG$/,
  ng: /^VALOR ADQ/, isc: /^ISC/, icbper: /^ICBPER/, otros: /^OTROS TRIB/, total: /^TOTAL/, moneda: /^MONEDA|^COD(IGO)? (DE )?MONEDA/, detr: /^DETRACCION$/, tc: /^TIPO (DE )?CAMBIO/,
  ref_fecha: /^FECHA EMISION DOC MOD/, ref_tipo: /^TIPO CP MOD/, ref_serie: /^SERIE CP MOD/, ref_numero: /^NRO CP MOD/,
};
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Lee la propuesta o el registro (RCE) por el nombre de sus columnas. Los importes del SIRE vienen en soles también en los comprobantes en dólares. */
export function leerSire(textos: string[]): CompraSire[] {
  const out: CompraSire[] = [];
  for (const t of textos) {
    const lineas = t.split(/\r?\n/).filter(l => l.trim());
    const sep = lineas[0]?.includes('|') ? '|' : lineas[0]?.includes(';') ? ';' : '\t';
    const cab = (lineas[0] ?? '').split(sep).map(normal);
    const ix: Record<string, number> = {};
    for (const [k, re] of Object.entries(CAMPOS_SIRE)) {
      ix[k] = cab.findIndex((h, i) => re.test(h) && !(k === 'doc_tipo' && /MOD/.test(h)) && !(k === 'fecha' && /MOD/.test(h)) && !(k === 'serie' && /MOD/.test(h)) && !(k === 'numero' && /MOD|FINAL/.test(h)) && !Object.values(ix).includes(i));
    }
    const faltan = ['fecha', 'doc_tipo', 'serie', 'numero', 'ruc', 'bdg', 'idg', 'total', 'moneda'].filter(k => ix[k] < 0);
    if (faltan.length) throw new Error('No reconozco las columnas: ¿es el archivo de la propuesta o del registro de compras (RCE) del SIRE?');
    // La razón social del proveedor es la que sigue a su documento (la primera columna es la de la empresa)
    const iRazon = cab.findIndex((h, i) => i > ix.ruc && /APELLIDOS|RAZON SOCIAL/.test(h));
    for (const l of lineas.slice(1)) {
      const c = l.split(sep), s = (k: string) => (ix[k] >= 0 ? (c[ix[k]] ?? '').trim() : ''), v = (k: string) => Math.abs(aNum(s(k)));
      if (!aIso(s('fecha')) || !s('numero')) continue;
      const usd = /USD|US\$|DOLAR/i.test(s('moneda')), otra = !usd && !/^(PEN|S\/\.?|SOLES?|)$/i.test(s('moneda')), tc = aNum(s('tc'));
      const enMon = (x: number) => (usd && tc > 0 ? r2(x / tc) : r2(x));
      let base = enMon(v('bdg') + v('bdgng')); const igv = enMon(v('idg') + v('idgng')), total = enMon(v('total'));
      // Lo que no es base ni crédito fiscal (no gravado, ISC, bolsas, otros y el IGV sin derecho a crédito) es costo
      const partes = v('bdng') + v('idng') + v('ng') + v('isc') + v('icbper') + v('otros');
      let ng = r2(total - base - igv);
      // Céntimos que deja la conversión a dólares: van a la base
      if (base && !partes && Math.abs(ng) <= 0.02) { base = r2(base + ng); ng = 0; }
      const avisos: string[] = [];
      if (otra) avisos.push(`Moneda ${s('moneda')}: regístrela a mano`);
      if (usd && !(tc > 0)) avisos.push('Falta el tipo de cambio');
      if (ng < 0 || Math.abs(ng - enMon(partes)) > 0.05) avisos.push('Los importes no suman el total');
      out.push({
        periodo: s('periodo').replace(/\D/g, '').slice(0, 6), car: s('car'), fecha: aIso(s('fecha')), vence: aIso(s('vence')), doc_tipo: p2(s('doc_tipo')), serie: s('serie').toUpperCase(), numero: s('numero').replace(/^0+(?=\d)/, ''),
        tipo_doc: s('tipo_doc') || '6', ruc: s('ruc'), razon: (iRazon >= 0 ? c[iRazon] ?? '' : '').trim(), base, igv, no_gravado: Math.max(0, ng), total, moneda: usd ? 'USD' : 'PEN', tc, total_soles: r2(v('total')),
        igv_pct: base ? Math.round((igv / base) * 1000) / 10 : 0, detraccion: !['', '0', 'NO', 'N'].includes(s('detr').toUpperCase()),
        ref_tipo: s('ref_tipo') ? p2(s('ref_tipo')) : '', ref_serie: s('ref_serie').toUpperCase(), ref_numero: s('ref_numero').replace(/^0+(?=\d)/, ''), ref_fecha: aIso(s('ref_fecha')), aviso: avisos.join(' · '),
      });
    }
  }
  if (!out.length) throw new Error('El archivo no trae comprobantes');
  return out;
}

// ───────────── Estado de cuenta del banco ─────────────
export type ColBanco = 'fecha' | 'concepto' | 'debe' | 'haber' | 'importe' | 'operacion';
export interface MovBanco { fecha: string; tipo: 'INGRESO' | 'EGRESO'; monto: number; concepto: string; operacion: string }
const CAMPOS_BANCO: [ColBanco, RegExp][] = [
  ['fecha', /^(FECHA|FEC)( DE)?( LA)?( OPERACION| MOVIMIENTO| PROCESO)?$|^FECHA/], ['operacion', /(NRO|NUM|NUMERO|N|COD|CODIGO).* OP|^OPERACION|^REFERENCIA$|^MOVIMIENTO N|^NRO MOV/],
  ['concepto', /CONCEPTO|DESCRIP|GLOSA|DETALLE|MOVIMIENTO/], ['debe', /^DEBE|CARGO|DEBITO|EGRESO|RETIRO/], ['haber', /^HABER|ABONO|CREDITO|INGRESO|DEPOSITO/], ['importe', /IMPORTE|MONTO/],
];
/** Fila de títulos y qué columna es cada dato. Lo que no se reconoce queda en -1 para elegirlo a mano. */
export function detectarBanco(g: any[][]): { cab: number; col: Record<ColBanco, number> } {
  let mejor = { cab: 0, puntos: 0, col: {} as Record<ColBanco, number> };
  g.slice(0, 40).forEach((r, i) => {
    const h = r.map(normal), col = {} as Record<ColBanco, number>, usadas = new Set<number>();
    for (const [k, re] of CAMPOS_BANCO) { const j = h.findIndex((x, y) => x && x.length < 45 && !usadas.has(y) && re.test(x)); col[k] = j; if (j >= 0) usadas.add(j); }
    const puntos = Object.values(col).filter(x => x >= 0).length;
    if (col.fecha >= 0 && puntos > mejor.puntos) mejor = { cab: i, puntos, col };
  });
  if (mejor.puntos < 2) return { cab: 0, col: { fecha: -1, concepto: -1, debe: -1, haber: -1, importe: -1, operacion: -1 } };
  if (mejor.col.debe >= 0 || mejor.col.haber >= 0) mejor.col.importe = -1;
  return { cab: mejor.cab, col: mejor.col };
}
/** invertido = los abonos vienen en la columna Debe (como se ven en el libro de la empresa, no en el del banco). */
export function movimientosBanco(g: any[][], cab: number, col: Record<ColBanco, number>, invertido: boolean): MovBanco[] {
  const out: MovBanco[] = [];
  for (const r of g.slice(cab + 1)) {
    const fecha = col.fecha >= 0 ? aIso(r[col.fecha]) : ''; if (!fecha) continue;
    const de = col.debe >= 0 ? aNum(r[col.debe]) : 0, ha = col.haber >= 0 ? aNum(r[col.haber]) : 0, im = col.importe >= 0 ? aNum(r[col.importe]) : 0;
    // Algunos bancos ponen los cargos en negativo dentro de su columna
    let neto = col.importe >= 0 ? im : Math.abs(ha) - Math.abs(de);
    if (invertido) neto = -neto;
    if (!neto) continue;
    const t = (i: number) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
    out.push({ fecha, tipo: neto > 0 ? 'INGRESO' : 'EGRESO', monto: r2(Math.abs(neto)), concepto: t(col.concepto), operacion: t(col.operacion) });
  }
  return out;
}

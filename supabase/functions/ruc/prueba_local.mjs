// Prueba de la función "ruc" sin red ni base: node --experimental-strip-types supabase/functions/ruc/prueba_local.mjs
// Usa claves inventadas; el proveedor está simulado.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

let atender, env, rol, vault, resp, cupo, pedidos = [], registros = [], cache = {};
globalThis.Deno = { env: { get: k => env[k] }, serve: f => { atender = f; } };
globalThis.__crear = () => ({
  auth: { getUser: async j => (j === 'ok' ? { data: { user: { id: 'u1' } } } : { data: {}, error: 1 }) },
  rpc: async (f, a) => {
    if (f === '_ruc_clave') return { data: vault?.clave ?? null };
    if (f === '_ruc_clave_fecha') return { data: vault?.fecha ?? null };
    if (f === '_ruc_clave_guardar') { vault = { clave: a.p_clave, fecha: '2027-01-02T15:00:00Z' }; return { data: vault.fecha }; }
    if (f === '_ruc_reservar') return { data: cupo };
    return { error: new Error(f) };
  },
  from: t => ({ select: () => ({ eq: (_, v) => ({ maybeSingle: async () => ({ data: t === 'users' ? { role: rol, active: true } : cache[v] }) }) }), upsert: async x => { cache[x.ruc] = x; } }),
});
globalThis.fetch = async (u, o) => { pedidos.push([u, o.headers.Authorization]); if (resp === 'cae') throw new TypeError('x'); return new Response(JSON.stringify(resp[1]), { status: resp[0] }); };
console.error = (...a) => registros.push(a.join(' '));

const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/^import .*supabase-js.*$/m, 'const createClient: any = (globalThis as any).__crear;');
const tmp = join(mkdtempSync(join(tmpdir(), 'ruc-')), 'f.mts');
writeFileSync(tmp, src);
await import(tmp);

const R = '20100047218', CLAVE = 'sk_inventada.ABC123def456', textos = [];
const go = async (cuerpo, jwt = 'ok') => {
  const r = await atender(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: JSON.stringify(cuerpo) }));
  const t = await r.text(); textos.push(t); return { s: r.status, ...JSON.parse(t) };
};
const de0 = () => { env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x' }; rol = 'GERENCIA'; vault = null; cupo = true; cache = {}; pedidos = []; resp = [200, { razon_social: 'EMPRESA  SA', estado: 'ACTIVO', condicion: 'HABIDO', direccion: 'AV X', numero_documento: R }]; };
const casos = {
  'sin sesión': async () => { for (const a of ['clave_estado', 'clave_guardar', undefined]) assert.equal((await go({ accion: a, clave: CLAVE, ruc: R }, 'no')).s, 401); assert.equal(vault, null); },
  'solo ADMIN y GERENCIA tocan la clave': async () => {
    for (rol of ['CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO']) for (const a of ['clave_estado', 'clave_guardar']) assert.equal((await go({ accion: a, clave: CLAVE })).s, 403);
    assert.equal(vault, null); assert.equal(pedidos.length, 0);
    for (rol of ['ADMIN', 'GERENCIA']) assert.equal((await go({ accion: 'clave_estado' })).s, 200);
  },
  'guardar, ver el estado y consultar': async () => {
    assert.deepEqual(await go({ accion: 'clave_estado' }), { s: 200, guardada: false, fecha: null });
    const g = await go({ accion: 'clave_guardar', clave: `  Bearer ${CLAVE}\n` });
    assert.deepEqual(g, { s: 200, guardada: true, fecha: '2027-01-02T15:00:00Z', probada: true }); assert.equal(vault.clave, CLAVE);
    assert.equal(pedidos[0][0], 'https://api.decolecta.com/v1/sunat/ruc?numero=20131312955');
    rol = 'CONTABILIDAD'; env.RUC_API_TOKEN = 'respaldo-antiguo';
    assert.equal((await go({ ruc: R })).datos.razon_social, 'EMPRESA SA'); assert.equal(pedidos.at(-1)[1], `Bearer ${CLAVE}`);
    const n = pedidos.length; await go({ ruc: R }); assert.equal(pedidos.length, n);
  },
  'clave mala: no se guarda ni pisa la anterior': async () => {
    vault = { clave: 'anterior-buena', fecha: 'f' };
    for (const s of [401, 403]) { resp = [s, {}]; assert.match((await go({ accion: 'clave_guardar', clave: CLAVE })).error, /no aceptó/); }
    for (const c of ['', 'corta', 'con espacios en medio', 'ñandú-ñandú-ñandú', 'x'.repeat(301), null, {}]) assert.ok((await go({ accion: 'clave_guardar', clave: c })).error, String(c));
    assert.equal(vault.clave, 'anterior-buena');
  },
  'proveedor caído: se guarda y se avisa': async () => { for (resp of ['cae', [502, {}], [429, {}]]) { vault = null; const g = await go({ accion: 'clave_guardar', clave: CLAVE }); assert.equal(g.probada, false); assert.equal(vault.clave, CLAVE); } },
  'consulta: respuestas del proveedor': async () => {
    assert.match((await go({ accion: 'consultar', ruc: R })).error, /permiso/); rol = 'VENTAS';
    assert.match((await go({ ruc: R })).error, /no está activada/); env.RUC_API_TOKEN = 'respaldo'; assert.ok((await go({ ruc: R })).datos); cache = {}; vault = { clave: CLAVE };
    for (const [e, m] of [[401, /rechazó la clave/], [402, /plan/], [404, /no encontró/], [422, /no encontró/], [429, /límite/], [500, /no respondió bien/]]) { resp = [e, {}]; assert.match((await go({ ruc: R })).error, m); }
    resp = 'cae'; assert.ok((await go({ ruc: R })).error); cupo = false; assert.match((await go({ ruc: R })).error, /límite/);
    assert.match((await go({ ruc: '20100047219' })).error, /no es válido/); assert.equal((await go({ accion: 'otra' })).s, 403);
  },
  'la clave nunca sale': async () => { assert.ok(!textos.concat(registros).some(t => t.includes(CLAVE) || t.includes('anterior-buena'))); },
};
for (const [n, f] of Object.entries(casos)) { de0(); await f(); console.log('bien ·', n); }

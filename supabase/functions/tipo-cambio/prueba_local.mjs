// Prueba de la función "tipo-cambio" sin red ni base: node --experimental-strip-types supabase/functions/tipo-cambio/prueba_local.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

let atender, rol, yaEsta, resp, guardados, pedidos;
globalThis.Deno = { env: { get: () => 'x' }, serve: f => { atender = f; } };
globalThis.__crear = () => ({
  auth: { getUser: async j => (j === 'ok' ? { data: { user: { id: 'u1' } } } : { data: {} }) },
  rpc: async (f, a) => { if (f === 'sunat_cron_ok') return { data: a.p_clave === 'cron' }; guardados.push(a); return { data: 'NUEVO' }; },
  from: t => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === 'users' ? { role: rol, active: true } : yaEsta ? { fecha: 'x' } : null }) }) }) }),
});
globalThis.fetch = async u => { pedidos.push(u); if (resp === 'cae') throw new TypeError('x'); return new Response(resp[1], { status: resp[0] }); };

const dir = mkdtempSync(join(tmpdir(), 'tc-')), de = n => readFileSync(new URL(n, import.meta.url), 'utf8');
writeFileSync(join(dir, 'leer.ts'), de('./leer.ts'));
writeFileSync(join(dir, 'f.mts'), de('./index.ts').replace(/^import .*supabase-js.*$/m, 'const createClient: any = (globalThis as any).__crear;'));
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
await import(join(dir, 'f.mts'));

const go = async (accion, jwt = 'ok', cron = '') => {
  const r = await atender(new Request('http://x', { method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'x-cron-secret': cron }, body: JSON.stringify({ accion }) }));
  return { s: r.status, ...(await r.json()) };
};
const casos = {
  'programada sin su clave': async () => { assert.equal((await go('cola')).s, 401); assert.equal(pedidos.length, 0); },
  'programada guarda el día': async () => { assert.equal((await go('cola', 'no', 'cron')).resultado, 'NUEVO'); assert.deepEqual(guardados, [{ p_fecha: '2027-01-02', p_compra: 3.482, p_venta: 3.496 }]); },
  'si el día ya está no consulta': async () => { yaEsta = true; assert.equal((await go('cola', 'no', 'cron')).resultado, 'YA_ESTABA'); assert.equal(pedidos.length, 0); },
  'solo Contabilidad y Administrador': async () => {
    assert.equal((await go('traer', 'no')).s, 401);
    for (rol of ['GERENCIA', 'VENTAS', 'RECEPCIONISTA', 'TECNICO']) assert.equal((await go('traer')).s, 403);
    assert.equal(pedidos.length, 0);
    for (rol of ['ADMIN', 'CONTABILIDAD']) assert.equal((await go('traer')).venta, 3.496);
  },
  'SUNAT caída o con otra cosa no guarda': async () => { for (resp of ['cae', [500, 'x'], [200, '<html>mantenimiento</html>'], [200, '']]) assert.match((await go('traer')).error, /SUNAT/); assert.equal(guardados.length, 0); },
};
for (const [n, f] of Object.entries(casos)) { rol = 'CONTABILIDAD'; yaEsta = false; resp = [200, '02/01/2027|3.482|3.496|\n']; guardados = []; pedidos = []; await f(); console.log('bien ·', n); }

// Edge Function "usuarios": cuentas del sistema.
// La app no puede escribir en public.users ni en Supabase Auth: todo pasa por aquí.
//  · create / update / reset → solo un ADMIN activo
//  · cambiar_clave           → cualquier usuario activo, sobre su propia cuenta (pide la clave actual)
// Cada persona entra con su DNI; por dentro su correo es DNI@autobody.pe.
// La clave inicial no está en el código: se lee de Vault (public.clave_inicial_cuentas, solo service role).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ROLES = ['ADMIN', 'GERENCIA', 'CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO'];
const MIN_PASSWORD = 8;
const DOMINIO = 'autobody.pe';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const correoDe = (dni: string) => `${dni}@${DOMINIO}`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ success: false, error: 'Método no permitido' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: CLAVE_INICIAL } = await admin.rpc('clave_inicial_cuentas');
    if (!CLAVE_INICIAL) return json({ success: false, error: 'Falta configurar la clave inicial (Vault: clave_inicial)' }, 500);

    // ¿Quién llama?
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: quien, error: errQuien } = await admin.auth.getUser(jwt);
    if (errQuien || !quien?.user) return json({ success: false, error: 'No autorizado' }, 401);
    const { data: yo } = await admin.from('users').select('id, role, active, email').eq('id', quien.user.id).maybeSingle();
    if (!yo || !yo.active) return json({ success: false, error: 'Usuario inactivo' }, 403);

    const body = await req.json().catch(() => ({}));

    // ---- Cambiar mi propia clave (cualquier usuario) ----
    if (body.action === 'cambiar_clave') {
      const actual = String(body.actual || '');
      const nueva = String(body.nueva || '');
      if (nueva.length < MIN_PASSWORD) return json({ success: false, error: `La clave nueva debe tener al menos ${MIN_PASSWORD} caracteres` }, 400);
      if (nueva === CLAVE_INICIAL) return json({ success: false, error: 'Elige una clave distinta a la clave inicial' }, 400);
      if (nueva === actual) return json({ success: false, error: 'La clave nueva debe ser distinta de la actual' }, 400);
      // Verifica la clave actual iniciando sesión con ella (cliente aparte, sin tocar la sesión de nadie)
      const prueba = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: errActual } = await prueba.auth.signInWithPassword({ email: yo.email, password: actual });
      if (errActual) return json({ success: false, error: 'La clave actual no es correcta' }, 400);
      await prueba.auth.signOut().catch(() => {});
      const { error } = await admin.auth.admin.updateUserById(yo.id, { password: nueva });
      if (error) return json({ success: false, error: error.message }, 400);
      await admin.from('users').update({ clave_inicial: false, updatedAt: new Date().toISOString() }).eq('id', yo.id);
      return json({ success: true });
    }

    // ---- Desde aquí, solo administradores ----
    if (yo.role !== 'ADMIN') return json({ success: false, error: 'Solo un administrador puede gestionar usuarios' }, 403);

    // ---- Crear usuario (por DNI) ----
    if (body.action === 'create') {
      const name = String(body.name || '').trim().toUpperCase();
      const dni = String(body.dni || '').replace(/\D/g, '');
      const role = String(body.role || '');
      if (!name || !ROLES.includes(role)) return json({ success: false, error: 'Datos inválidos' }, 400);
      if (!/^\d{8}$/.test(dni)) return json({ success: false, error: 'El DNI debe tener 8 dígitos' }, 400);
      const email = correoDe(dni);
      const password = body.password ? String(body.password) : CLAVE_INICIAL;
      if (password.length < MIN_PASSWORD) return json({ success: false, error: `La clave debe tener al menos ${MIN_PASSWORD} caracteres` }, 400);

      const { data: creado, error: errCrear } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, app_metadata: { role }, user_metadata: { name, dni },
      });
      if (errCrear || !creado?.user) {
        const yaExiste = /already|registered|exists/i.test(errCrear?.message || '');
        return json({ success: false, error: yaExiste ? `Ya existe un usuario con el DNI ${dni}` : (errCrear?.message || 'No se pudo crear') }, 400);
      }
      const { data: fila, error: errFila } = await admin.from('users')
        .insert({ id: creado.user.id, name, email, dni, role, active: true, clave_inicial: password === CLAVE_INICIAL, updatedAt: new Date().toISOString() })
        .select('id, name, email, dni, role, active, clave_inicial, createdAt').single();
      if (errFila) {
        await admin.auth.admin.deleteUser(creado.user.id); // no dejar cuentas sueltas
        return json({ success: false, error: errFila.message }, 400);
      }
      return json({ success: true, data: fila });
    }

    // ---- Restablecer la clave de alguien a la clave inicial ----
    if (body.action === 'reset') {
      const id = String(body.id || '');
      if (!id) return json({ success: false, error: 'Falta el usuario' }, 400);
      const { error } = await admin.auth.admin.updateUserById(id, { password: CLAVE_INICIAL });
      if (error) return json({ success: false, error: error.message }, 400);
      const { data: fila, error: errFila } = await admin.from('users')
        .update({ clave_inicial: true, updatedAt: new Date().toISOString() }).eq('id', id)
        .select('id, name, email, dni, role, active, clave_inicial').single();
      if (errFila) return json({ success: false, error: errFila.message }, 400);
      return json({ success: true, data: fila });
    }

    // ---- Cambiar usuario: nombre, rol, activo ----
    if (body.action === 'update') {
      const id = String(body.id || '');
      if (!id) return json({ success: false, error: 'Falta el usuario' }, 400);
      if (id === quien.user.id && (body.active === false || (body.role !== undefined && body.role !== 'ADMIN'))) {
        return json({ success: false, error: 'No puedes quitarte el acceso de administrador a ti mismo' }, 400);
      }
      const cambios: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      const cambiosAuth: Record<string, unknown> = {};
      if (body.name !== undefined) cambios.name = String(body.name).trim().toUpperCase();
      if (body.role !== undefined) {
        if (!ROLES.includes(body.role)) return json({ success: false, error: 'Rol inválido' }, 400);
        cambios.role = body.role;
        cambiosAuth.app_metadata = { role: body.role };
      }
      if (body.active !== undefined) {
        cambios.active = !!body.active;
        cambiosAuth.ban_duration = body.active ? 'none' : '876000h'; // desactivado = no puede iniciar sesión
      }
      if (Object.keys(cambiosAuth).length) {
        const { error } = await admin.auth.admin.updateUserById(id, cambiosAuth);
        if (error) return json({ success: false, error: error.message }, 400);
      }
      const { data: fila, error } = await admin.from('users').update(cambios).eq('id', id)
        .select('id, name, email, dni, role, active, clave_inicial').single();
      if (error) return json({ success: false, error: error.message }, 400);
      return json({ success: true, data: fila });
    }

    return json({ success: false, error: 'Acción desconocida' }, 400);
  } catch (e) {
    return json({ success: false, error: String((e as Error)?.message || e) }, 500);
  }
});

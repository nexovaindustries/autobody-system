// Edge Function "usuarios": alta y cambios de usuarios del sistema (solo ADMIN).
// La app no puede escribir en public.users ni en Supabase Auth: todo pasa por aquí,
// que verifica que quien llama sea un administrador activo.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ROLES = ['ADMIN', 'GERENCIA', 'CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO'];
const MIN_PASSWORD = 8;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ success: false, error: 'Método no permitido' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    // ¿Quién llama? Debe ser un ADMIN activo
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: quien, error: errQuien } = await admin.auth.getUser(jwt);
    if (errQuien || !quien?.user) return json({ success: false, error: 'No autorizado' }, 401);

    const { data: yo } = await admin.from('users').select('role, active').eq('id', quien.user.id).maybeSingle();
    if (!yo || !yo.active || yo.role !== 'ADMIN') {
      return json({ success: false, error: 'Solo un administrador puede gestionar usuarios' }, 403);
    }

    const body = await req.json().catch(() => ({}));

    // ---- Crear usuario ----
    if (body.action === 'create') {
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = String(body.role || '');
      if (!name || !email || !ROLES.includes(role)) return json({ success: false, error: 'Datos inválidos' }, 400);
      if (password.length < MIN_PASSWORD) {
        return json({ success: false, error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` }, 400);
      }

      const { data: creado, error: errCrear } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        app_metadata: { role }, user_metadata: { name },
      });
      if (errCrear || !creado?.user) {
        const yaExiste = /already|registered|exists/i.test(errCrear?.message || '');
        return json({ success: false, error: yaExiste ? 'Email ya registrado' : (errCrear?.message || 'No se pudo crear') }, 400);
      }

      const { data: fila, error: errFila } = await admin
        .from('users')
        .insert({ id: creado.user.id, name, email, role, active: true, updatedAt: new Date().toISOString() })
        .select('id, name, email, role, active, createdAt')
        .single();
      if (errFila) {
        await admin.auth.admin.deleteUser(creado.user.id); // no dejar cuentas sueltas
        return json({ success: false, error: errFila.message }, 400);
      }
      return json({ success: true, data: fila });
    }

    // ---- Cambiar usuario: nombre, rol, activo, contraseña ----
    if (body.action === 'update') {
      const id = String(body.id || '');
      if (!id) return json({ success: false, error: 'Falta el usuario' }, 400);
      if (id === quien.user.id && body.active === false) {
        return json({ success: false, error: 'No puedes desactivar tu propio usuario' }, 400);
      }

      const cambios: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      const cambiosAuth: Record<string, unknown> = {};
      if (body.name !== undefined) cambios.name = String(body.name).trim();
      if (body.role !== undefined) {
        if (!ROLES.includes(body.role)) return json({ success: false, error: 'Rol inválido' }, 400);
        cambios.role = body.role;
        cambiosAuth.app_metadata = { role: body.role };
      }
      if (body.active !== undefined) {
        cambios.active = !!body.active;
        cambiosAuth.ban_duration = body.active ? 'none' : '876000h'; // desactivado = no puede iniciar sesión
      }
      if (body.password) {
        if (String(body.password).length < MIN_PASSWORD) {
          return json({ success: false, error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` }, 400);
        }
        cambiosAuth.password = String(body.password);
      }

      if (Object.keys(cambiosAuth).length) {
        const { error } = await admin.auth.admin.updateUserById(id, cambiosAuth);
        if (error) return json({ success: false, error: error.message }, 400);
      }
      const { data: fila, error } = await admin
        .from('users').update(cambios).eq('id', id)
        .select('id, name, email, role, active').single();
      if (error) return json({ success: false, error: error.message }, 400);
      return json({ success: true, data: fila });
    }

    return json({ success: false, error: 'Acción desconocida' }, 400);
  } catch (e) {
    return json({ success: false, error: String((e as Error)?.message || e) }, 500);
  }
});

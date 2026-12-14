-- =====================================================================
-- Autobody: seguridad de la base (14-dic-2026)
--  1. Los usuarios del sistema pasan a Supabase Auth (mismo id, misma
--     contraseña: se copia el hash bcrypt).
--  2. Se borra la columna users.password (ya no hay hashes en la API).
--  3. RLS en todas las tablas: solo personal activo con sesión.
--     Borrar: solo ADMIN. Sin sesión (anon) no se lee ninguna tabla.
--  4. Portal del cliente: función seguimiento(placa, dni) que devuelve
--     solo la orden de ese vehículo, sin datos de contacto.
-- La gestión de usuarios (crear, desactivar, cambiar contraseña) la hace
-- la Edge Function "usuarios" con la service role.
-- =====================================================================

-- 1. Cuentas de Supabase Auth para los usuarios existentes ---------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token,
  is_sso_user, is_anonymous
)
select
  '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated',
  lower(u.email), u.password, now(),
  jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role::text),
  jsonb_build_object('name', u.name),
  now(), now(), '', '', '', '', false, false
from public.users u
where not exists (select 1 from auth.users a where a.id = u.id::uuid);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), a.id, a.id::text,
       jsonb_build_object('sub', a.id::text, 'email', a.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users a
join public.users u on u.id = a.id::text
where not exists (select 1 from auth.identities i where i.user_id = a.id and i.provider = 'email');

-- Usuarios desactivados: tampoco pueden iniciar sesión
update auth.users a set banned_until = 'infinity'
from public.users u where u.id = a.id::text and not u.active;

-- 2. Fuera los hashes de la tabla pública --------------------------------
alter table public.users drop column if exists password;

-- 3. Funciones de rol y RLS ----------------------------------------------
create or replace function public.es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = (select auth.uid())::text and active);
$$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = (select auth.uid())::text and active and role = 'ADMIN');
$$;

revoke all on function public.es_personal() from public, anon;
revoke all on function public.es_admin() from public, anon;
grant execute on function public.es_personal() to authenticated;
grant execute on function public.es_admin() to authenticated;

-- Sin acceso directo a tablas para anon; authenticated solo CRUD (las reglas las pone RLS)
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public revoke all on tables from anon;

do $$
declare t text;
begin
  -- quitar políticas previas (por si existían)
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  -- Tablas de trabajo del taller: el personal lee/crea/edita; borrar solo ADMIN
  foreach t in array array['customers','vehicles','quotations','quotation_items','orders','order_status_logs','price_templates'] loop
    execute format('drop policy if exists personal_lee on public.%I', t);
    execute format('drop policy if exists personal_crea on public.%I', t);
    execute format('drop policy if exists personal_edita on public.%I', t);
    execute format('drop policy if exists admin_borra on public.%I', t);
    execute format('create policy personal_lee on public.%I for select to authenticated using ((select public.es_personal()))', t);
    execute format('create policy personal_crea on public.%I for insert to authenticated with check ((select public.es_personal()))', t);
    execute format('create policy personal_edita on public.%I for update to authenticated using ((select public.es_personal())) with check ((select public.es_personal()))', t);
    execute format('create policy admin_borra on public.%I for delete to authenticated using ((select public.es_admin()))', t);
  end loop;
end $$;

-- users: el personal ve la lista (nombres/roles); los cambios van por la Edge Function
drop policy if exists personal_lee on public.users;
create policy personal_lee on public.users for select to authenticated using ((select public.es_personal()));

-- settings (baremo HH): el personal lo lee; solo ADMIN lo cambia
drop policy if exists personal_lee on public.settings;
drop policy if exists admin_crea on public.settings;
drop policy if exists admin_edita on public.settings;
create policy personal_lee on public.settings for select to authenticated using ((select public.es_personal()));
create policy admin_crea on public.settings for insert to authenticated with check ((select public.es_admin()));
create policy admin_edita on public.settings for update to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

-- 4. Portal del cliente ----------------------------------------------------
create or replace function public.seguimiento(p_placa text, p_dni text) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_placa text := upper(regexp_replace(coalesce(p_placa, ''), '[^A-Za-z0-9]', '', 'g'));
  v_dni   text := regexp_replace(coalesce(p_dni, ''), '\s', '', 'g');
  o public.orders%rowtype;
begin
  if length(v_placa) < 5 or length(v_dni) < 8 then
    return null;
  end if;

  select ord.* into o
  from public.orders ord
  join public.customers c on c.id = ord."clienteId"
  join public.vehicles  v on v.id = ord."vehiculoId"
  where c.dni_ruc = v_dni
    and upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) = v_placa
  order by (ord.status <> 'ENTREGADO') desc, ord."createdAt" desc
  limit 1;

  if not found then
    return null;
  end if;

  return json_build_object(
    'codigoSeguimiento', o."codigoSeguimiento",
    'status', o.status,
    'mensajeCliente', o."mensajeCliente",
    'createdAt', o."createdAt",
    'updatedAt', o."updatedAt",
    'fechaEstimadaEntrega', o."fechaEstimadaEntrega",
    'vehiculo', (select json_build_object('placa', v.placa, 'marca', v.marca, 'modelo', v.modelo, 'color', v.color)
                 from public.vehicles v where v.id = o."vehiculoId"),
    'cliente', (select json_build_object('nombre', c.nombre) from public.customers c where c.id = o."clienteId"),
    'statusLogs', coalesce((select json_agg(json_build_object('status', l.status, 'mensaje', l.mensaje, 'createdAt', l."createdAt")
                                            order by l."createdAt")
                            from public.order_status_logs l where l."orderId" = o.id), '[]'::json)
  );
end $$;

revoke all on function public.seguimiento(text, text) from public;
grant execute on function public.seguimiento(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

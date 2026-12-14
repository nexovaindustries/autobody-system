-- =====================================================================
-- Autobody: seguridad, PARTE B (pegar en el SQL Editor de Supabase,
-- proyecto autobody-sac / fycpisrqndcphhnribzo).
-- Requiere: parte A aplicada y la página nueva publicada (login con
-- Supabase Auth). Cierra el acceso público y borra los hashes.
-- =====================================================================

-- Usuarios desactivados: tampoco pueden iniciar sesión
update auth.users a set banned_until = 'infinity'
from public.users u where u.id = a.id::text and not u.active;

-- Funciones de rol: solo para usuarios con sesión
revoke all on function public.es_personal() from public, anon;
revoke all on function public.es_admin() from public, anon;
revoke all on function public.seguimiento(text, text) from public;
grant execute on function public.seguimiento(text, text) to anon, authenticated;

-- RLS en todas las tablas (las políticas ya existen desde la parte A)
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Sin acceso directo a tablas para anon; authenticated solo CRUD (lo filtra RLS)
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- Fuera los hashes de contraseñas de la tabla pública (ahora viven en Supabase Auth)
alter table public.users drop column if exists password;

notify pgrst, 'reload schema';

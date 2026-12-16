-- =====================================================================
-- Autobody ERP · Seguridad PARTE B (v2, 15-dic-2026)
-- Pegar COMPLETO en Supabase → proyecto autobody-sac (fycpisrqndcphhnribzo)
-- → SQL Editor → Run.  (El conector de Claude no puede aplicar drop/revoke.)
--
-- Qué hace:
--  1. Reemplaza las reglas genéricas por reglas POR ROL en las tablas actuales.
--  2. Activa RLS en todas las tablas y quita el acceso público (anon).
--  3. Borra la columna users.password (las contraseñas ya viven en Supabase Auth).
-- Requiere: página publicada con login de Supabase Auth (ya está).
-- Roles: ADMIN (todo), GERENCIA, CONTABILIDAD, VENTAS, RECEPCIONISTA, TECNICO.
-- =====================================================================

begin;

-- Usuarios desactivados: tampoco pueden iniciar sesión
update auth.users a set banned_until = 'infinity'
from public.users u where u.id = a.id::text and not u.active;

-- ---------- 1. Quitar reglas genéricas de la parte A ----------
do $$
declare t text;
begin
  foreach t in array array['customers','vehicles','quotations','quotation_items','orders','order_status_logs','price_templates'] loop
    execute format('drop policy if exists personal_lee on public.%I', t);
    execute format('drop policy if exists personal_crea on public.%I', t);
    execute format('drop policy if exists personal_edita on public.%I', t);
    execute format('drop policy if exists admin_borra on public.%I', t);
  end loop;
end $$;
drop policy if exists personal_lee on public.users;
drop policy if exists personal_lee on public.settings;
drop policy if exists admin_crea on public.settings;
drop policy if exists admin_edita on public.settings;

-- ---------- 2. Reglas por rol (ADMIN siempre pasa vía tiene_rol) ----------
-- Lectura: todo el personal activo
do $$
declare t text;
begin
  foreach t in array array['customers','vehicles','quotations','quotation_items','orders','order_status_logs','price_templates','users','settings'] loop
    execute format('create policy personal_lee on public.%I for select to authenticated using ((select public.es_personal()))', t);
  end loop;
end $$;

-- Clientes, vehículos y proformas: Recepción y Ventas
do $$
declare t text;
begin
  foreach t in array array['customers','vehicles','quotations','quotation_items'] loop
    execute format('create policy comercial_crea on public.%I for insert to authenticated with check ((select public.tiene_rol(''RECEPCIONISTA'',''VENTAS'')))', t);
    execute format('create policy comercial_edita on public.%I for update to authenticated using ((select public.tiene_rol(''RECEPCIONISTA'',''VENTAS''))) with check ((select public.tiene_rol(''RECEPCIONISTA'',''VENTAS'')))', t);
  end loop;
end $$;

-- Órdenes: las crean Recepción/Ventas; las avanzan también los Técnicos
create policy comercial_crea on public.orders for insert to authenticated
  with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS')));
create policy taller_edita on public.orders for update to authenticated
  using ((select public.tiene_rol('RECEPCIONISTA','VENTAS','TECNICO')))
  with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS','TECNICO')));
create policy taller_crea on public.order_status_logs for insert to authenticated
  with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS','TECNICO')));

-- Tarifas y configuración (baremo): Gerencia
create policy gerencia_crea on public.price_templates for insert to authenticated with check ((select public.tiene_rol('GERENCIA')));
create policy gerencia_edita on public.price_templates for update to authenticated using ((select public.tiene_rol('GERENCIA'))) with check ((select public.tiene_rol('GERENCIA')));
create policy gerencia_crea on public.settings for insert to authenticated with check ((select public.tiene_rol('GERENCIA')));
create policy gerencia_edita on public.settings for update to authenticated using ((select public.tiene_rol('GERENCIA'))) with check ((select public.tiene_rol('GERENCIA')));

-- Fotos de proforma: las suben Recepción, Ventas y Técnicos
drop policy if exists personal_crea on public.quotation_photos;
create policy taller_crea on public.quotation_photos for insert to authenticated
  with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS','TECNICO')));
drop policy if exists "proforma_fotos_personal_sube" on storage.objects;
create policy "proforma_fotos_taller_sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'proforma-fotos' and (select public.tiene_rol('RECEPCIONISTA','VENTAS','TECNICO')));

-- ---------- 3. RLS en todo y fuera el acceso público ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, insert, update on all tables in schema public to authenticated;   -- sin DELETE: nada se borra
grant delete on public.quotation_photos to authenticated;                         -- solo ADMIN por regla
alter default privileges in schema public revoke all on tables from anon;

revoke all on function public.es_personal() from public, anon;
revoke all on function public.es_admin() from public, anon;
revoke all on function public.tiene_rol(text[]) from public, anon;
revoke all on function public.rol_actual() from public, anon;
revoke all on function public.siguiente_correlativo(text) from public, anon;
revoke all on function public.crear_proforma(jsonb) from public, anon;
revoke all on function public.aprobar_proforma(text, text, text, timestamptz) from public, anon;
revoke all on function public.cambiar_estado_orden(text, text, text, text, boolean) from public, anon;
revoke all on function public.registrar_operacion(text, jsonb) from public, anon;
revoke all on function public.anular_asiento(bigint, text) from public, anon;
revoke all on function public.cerrar_periodo(int, int) from public, anon;
revoke all on function public.balance_comprobacion(int, int, int) from public, anon;
revoke all on function public.ajustar_correlativo(text, bigint) from public, anon;
revoke all on function public.ver_correlativos() from public, anon;
revoke all on function public._cliente_vehiculo(jsonb, jsonb) from public, anon;
revoke all on function public.registrar_checkin(jsonb) from public, anon;
revoke all on function public.marcar_salida(text, text) from public, anon;
revoke all on function public.mover_etapa(text, text, text, text, text) from public, anon;
revoke all on function public.registrar_cobro(jsonb) from public, anon;
revoke all on function public.anular_cobro(text, text) from public, anon;
revoke all on function public.registrar_compra(jsonb) from public, anon;
revoke all on function public.emitir_comprobante(jsonb) from public, anon;
revoke all on function public.liquidar_guardiania(text, timestamptz) from public, anon;
revoke all on function public.puede_operar(text) from public, anon;
revoke all on function public.tecnicos_planta() from public, anon;
revoke all on function public.seguimiento(text, text) from public;
grant execute on function public.seguimiento(text, text) to anon, authenticated;   -- portal del cliente

-- ---------- 4. Fuera los hashes de contraseñas ----------
alter table public.users drop column if exists password;

commit;
notify pgrst, 'reload schema';

-- Verificación (debe dar rls = true en todas y anon_lee = false):
select c.relname as tabla, c.relrowsecurity as rls, has_table_privilege('anon', c.oid, 'select') as anon_lee
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' order by 1;

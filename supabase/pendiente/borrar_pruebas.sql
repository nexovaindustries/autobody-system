-- =====================================================================
-- Autobody ERP · Borrar los datos de PRUEBA (17-dic-2026)
-- Pegar COMPLETO en Supabase → proyecto autobody-sac (fycpisrqndcphhnribzo)
-- → SQL Editor → Run.  Verifique que la URL diga fycpisrqndcphhnribzo.
--
-- Borra: las 3 cuentas antiguas (admin@, recepcion@, tecnico@), 8 clientes y 7 vehículos de prueba (Test, Carlos Postigo, María Quispe…),
--        8 proformas con sus ítems y fotos, 8 órdenes con su historial, 1 ingreso (O.T. 12524).
-- Conserva: aseguradoras/flotas, 33 trabajadores, usuarios, configuración, plan de cuentas
--           y todo lo migrado del sistema anterior.
-- Antes de borrar guarda una copia de cada fila en legado.respaldo_pruebas (se puede recuperar).
-- Agrega al cliente real JORGE SOTO (DNI 12345678), que la prueba "Test Customer Node" tapaba.
-- Correlativos: O.T. vuelve a 12523 (donde va el sistema anterior) y las proformas a 0.
-- =====================================================================

begin;

create table if not exists legado.respaldo_pruebas (
  id bigint generated always as identity primary key,
  tabla text not null,
  datos jsonb not null,
  borrado_at timestamptz not null default now()
);

insert into legado.respaldo_pruebas (tabla, datos) select 'checkin_items', to_jsonb(x) from public.checkin_items x;
insert into legado.respaldo_pruebas (tabla, datos) select 'vehicle_checkins', to_jsonb(x) from public.vehicle_checkins x;
insert into legado.respaldo_pruebas (tabla, datos) select 'order_status_logs', to_jsonb(x) from public.order_status_logs x;
insert into legado.respaldo_pruebas (tabla, datos) select 'order_stages', to_jsonb(x) from public.order_stages x;
insert into legado.respaldo_pruebas (tabla, datos) select 'orders', to_jsonb(x) from public.orders x;
insert into legado.respaldo_pruebas (tabla, datos) select 'quotation_photos', to_jsonb(x) from public.quotation_photos x;
insert into legado.respaldo_pruebas (tabla, datos) select 'quotation_items', to_jsonb(x) from public.quotation_items x;
insert into legado.respaldo_pruebas (tabla, datos) select 'quotations', to_jsonb(x) from public.quotations x;
insert into legado.respaldo_pruebas (tabla, datos) select 'vehicles', to_jsonb(x) from public.vehicles x where coalesce(origen, '') <> 'LEGADO';
insert into legado.respaldo_pruebas (tabla, datos) select 'customers', to_jsonb(x) from public.customers x where coalesce(origen, '') <> 'LEGADO';
insert into legado.respaldo_pruebas (tabla, datos) select 'contadores', to_jsonb(x) from public.contadores x where clave in ('OT', 'COT-2026');

delete from public.checkin_items where true;
delete from public.vehicle_checkins where true;
delete from public.order_status_logs where true;
delete from public.order_stages where true;
delete from public.orders where true;
delete from public.quotation_photos where true;
delete from public.quotation_items where true;
delete from public.quotations where true;
delete from public.vehicles where coalesce(origen, '') <> 'LEGADO';
delete from public.customers where coalesce(origen, '') <> 'LEGADO';

-- Cliente real que tapaba la prueba
insert into public.customers (id, nombre, dni_ruc, telefono, email, direccion, origen, "createdAt", "updatedAt")
select gen_random_uuid()::text, upper(trim(d->>'razo')), trim(d->>'clie'), coalesce(nullif(trim(d->>'tel1'), ''), ''),
       nullif(lower(trim(d->>'mail')), ''), nullif(trim(d->>'dire'), ''), 'LEGADO', now(), now()
from (select datos d from legado.filas where tabla = 'clientes' and datos->>'clie' = '12345678') x
where not exists (select 1 from public.customers where dni_ruc = '12345678');

update public.vehicles v set "customerId" = (select id from public.customers where dni_ruc = '12345678')
where v.origen = 'LEGADO' and v."customerId" is null
  and exists (select 1 from legado.filas f where f.tabla in ('placas', 'presupuesto')
              and upper(trim(f.datos->>'plac')) = v.placa and f.datos->>'clie' = '12345678');

-- Cuentas antiguas (admin@, recepcion@, tecnico@): ya están desactivadas; las nuevas entran con su DNI
insert into legado.respaldo_pruebas (tabla, datos) select 'users', to_jsonb(x) from public.users x
  where x.email in ('admin@autobody.pe', 'recepcion@autobody.pe', 'tecnico@autobody.pe');
delete from public.users where email in ('admin@autobody.pe', 'recepcion@autobody.pe', 'tecnico@autobody.pe');
delete from auth.users where email in ('admin@autobody.pe', 'recepcion@autobody.pe', 'tecnico@autobody.pe');

-- Correlativos
update public.contadores set ultimo = 12523, updated_at = now() where clave = 'OT';
update public.contadores set ultimo = 0, updated_at = now() where clave = 'COT-2026';

commit;

-- Verificación: respaldadas > 0; clientes/vehículos de prueba, proformas, órdenes e ingresos en 0; OT=12523, COT-2026=0
select (select count(*) from legado.respaldo_pruebas) as respaldadas,
       (select count(*) from public.customers where coalesce(origen, '') <> 'LEGADO') as clientes_prueba,
       (select count(*) from public.vehicles where coalesce(origen, '') <> 'LEGADO') as vehiculos_prueba,
       (select count(*) from public.quotations) as proformas,
       (select count(*) from public.orders) as ordenes,
       (select count(*) from public.vehicle_checkins) as ingresos,
       (select string_agg(clave || '=' || ultimo, ', ') from public.contadores where clave in ('OT', 'COT-2026')) as contadores,
       (select nombre from public.customers where dni_ruc = '12345678') as cliente_12345678,
       (select count(*) from public.users where email in ('admin@autobody.pe', 'recepcion@autobody.pe', 'tecnico@autobody.pe')) as cuentas_antiguas,
       (select count(*) from public.users where active) as usuarios_activos;

-- ERP · Fase 6: maestros del sistema anterior a las pantallas en vivo.
-- Clientes, proveedores y vehículos se suman a los existentes (no se pisa nada: se omite lo que ya está).
-- Las proformas anteriores y el baremo viejo quedan como historial/catálogo de consulta (no entran a la numeración nueva).
-- Se puede volver a ejecutar con un backup más nuevo: solo agrega lo que falte.

alter table public.customers add column if not exists direccion text;
alter table public.customers add column if not exists origen text;
alter table public.suppliers add column if not exists origen text;
alter table public.vehicles add column if not exists origen text;

-- 1) Clientes
insert into public.customers (id, nombre, dni_ruc, telefono, email, direccion, origen, "createdAt", "updatedAt")
select gen_random_uuid()::text, upper(trim(d->>'razo')), trim(d->>'clie'),
       coalesce(nullif(trim(d->>'tel1'), ''), nullif(trim(d->>'tel2'), ''), ''), nullif(lower(trim(d->>'mail')), ''),
       nullif(trim(d->>'dire'), ''), 'LEGADO', now(), now()
from (select datos d from legado.filas where tabla = 'clientes') x
where coalesce(trim(d->>'clie'), '') <> '' and coalesce(trim(d->>'razo'), '') <> ''
  and not exists (select 1 from public.customers c where c.dni_ruc = trim(d->>'clie'));

-- 2) Proveedores
insert into public.suppliers (ruc, razon_social, direccion, telefono, email, origen)
select trim(d->>'prov'), upper(trim(d->>'razo')), nullif(trim(d->>'dire'), ''),
       coalesce(nullif(trim(d->>'tel1'), ''), nullif(trim(d->>'tel2'), '')), nullif(lower(trim(d->>'mail')), ''), 'LEGADO'
from (select datos d from legado.filas where tabla = 'proveedores') x
where coalesce(trim(d->>'prov'), '') <> '' and coalesce(trim(d->>'razo'), '') <> ''
on conflict (ruc) do nothing;

-- 3) Vehículos: tabla de placas + placas de las proformas (la más reciente manda)
with marcas as (select datos->>'codi' codi, upper(trim(datos->>'deta')) deta from legado.filas where tabla = 'marcas'),
modelos as (select datos->>'codi' codi, upper(trim(datos->>'deta')) deta from legado.filas where tabla = 'modelos'),
fuente as (
  select upper(trim(d->>'plac')) placa, d->>'clie' clie, d->>'marc' marc, d->>'mode' mode, d->>'colo' colo, nullif(d->>'ano', '')::text ano,
         null::text tuni, null::text kilo, '0000-00-00' fecha
  from (select datos d from legado.filas where tabla = 'placas') p
  union all
  select upper(trim(d->>'plac')), d->>'clie', d->>'marc', d->>'mode', d->>'colo', null, d->>'tuni', d->>'kilo', coalesce(d->>'fech', '0000')
  from (select datos d from legado.filas where tabla = 'presupuesto') q
),
ult as (
  select distinct on (placa) * from fuente where coalesce(placa, '') <> '' order by placa, fecha desc
)
insert into public.vehicles (id, placa, marca, modelo, anio, color, kilometraje, "customerId", tipo, origen, "createdAt", "updatedAt")
select gen_random_uuid()::text, u.placa, coalesce(ma.deta, '-'), coalesce(mo.deta, '-'),
       case when u.ano ~ '^(19|20)[0-9]{2}$' then u.ano::int end, nullif(upper(trim(u.colo)), ''),
       case when u.kilo ~ '^[0-9]+(\.[0-9]+)?$' then round(u.kilo::numeric)::int end,
       (select c.id from public.customers c where c.dni_ruc = trim(u.clie) limit 1),
       case when u.tuni = 'PESADO' then 'TRACTO' else 'LIVIANO' end, 'LEGADO', now(), now()
from ult u
left join marcas ma on ma.codi = u.marc
left join modelos mo on mo.codi = u.mode
where not exists (select 1 from public.vehicles v where upper(v.placa) = u.placa);

-- 4) Proformas del sistema anterior (historial de consulta)
create table if not exists public.presupuestos_anteriores (
  numero text primary key,            -- N° de presupuesto / O.T. del sistema anterior
  fecha date,
  cliente_doc text,
  cliente_nombre text,
  contacto text,
  celular text,
  placa text,
  marca text,
  modelo text,
  color text,
  kilometraje text,
  pagador text,                       -- aseguradora / particular
  tipo_servicio text,
  tipo_unidad text,
  situacion text,
  moneda text,
  base numeric(14,2),
  igv numeric(14,2),
  total numeric(14,2),
  observaciones text,
  datos jsonb                         -- fila original completa
);
create table if not exists public.presupuestos_anteriores_items (
  id bigint generated always as identity primary key,
  numero text not null references public.presupuestos_anteriores(numero),
  item int not null,
  seccion text,
  descripcion text,
  unidad text,
  cantidad numeric,
  precio numeric,
  monto numeric
);
create index if not exists pa_placa_idx on public.presupuestos_anteriores (placa);
create index if not exists pa_cliente_idx on public.presupuestos_anteriores (cliente_doc);
create index if not exists pai_numero_idx on public.presupuestos_anteriores_items (numero);
alter table public.presupuestos_anteriores enable row level security;
alter table public.presupuestos_anteriores_items enable row level security;
create policy pa_lee on public.presupuestos_anteriores for select to authenticated using ((select public.es_personal()));
create policy pai_lee on public.presupuestos_anteriores_items for select to authenticated using ((select public.es_personal()));
grant select on public.presupuestos_anteriores, public.presupuestos_anteriores_items to authenticated;

with marcas as (select datos->>'codi' codi, upper(trim(datos->>'deta')) deta from legado.filas where tabla = 'marcas'),
modelos as (select datos->>'codi' codi, upper(trim(datos->>'deta')) deta from legado.filas where tabla = 'modelos'),
seguros as (select datos->>'codi' codi, upper(trim(datos->>'deta')) deta from legado.filas where tabla = 'seguros'),
clientes as (select datos->>'clie' clie, upper(trim(datos->>'razo')) razo from legado.filas where tabla = 'clientes')
insert into public.presupuestos_anteriores
select d->>'docu', nullif(d->>'fech', '')::date, d->>'clie', cl.razo, nullif(d->>'cont', ''), nullif(d->>'celu', ''),
       upper(trim(d->>'plac')), ma.deta, mo.deta, nullif(d->>'colo', ''), nullif(d->>'kilo', ''), se.deta,
       nullif(d->>'tser', ''), nullif(d->>'tuni', ''), nullif(d->>'situ', ''),
       case d->>'mone' when 'US$' then 'USD' when 'S/.' then 'PEN' end,
       nullif(d->>'grab', '')::numeric, nullif(d->>'igv', '')::numeric, nullif(d->>'tota', '')::numeric,
       nullif(concat_ws(' · ', nullif(d->>'obse', ''), nullif(d->>'obs1', '')), ''), d
from (select distinct on (datos->>'docu') datos d from legado.filas where tabla = 'presupuesto' order by datos->>'docu', n desc) p
left join marcas ma on ma.codi = d->>'marc'
left join modelos mo on mo.codi = d->>'mode'
left join seguros se on se.codi = d->>'segu'
left join clientes cl on cl.clie = d->>'clie'
where coalesce(d->>'docu', '') <> ''
on conflict (numero) do nothing;

insert into public.presupuestos_anteriores_items (numero, item, seccion, descripcion, unidad, cantidad, precio, monto)
select d->>'docu', row_number() over (partition by d->>'docu' order by (d->>'cont')::bigint),
       case d->>'tipo' when 'RE' then 'REPUESTOS' when 'PL' then 'PLANCHADO' when 'PI' then 'PINTURA' when 'ME' then 'MECANICA'
                       when 'EL' then 'ELECTRICIDAD' when 'VA' then 'VARIOS' else d->>'tipo' end,
       d->>'deta', nullif(d->>'unid', ''), nullif(d->>'cant', '')::numeric, nullif(d->>'prec', '')::numeric, nullif(d->>'mont', '')::numeric
from (select datos d from legado.filas where tabla = 'dpresupuesto') x
where exists (select 1 from public.presupuestos_anteriores pa where pa.numero = d->>'docu')
  and not exists (select 1 from public.presupuestos_anteriores_items i where i.numero = d->>'docu');

-- 5) Baremo del sistema anterior (catálogo de conceptos)
create table if not exists public.baremo_conceptos (
  codigo text primary key,            -- tipo + código del sistema anterior (p. ej. PL00672)
  tipo text not null,
  tipo_nombre text,
  descripcion text not null,
  unidad text,
  niveles numeric[],                  -- valores por nivel de daño del sistema anterior (niv1..niv4)
  liviano boolean,
  pesado boolean,
  cuenta text,
  datos jsonb
);
alter table public.baremo_conceptos enable row level security;
create policy bc_lee on public.baremo_conceptos for select to authenticated using ((select public.es_personal()));
grant select on public.baremo_conceptos to authenticated;

insert into public.baremo_conceptos
select coalesce(d->>'cont', (d->>'tipo') || (d->>'codi')), d->>'tipo',
       case d->>'tipo' when 'RE' then 'Repuestos' when 'PL' then 'Planchado' when 'PI' then 'Pintura' when 'ME' then 'Mecánica'
                       when 'PA' then 'Paños' when 'AD' then 'Adicionales' when 'EL' then 'Electricidad' else d->>'tipo' end,
       trim(d->>'deta'), nullif(d->>'unid', ''),
       array[coalesce((d->>'niv1')::numeric, 0), coalesce((d->>'niv2')::numeric, 0), coalesce((d->>'niv3')::numeric, 0), coalesce((d->>'niv4')::numeric, 0)],
       d->>'livi' = 'X', d->>'pesa' = 'X', nullif(d->>'cuen', ''), d
from (select datos d from legado.filas where tabla = 'conceptos') x
where coalesce(trim(d->>'deta'), '') <> ''
on conflict (codigo) do nothing;

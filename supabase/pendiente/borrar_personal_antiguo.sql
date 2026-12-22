-- =====================================================================
-- Autobody ERP · Borrar la ficha de personal antigua (22-dic-2026)
-- Pegar COMPLETO en Supabase → proyecto autobody-sac (fycpisrqndcphhnribzo) → SQL Editor → Run.
--
-- Queda solo la lista vigente: las 28 personas con DNI (todas tienen cuenta en el sistema).
-- Se borran las fichas antiguas sin DNI (20 personas que ya no están en la lista).
-- Antes de borrar se guarda una copia en legado.respaldo_pruebas (se puede recuperar).
-- Ninguna tabla depende de estas fichas (no tienen cuenta ni producción registrada).
-- =====================================================================

begin;

create table if not exists legado.respaldo_pruebas (
  id bigint generated always as identity primary key,
  tabla text not null,
  datos jsonb not null,
  borrado_at timestamptz not null default now()
);

insert into legado.respaldo_pruebas (tabla, datos)
select 'employees', to_jsonb(e) from public.employees e
where e.dni is null and e.user_id is null;

delete from public.employees e
where e.dni is null and e.user_id is null;

commit;

-- Verificación: debe quedar 28 en total, 28 con DNI y 0 sin DNI
select count(*) as total,
       count(*) filter (where dni is not null) as con_dni,
       count(*) filter (where dni is null) as sin_dni,
       count(*) filter (where user_id is not null) as con_cuenta
from public.employees;

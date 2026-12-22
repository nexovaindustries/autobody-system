-- =====================================================================
-- Autobody ERP · Carga del Explorador del sistema anterior (22-dic-2026)
-- Pegar COMPLETO en Supabase → proyecto autobody-sac (fycpisrqndcphhnribzo) → SQL Editor → Run.
-- Crea las dos funciones con las que Contabilidad sube el reporte Explorador (.xls) del sistema anterior:
-- el sistema compara asiento por asiento y agrega los nuevos y reemplaza los que cambiaron (solo en legado.contable,
-- la copia del sistema anterior; el libro oficial no se toca). No borra nada al pegarlo.
-- =====================================================================

alter table legado.contable add column if not exists origen text;   -- 'EXPLORADOR' = vino del reporte Explorador

create table if not exists legado.explorador_carga (
  carga uuid not null, n int not null, fila jsonb not null, creado timestamptz not null default now(),
  primary key (carga, n)
);

-- ---------- Subir filas del Explorador (por partes) ----------
create or replace function public.legado_explorador_subir(p_carga uuid, p_desde int, p_filas jsonb) returns int
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso para cargar el Explorador'; end if;
  insert into legado.explorador_carga (carga, n, fila)
  select p_carga, p_desde + (x.o - 1)::int, x.f from jsonb_array_elements(p_filas) with ordinality as x(f, o)
  on conflict (carga, n) do nothing;
  return jsonb_array_length(p_filas);
end $$;
revoke execute on function public.legado_explorador_subir(uuid, int, jsonb) from public, anon;
grant execute on function public.legado_explorador_subir(uuid, int, jsonb) to authenticated;

-- ---------- Aplicar la carga: sincroniza el año asiento por asiento ----------
create or replace function public.legado_explorador_aplicar(p_carga uuid, p_anio int) returns json
language plpgsql volatile security definer set search_path = public as $$
declare
  v_peri text := p_anio::text;
  v_total int; r record; v_estados json;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso para cargar el Explorador'; end if;
  if exists (select 1 from public.journal where anio = p_anio and origen_tipo = 'LEGADO') then
    raise exception 'El año % ya pasó al libro oficial (corte): el Explorador del sistema anterior ya no se carga', p_anio;
  end if;
  drop table if exists pg_temp.t_e, pg_temp.t_fe, pg_temp.t_fl, pg_temp.t_cambio;

  create temp table t_e on commit drop as
  select lpad(trim(f->>'mes'), 2, '0') mes, upper(trim(f->>'tipo')) tipo, trim(f->>'codi') codi, n, f
  from legado.explorador_carga where carga = p_carga;
  select count(*) into v_total from t_e;
  if v_total = 0 then raise exception 'No llegó ninguna fila del Explorador'; end if;
  if exists (select 1 from t_e where mes !~ '^\d{2}$' or mes::int > 12 or coalesce(tipo, '') = '' or coalesce(codi, '') = '') then
    raise exception 'Hay filas sin tipo, mes o número de asiento: revise que sea el reporte Explorador';
  end if;

  -- Firma de cada asiento (cuenta, debe y haber de sus líneas con importe), en la carga y en lo que ya hay
  create temp table t_fe on commit drop as
  select mes, tipo, codi, string_agg(concat_ws(':', coalesce(trim(f->>'cuen'), ''), round(coalesce((f->>'sdeb')::numeric, 0), 2), round(coalesce((f->>'shab')::numeric, 0), 2)), ','
           order by coalesce(trim(f->>'cuen'), ''), round(coalesce((f->>'sdeb')::numeric, 0), 2), round(coalesce((f->>'shab')::numeric, 0), 2)) firma
  from t_e where coalesce((f->>'sdeb')::numeric, 0) <> 0 or coalesce((f->>'shab')::numeric, 0) <> 0
  group by 1, 2, 3;
  create temp table t_fl on commit drop as
  select mes, tipo, codi, string_agg(concat_ws(':', coalesce(trim(cuen), ''), round(coalesce(sdeb, 0), 2), round(coalesce(shab, 0), 2)), ','
           order by coalesce(trim(cuen), ''), round(coalesce(sdeb, 0), 2), round(coalesce(shab, 0), 2)) firma
  from legado.contable
  where peri = v_peri and mes in (select distinct mes from t_e) and (coalesce(sdeb, 0) <> 0 or coalesce(shab, 0) <> 0)
  group by 1, 2, 3;

  create temp table t_cambio on commit drop as
  select coalesce(e.mes, l.mes) mes, coalesce(e.tipo, l.tipo) tipo, coalesce(e.codi, l.codi) codi,
         case when l.firma is null then 'NUEVO' when e.firma is null then 'QUITADO' when e.firma <> l.firma then 'CAMBIADO' else 'IGUAL' end estado
  from t_fe e full join t_fl l on l.mes = e.mes and l.tipo = e.tipo and l.codi = e.codi;

  -- Reemplaza los asientos cambiados o quitados (solo de los meses que trae la carga)
  delete from legado.contable c using t_cambio t
  where c.peri = v_peri and c.mes = t.mes and c.tipo = t.tipo and c.codi = t.codi and t.estado in ('CAMBIADO', 'QUITADO');

  insert into legado.contable (peri, area, mes, tipo, codi, cont, movi, cuen, sdeb, shab, ddeb, dhab, mone, tc, fech, fdoc,
                               ruc, tdoc, seri, docu, glos, plac, origen)
  select v_peri, nullif(trim(e.f->>'area'), ''), e.mes, e.tipo, e.codi,
         (row_number() over (partition by e.mes, e.tipo, e.codi order by e.n))::text,
         case when coalesce((e.f->>'sdeb')::numeric, 0) <> 0 or coalesce((e.f->>'ddeb')::numeric, 0) <> 0 then 'D' else 'H' end,
         nullif(trim(e.f->>'cuen'), ''),
         coalesce((e.f->>'sdeb')::numeric, 0), coalesce((e.f->>'shab')::numeric, 0), coalesce((e.f->>'ddeb')::numeric, 0), coalesce((e.f->>'dhab')::numeric, 0),
         nullif(trim(e.f->>'mone'), ''), nullif(trim(e.f->>'tc'), '')::numeric,
         case when e.mes = '00' then make_date(p_anio, 1, 1) else nullif(trim(e.f->>'fdoc'), '')::date end,
         nullif(trim(e.f->>'fdoc'), '')::date,
         nullif(trim(e.f->>'ruc'), ''), nullif(trim(e.f->>'tdoc'), ''), nullif(trim(e.f->>'seri'), ''), nullif(trim(e.f->>'docu'), ''),
         e.f->>'glos', nullif(upper(trim(e.f->>'plac')), ''), 'EXPLORADOR'
  from t_e e
  join t_cambio t on t.mes = e.mes and t.tipo = e.tipo and t.codi = e.codi and t.estado in ('NUEVO', 'CAMBIADO');

  insert into legado.terceros (ruc, razon)
  select distinct on (trim(f->>'ruc')) trim(f->>'ruc'), trim(f->>'razo') from t_e
  where coalesce(trim(f->>'ruc'), '') <> '' and coalesce(trim(f->>'razo'), '') <> ''
  on conflict (ruc) do update set razon = excluded.razon;

  delete from legado.explorador_carga where carga = p_carga or creado < now() - interval '1 day';

  select json_object_agg(estado, n) into v_estados from (select estado, count(*) n from t_cambio group by 1) s;
  return json_build_object('anio', p_anio, 'lineas', v_total, 'asientos', v_estados,
    'meses', (select string_agg(distinct mes, ',' order by mes) from t_e));
end $$;
revoke execute on function public.legado_explorador_aplicar(uuid, int) from public, anon;
grant execute on function public.legado_explorador_aplicar(uuid, int) to authenticated;


select 'listo: funciones de carga del Explorador creadas' as resultado;

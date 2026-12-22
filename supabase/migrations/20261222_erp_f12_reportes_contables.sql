-- =====================================================================
-- Autobody ERP · F12: reportes contables como los del sistema anterior + carga del "Explorador"
--  * Explorador: todas las líneas de asiento por rango de fechas (mismas columnas del sistema anterior).
--  * Movimiento anual: por cuenta (al nivel elegido), saldo inicial, movimiento de cada mes y acumulado.
--  * Movimiento mensual: saldo anterior, debe, haber y saldo del mes.
--  Toman el libro oficial (journal) en los meses que ya tienen asientos y el sistema anterior en los demás.
--  * Carga del Explorador (.xls del sistema anterior): hasta el corte, la contadora lo sube y el sistema
--    sincroniza legado.contable asiento por asiento (agrega los nuevos, reemplaza los que cambiaron).
-- =====================================================================

alter table legado.contable add column if not exists origen text;   -- 'EXPLORADOR' = vino del reporte Explorador

create table if not exists legado.explorador_carga (
  carga uuid not null, n int not null, fila jsonb not null, creado timestamptz not null default now(),
  primary key (carga, n)
);
-- Razón social de cada RUC según el sistema anterior (para nombres que no estén en clientes ni proveedores)
create table if not exists legado.terceros (ruc text primary key, razon text not null);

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

-- ---------- Líneas contables de un año: oficial donde hay asientos, sistema anterior donde no ----------
create or replace function public._conta_lineas(p_anio int)
returns table (tipo text, area text, mes int, voucher text, placa text, cuenta text, ruc text, tdoc text, serie text, documento text,
               fecha date, debe numeric, haber numeric, debe_me numeric, haber_me numeric, glosa text, moneda text, tc numeric, usuario text, fuente text)
language sql stable security definer set search_path = public as $$
  with oficiales as (select distinct j.mes from public.journal j where j.anio = p_anio)
  select case j.libro when 'AP' then 'II' else j.libro end, '1', j.mes, lpad(j.numero::text, 5, '0'), null::text, l.cuenta, l.tercero_doc,
         l.doc_tipo, l.doc_serie, l.doc_numero, j.fecha, l.debe, l.haber, l.debe_me, l.haber_me, coalesce(l.glosa, j.glosa),
         case when j.moneda = 'USD' then 'US$' else 'S/.' end, j.tipo_cambio, u.name, 'OFICIAL'
  from public.journal j join public.journal_lines l on l.journal_id = j.id
  left join public.users u on u.id = j.created_by
  where j.anio = p_anio
  union all
  select c.tipo, c.area, c.mes::int, c.codi, c.plac, c.cuen, c.ruc, c.tdoc, c.seri, c.docu,
         coalesce(c.fech, c.fdoc), coalesce(c.sdeb, 0), coalesce(c.shab, 0), coalesce(c.ddeb, 0), coalesce(c.dhab, 0), c.glos,
         c.mone, c.tc, c.usua, 'ANTERIOR'
  from legado.contable c
  where c.peri = p_anio::text and c.mes ~ '^\d+$' and c.mes::int not in (select o.mes from oficiales o)
    and (coalesce(c.sdeb, 0) <> 0 or coalesce(c.shab, 0) <> 0 or coalesce(c.ddeb, 0) <> 0 or coalesce(c.dhab, 0) <> 0);
$$;
revoke execute on function public._conta_lineas(int) from public, anon, authenticated;

-- Cuenta agrupada al nivel pedido: 1 = 33 · 2 = 33.5 · 3 = 33.5.1 · 4 = cuenta completa
create or replace function public._conta_nivel(p_cuenta text, p_nivel int) returns text
language sql immutable set search_path = public as $$
  select case when p_nivel >= 4 or p_cuenta is null then p_cuenta
    else array_to_string((string_to_array(p_cuenta, '.'))[1:p_nivel], '.') end;
$$;

create or replace function public._conta_nombre(p_anio int, p_cuenta text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.nombre from public.accounts a where a.anio = p_anio and a.codigo = p_cuenta),
    (select trim(pc.deta) from legado.plancuentas pc where pc.peri = p_anio::text and pc.cuen = p_cuenta limit 1),
    '');
$$;
revoke execute on function public._conta_nombre(int, text) from public, anon, authenticated;

-- ---------- Explorador ----------
create or replace function public.conta_explorador(p_desde date, p_hasta date, p_tipo text default null, p_cuenta text default null,
  p_buscar text default null, p_limite int default 200, p_offset int default 0)
returns table (tipo text, area text, mes int, voucher text, placa text, cuenta text, ruc text, razon_social text, tdoc text, serie text,
               documento text, fecha date, debe numeric, haber numeric, debe_me numeric, haber_me numeric, glosa text, moneda text, tc numeric,
               usuario text, cuenta_nombre text, fuente text, total bigint, total_debe numeric, total_haber numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_b text := nullif(upper(trim(coalesce(p_buscar, ''))), '');
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_hasta < p_desde then raise exception 'La fecha final es anterior a la inicial'; end if;
  if p_hasta - p_desde > 800 then raise exception 'Elija un rango de hasta dos años'; end if;
  return query
  with l as (
    select x.* from generate_series(extract(year from p_desde)::int, extract(year from p_hasta)::int) a, lateral public._conta_lineas(a) x
  ),
  f as (
    select l.*, coalesce(s.razon_social, cu.nombre, t.razon) as razon
    from l
    left join public.suppliers s on s.ruc = l.ruc
    left join lateral (select c.nombre from public.customers c where c.dni_ruc = l.ruc limit 1) cu on true
    left join legado.terceros t on t.ruc = l.ruc
    where l.fecha between p_desde and p_hasta
      and (p_tipo is null or l.tipo = p_tipo)
      and (p_cuenta is null or l.cuenta like p_cuenta || '%')
      and (v_b is null or upper(concat_ws(' ', l.glosa, l.ruc, l.documento, l.serie, l.placa, l.voucher)) like '%' || v_b || '%'
           or upper(coalesce(s.razon_social, cu.nombre, t.razon, '')) like '%' || v_b || '%')
  )
  select f.tipo, f.area, f.mes, f.voucher, f.placa, f.cuenta, f.ruc, f.razon, f.tdoc, f.serie, f.documento, f.fecha,
         f.debe, f.haber, f.debe_me, f.haber_me, f.glosa, f.moneda, f.tc, f.usuario, public._conta_nombre(extract(year from f.fecha)::int, f.cuenta), f.fuente,
         count(*) over (), sum(f.debe) over (), sum(f.haber) over ()
  from f
  order by f.fecha, f.mes, f.tipo, f.voucher, f.debe desc
  limit least(greatest(coalesce(p_limite, 200), 1), 5000) offset greatest(coalesce(p_offset, 0), 0);
end $$;
revoke execute on function public.conta_explorador(date, date, text, text, text, int, int) from public, anon;
grant execute on function public.conta_explorador(date, date, text, text, text, int, int) to authenticated;

-- ---------- Movimiento anual ----------
create or replace function public.conta_movimiento_anual(p_anio int, p_nivel int default 1)
returns table (cuenta text, nombre text, inicial numeric, m01 numeric, m02 numeric, m03 numeric, m04 numeric, m05 numeric, m06 numeric,
               m07 numeric, m08 numeric, m09 numeric, m10 numeric, m11 numeric, m12 numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return query
  with g as (
    select public._conta_nivel(l.cuenta, p_nivel) c, l.mes, sum(l.debe - l.haber) s
    from public._conta_lineas(p_anio) l where l.cuenta is not null group by 1, 2
  )
  select g.c, public._conta_nombre(p_anio, g.c),
         round(coalesce(sum(g.s) filter (where g.mes = 0), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 1), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 2), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 3), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 4), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 5), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 6), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 7), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 8), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 9), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 10), 0), 2),
         round(coalesce(sum(g.s) filter (where g.mes = 11), 0), 2), round(coalesce(sum(g.s) filter (where g.mes = 12), 0), 2)
  from g group by g.c
  having bool_or(round(g.s, 2) <> 0)
  order by g.c;
end $$;
revoke execute on function public.conta_movimiento_anual(int, int) from public, anon;
grant execute on function public.conta_movimiento_anual(int, int) to authenticated;

-- ---------- Movimiento mensual ----------
create or replace function public.conta_movimiento_mensual(p_anio int, p_mes int, p_nivel int default 1)
returns table (cuenta text, nombre text, saldo_anterior numeric, debe numeric, haber numeric, saldo numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_mes not between 0 and 12 then raise exception 'Mes no válido'; end if;
  return query
  with g as (
    select public._conta_nivel(l.cuenta, p_nivel) c,
           sum(l.debe - l.haber) filter (where l.mes < p_mes) ant,
           sum(l.debe) filter (where l.mes = p_mes) d, sum(l.haber) filter (where l.mes = p_mes) h
    from public._conta_lineas(p_anio) l where l.cuenta is not null and l.mes <= p_mes group by 1
  )
  select g.c, public._conta_nombre(p_anio, g.c), round(coalesce(g.ant, 0), 2), round(coalesce(g.d, 0), 2), round(coalesce(g.h, 0), 2),
         round(coalesce(g.ant, 0) + coalesce(g.d, 0) - coalesce(g.h, 0), 2)
  from g
  where round(coalesce(g.ant, 0), 2) <> 0 or round(coalesce(g.d, 0), 2) <> 0 or round(coalesce(g.h, 0), 2) <> 0
  order by g.c;
end $$;
revoke execute on function public.conta_movimiento_mensual(int, int, int) from public, anon;
grant execute on function public.conta_movimiento_mensual(int, int, int) to authenticated;

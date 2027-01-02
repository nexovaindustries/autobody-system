-- ERP · F23: consultas pesadas más rápidas. Mismos resultados y permisos; solo cambia cómo se calculan.
-- Antes se clasificaba la cuenta y se limpiaba la placa en cada línea contable (unas 40 mil por año).
-- Ahora primero se agrupa y después se clasifica una vez por cuenta o por placa.

create or replace function public._dash_movimientos(p_anio integer)
returns table(mes integer, cuenta text, neto numeric, libro text, asiento text, tercero text)
language sql stable security definer set search_path to 'public' as $function$
  with oficiales as (
    select distinct j.mes from public.journal j where j.anio = p_anio and j.libro <> 'AP'
  )
  select j.mes, l.cuenta, l.debe - l.haber, j.libro, j.libro || '-' || j.mes || '-' || j.numero, l.tercero_doc
  from public.journal j join public.journal_lines l on l.journal_id = j.id
  where j.anio = p_anio and j.libro <> 'AP'
  union all
  select c.mes::int, c.cuen, c.sdeb - c.shab, c.tipo, c.tipo || '-' || c.mes || '-' || c.codi, c.ruc
  from legado.contable c
  where c.peri = p_anio::text and c.tipo <> 'II'
    and c.mes in ('01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '1', '2', '3', '4', '5', '6', '7', '8', '9')
    and c.mes::int not in (select o.mes from oficiales o);
$function$;

/** Movimiento del año ya sumado por mes, cuenta y libro. */
create or replace function public._dash_saldos(p_anio integer)
returns table(mes integer, cuenta text, libro text, neto numeric)
language sql stable security definer set search_path to 'public' as $function$
  with oficiales as (
    select distinct j.mes from public.journal j where j.anio = p_anio and j.libro <> 'AP'
  )
  select j.mes, l.cuenta, j.libro, sum(l.debe - l.haber)
  from public.journal j join public.journal_lines l on l.journal_id = j.id
  where j.anio = p_anio and j.libro <> 'AP' group by 1, 2, 3
  union all
  select g.mes::int, g.cuen, g.tipo, g.s
  from (select c.mes, c.cuen, c.tipo, sum(c.sdeb - c.shab) s from legado.contable c
        where c.peri = p_anio::text and c.tipo <> 'II' group by 1, 2, 3 offset 0) g
  where g.mes in ('01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '1', '2', '3', '4', '5', '6', '7', '8', '9')
    and g.mes::int not in (select o.mes from oficiales o);
$function$;
revoke execute on function public._dash_saldos(integer) from public, anon, authenticated;
grant execute on function public._dash_saldos(integer) to service_role;

create or replace function public.dashboard_finanzas(p_anio integer)
returns table(mes integer, ventas numeric, costo_variable numeric, costo_fijo numeric, ebitda numeric, depreciacion numeric, financiero numeric, otros_ingresos numeric, resultado numeric, compras numeric, facturas bigint, fuente text)
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with m as materialized (select s.mes, s.cuenta, s.libro, s.neto from public._dash_saldos(p_anio) s),
  rubros as materialized (select u.cuenta, public._dash_rubro(u.cuenta) rubro from (select distinct m.cuenta from m) u),
  oficiales as (select distinct j.mes from public.journal j where j.anio = p_anio and j.libro <> 'AP'),
  r as (
    select m.mes,
      sum(case when u.rubro = 'VENTAS' then -m.neto else 0 end) v,
      sum(case when u.rubro = 'VARIABLE' then m.neto else 0 end) cv,
      sum(case when u.rubro = 'FIJO' then m.neto else 0 end) cf,
      sum(case when u.rubro = 'DEPRECIACION' then m.neto else 0 end) dep,
      sum(case when u.rubro = 'FINANCIERO' then m.neto else 0 end) fin,
      sum(case when u.rubro = 'OTROS_INGRESOS' then -m.neto else 0 end) oi,
      sum(case when m.libro = 'RC' and m.cuenta ~ '^4[23]' then -m.neto else 0 end) comp
    from m left join rubros u on u.cuenta = m.cuenta group by m.mes
  ),
  fac as (
    select j.mes, count(distinct j.numero) n
    from public.journal j join public.journal_lines l on l.journal_id = j.id
    where j.anio = p_anio and j.libro = 'RV' and (l.cuenta like '12%' or l.cuenta like '13%') group by 1
    union all
    select g.mes::int, g.n from (
      select c.mes, count(distinct c.codi) n from legado.contable c
      where c.peri = p_anio::text and c.tipo = 'RV' and (c.cuen like '12%' or c.cuen like '13%') group by 1 offset 0) g
    where g.mes ~ '^\d+$' and g.mes::int between 1 and 12 and g.mes::int not in (select o.mes from oficiales o)
  ),
  meses as (select g::int mes from generate_series(1, 12) g)
  select ms.mes, round(coalesce(r.v, 0), 2), round(coalesce(r.cv, 0), 2), round(coalesce(r.cf, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0), 2),
         round(coalesce(r.dep, 0), 2), round(coalesce(r.fin, 0), 2), round(coalesce(r.oi, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0) - coalesce(r.dep, 0) - coalesce(r.fin, 0) + coalesce(r.oi, 0), 2),
         round(coalesce(r.comp, 0), 2), coalesce(fac.n, 0),
         case when o.mes is not null then 'OFICIAL' when r.mes is not null then 'ANTERIOR' end
  from meses ms left join r on r.mes = ms.mes left join fac on fac.mes = ms.mes left join oficiales o on o.mes = ms.mes
  order by ms.mes;
end $function$;

create or replace function public.dashboard_planilla(p_anio integer)
returns table(mes integer, planilla numeric)
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with p as (
    select m.mes, sum(m.neto) s from public._dash_saldos(p_anio) m
    where m.cuenta like '90.2%' or m.cuenta like '94.2%' or m.cuenta like '95.2%' group by 1
  )
  select g::int, round(coalesce(p.s, 0), 2) from generate_series(1, 12) g left join p on p.mes = g order by 1;
end $function$;

create or replace function public.pyg_existencias(p_anio integer)
returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (with oficiales as (select distinct j.mes from public.journal j where j.anio = p_anio),
    l as (
      select j.mes, coalesce(sum(l.debe - l.haber) filter (where l.cuenta like '2%'), 0) v
      from public.journal j join public.journal_lines l on l.journal_id = j.id
      where j.anio = p_anio group by 1
      union all
      select g.mes::int, g.v from (
        select c.mes, coalesce(sum(coalesce(c.sdeb, 0) - coalesce(c.shab, 0)) filter (where c.cuen like '2%'), 0) v
        from legado.contable c
        where c.peri = p_anio::text
          and (coalesce(c.sdeb, 0) <> 0 or coalesce(c.shab, 0) <> 0 or coalesce(c.ddeb, 0) <> 0 or coalesce(c.dhab, 0) <> 0)
        group by 1 offset 0) g
      where g.mes ~ '^\d+$' and g.mes::int not in (select o.mes from oficiales o)
    ),
    u as (select coalesce(max(l.mes), 0) m from l)
    select jsonb_agg(jsonb_build_object('mes', g, 'saldo', case when g <= u.m then (select coalesce(sum(l.v), 0) from l where l.mes <= g) end) order by g)
    from generate_series(0, 12) g, u);
end $function$;

create or replace function public.almacen_unidades(p_buscar text default null, p_desde date default null, p_hasta date default null)
returns table(placa text, materiales numeric, compras numeric, facturado numeric, ultimo date, registros bigint)
language plpgsql stable security definer set search_path to 'public' as $function$
declare v_b text := nullif(upper(regexp_replace(coalesce(p_buscar, ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  return query
  -- Sistema anterior: primero se suma por placa tal como se escribió y luego se limpia la placa
  with leg as materialized (
    select c.plac, sum(case when c.tipo = 'RC' then c.sdeb - c.shab else 0 end) comp, sum(case when c.tipo = 'RV' then c.sdeb - c.shab else 0 end) fact,
           max(coalesce(c.fdoc, c.fech)) f, count(*) n
    from legado.contable c
    where c.plac <> '' and ((c.tipo = 'RC' and c.cuen like '9%') or (c.tipo = 'RV' and c.cuen like '12%'))
      and (p_desde is null or c.fech >= p_desde) and (p_hasta is null or c.fech <= p_hasta)
    group by c.plac
  ),
  mov as (
    select m.placa_norm pn, m.placa pl, m.cantidad * coalesce(m.costo_unitario, 0) mat, 0::numeric comp, 0::numeric fact, m.fecha::date f, 1::bigint n
    from public.inventory_movements m
    where m.tipo = 'SALIDA' and m.placa_norm is not null
      and (p_desde is null or m.fecha >= p_desde) and (p_hasta is null or m.fecha < p_hasta + 1)
    union all
    select upper(regexp_replace(leg.plac, '[^A-Za-z0-9]', '', 'g')), upper(trim(leg.plac)), 0, leg.comp, leg.fact, leg.f, leg.n from leg
    union all
    -- compras nuevas con placa: los ítems fuera del catálogo; sin ítems, el valor de compra completo
    select upper(regexp_replace(x.pl, '[^A-Za-z0-9]', '', 'g')), x.pl, 0, x.monto, 0, x.f, 1
    from public._compras_placa() x
    where (p_desde is null or x.f >= p_desde) and (p_hasta is null or x.f <= p_hasta)
    union all
    select upper(regexp_replace(i.placa, '[^A-Za-z0-9]', '', 'g')), upper(i.placa), 0, 0,
           i.total * case when i.tipo = '07' then -1 else 1 end, i.fecha_emision, 1
    from public.invoices i
    where i.placa is not null and coalesce(i.estado, '') <> 'ANULADO'
      and (p_desde is null or i.fecha_emision >= p_desde) and (p_hasta is null or i.fecha_emision <= p_hasta)
  )
  select max(mov.pl), round(sum(mov.mat), 2), round(sum(mov.comp), 2), round(sum(mov.fact), 2), max(mov.f), sum(mov.n)::bigint
  from mov
  where mov.pn is not null and length(mov.pn) >= 5 and (v_b is null or mov.pn like '%' || v_b || '%')
  group by mov.pn
  order by max(mov.f) desc nulls last, mov.pn
  limit 300;
end $function$;

create or replace function public.cuentas_gasto(p_anio integer)
returns table(codigo text, nombre text, cargo text, usos bigint)
language sql stable security definer set search_path to 'public' as $function$
  with u as (
    select c.cuen, count(*) n from legado.contable c
    where c.peri in (p_anio::text, (p_anio - 1)::text) and c.tipo = 'RC' and c.cuen like '9%' group by 1
  )
  select a.codigo, a.nombre, a.destino_cargo, coalesce(u.n, 0)
  from public.accounts a left join u on u.cuen = a.codigo
  where a.anio = p_anio and a.activa and a.acepta_movimiento and a.destino_cargo is not null and a.codigo like '9%'
    and public.es_personal()
  order by 4 desc, a.codigo;
$function$;

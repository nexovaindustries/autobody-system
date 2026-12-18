-- =====================================================================
-- Autobody ERP · F10: tarifa por aseguradora/flota, descuento corporativo y dashboard gerencial
--  * pagadores: moneda, tarifa por paño y por hora propias (vacío = la del tipo de cliente).
--    Se agregan las flotas y empresas del sistema anterior que faltaban.
--  * quotations: descuento_pct y descuento (descuento corporativo sobre el valor venta, antes del IGV).
--    subtotal = valor venta neto; subtotal + descuento = valor venta bruto.
--  * dashboard_finanzas / dashboard_detalle / dashboard_personal: ventas, costo variable, costo fijo,
--    EBITDA, proveedores y KPIs del personal. Toman el libro oficial (journal) en los meses que ya
--    tienen asientos y el sistema anterior (legado.contable) en los demás.
--    Clasificación (cuentas de destino 9x, para no contar dos veces la 6x):
--      ventas        70
--      variable      90.3 servicios de terceros de producción · 90.5 materiales y repuestos
--      fijo          resto de 90 (personal de planta 90.2…), 94 administración, 95 ventas
--      depreciación  90.8 · 94.8 · 95.8 (fuera del EBITDA)
--      financiero    97 gastos · 75/77 otros ingresos (fuera del EBITDA)
-- =====================================================================

-- ---------- Tarifas por pagador ----------
alter table public.pagadores add column if not exists moneda text check (moneda in ('PEN', 'USD'));
alter table public.pagadores add column if not exists tarifa_pano numeric(12,2) check (tarifa_pano >= 0);
alter table public.pagadores add column if not exists tarifa_hora numeric(12,2) check (tarifa_hora >= 0);

insert into public.pagadores (nombre, tipo)
select x.nombre, x.tipo from (values
  ('Financiera Confianza', 'EMPRESA'), ('Serlog', 'EMPRESA'), ('Megaflotas', 'EMPRESA'), ('Comité N° 4', 'EMPRESA'),
  ('Consorcio EDAE', 'EMPRESA'), ('Almacenes Santa Clara', 'EMPRESA'), ('Moteurs', 'EMPRESA'), ('Supermix', 'EMPRESA'),
  ('Minera Sur', 'MINERIA'), ('Femaco', 'EMPRESA'), ('Alfametal', 'EMPRESA'), ('Ramsa', 'EMPRESA'), ('Servosa', 'EMPRESA'),
  ('Relsa', 'EMPRESA'), ('Securitas', 'EMPRESA'), ('Macladi Trayser', 'EMPRESA'), ('Inversiones Merma', 'EMPRESA')
) as x(nombre, tipo)
where not exists (select 1 from public.pagadores p where lower(p.nombre) = lower(x.nombre));

-- ---------- Descuento corporativo en la proforma ----------
alter table public.quotations add column if not exists descuento_pct numeric(5,2) not null default 0 check (descuento_pct between 0 and 30);
alter table public.quotations add column if not exists descuento numeric(14,2) not null default 0;

do $$
declare d text := pg_get_functiondef('public.crear_proforma(jsonb)'::regprocedure);
begin
  if position('v_desc_pct' in d) > 0 then return; end if;
  d := replace(d, E'  v_lineas jsonb;\nbegin', E'  v_lineas jsonb;\n  v_desc_pct numeric := 0;\n  v_desc numeric(14,2) := 0;\nbegin');
  d := replace(d, 'v_igv := round(v_sub * 0.18, 2);',
    E'v_desc_pct := least(greatest(coalesce(nullif(p->>''descuento_pct'', '''')::numeric, 0), 0), 30);\n  v_desc := round(v_sub * v_desc_pct / 100, 2);\n  v_igv := round((v_sub - v_desc) * 0.18, 2);');
  d := replace(d, 'v_sub, v_igv, v_sub + v_igv,', 'v_sub - v_desc, v_igv, v_sub - v_desc + v_igv,');
  d := replace(d, 'formato, tipo_pintura)', 'formato, tipo_pintura, descuento_pct, descuento)');
  d := replace(d, 'else ''SOLIDO'' end);', 'else ''SOLIDO'' end, v_desc_pct, v_desc);');
  if position('v_desc_pct numeric' in d) = 0 or position('(v_sub - v_desc) * 0.18' in d) = 0 or position('v_sub - v_desc + v_igv' in d) = 0
     or position('descuento_pct, descuento)' in d) = 0 or position('v_desc_pct, v_desc);' in d) = 0 then
    raise exception 'crear_proforma cambió: no se pudo agregar el descuento';
  end if;
  execute d;
end $$;

-- ---------- Movimientos contables para el dashboard (oficial donde hay, anterior donde no) ----------
create or replace function public._dash_movimientos(p_anio int)
returns table (mes int, cuenta text, neto numeric, libro text, asiento text, tercero text)
language sql stable security definer set search_path = public as $$
  with oficiales as (
    select distinct j.mes from public.journal j where j.anio = p_anio and j.libro <> 'AP'
  )
  select j.mes, l.cuenta, l.debe - l.haber, j.libro, j.libro || '-' || j.mes || '-' || j.numero, l.tercero_doc
  from public.journal j join public.journal_lines l on l.journal_id = j.id
  where j.anio = p_anio and j.libro <> 'AP'
  union all
  select c.mes::int, c.cuen, c.sdeb - c.shab, c.tipo, c.tipo || '-' || c.mes || '-' || c.codi, c.ruc
  from legado.contable c
  where c.peri = p_anio::text and c.tipo <> 'II' and c.mes ~ '^\d+$' and c.mes::int between 1 and 12
    and c.mes::int not in (select o.mes from oficiales o);
$$;
revoke execute on function public._dash_movimientos(int) from public, anon, authenticated;

create or replace function public._dash_rubro(p_cuenta text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_cuenta like '70%' then 'VENTAS'
    when p_cuenta like '90.8%' or p_cuenta like '94.8%' or p_cuenta like '95.8%' then 'DEPRECIACION'
    when p_cuenta like '90.3%' or p_cuenta like '90.5%' then 'VARIABLE'
    when p_cuenta like '90%' or p_cuenta like '94%' or p_cuenta like '95%' then 'FIJO'
    when p_cuenta like '97%' then 'FINANCIERO'
    when p_cuenta like '75%' or p_cuenta like '77%' then 'OTROS_INGRESOS'
  end;
$$;

create or replace function public.dashboard_finanzas(p_anio int)
returns table (mes int, ventas numeric, costo_variable numeric, costo_fijo numeric, ebitda numeric, depreciacion numeric,
               financiero numeric, otros_ingresos numeric, resultado numeric, compras numeric, facturas bigint, fuente text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with m as (select * from public._dash_movimientos(p_anio)),
  r as (
    select m.mes,
      sum(case when public._dash_rubro(m.cuenta) = 'VENTAS' then -m.neto else 0 end) v,
      sum(case when public._dash_rubro(m.cuenta) = 'VARIABLE' then m.neto else 0 end) cv,
      sum(case when public._dash_rubro(m.cuenta) = 'FIJO' then m.neto else 0 end) cf,
      sum(case when public._dash_rubro(m.cuenta) = 'DEPRECIACION' then m.neto else 0 end) dep,
      sum(case when public._dash_rubro(m.cuenta) = 'FINANCIERO' then m.neto else 0 end) fin,
      sum(case when public._dash_rubro(m.cuenta) = 'OTROS_INGRESOS' then -m.neto else 0 end) oi,
      sum(case when m.libro = 'RC' and m.cuenta like '42%' then -m.neto else 0 end) comp,
      count(distinct case when m.libro = 'RV' and m.cuenta like '12%' then m.asiento end) fact
    from m group by m.mes
  ),
  meses as (select g::int mes from generate_series(1, 12) g)
  select ms.mes, round(coalesce(r.v, 0), 2), round(coalesce(r.cv, 0), 2), round(coalesce(r.cf, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0), 2),
         round(coalesce(r.dep, 0), 2), round(coalesce(r.fin, 0), 2), round(coalesce(r.oi, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0) - coalesce(r.dep, 0) - coalesce(r.fin, 0) + coalesce(r.oi, 0), 2),
         round(coalesce(r.comp, 0), 2), coalesce(r.fact, 0),
         case when exists (select 1 from public.journal j where j.anio = p_anio and j.mes = ms.mes and j.libro <> 'AP') then 'OFICIAL'
              when r.mes is not null then 'ANTERIOR' end
  from meses ms left join r on r.mes = ms.mes
  order by ms.mes;
end $$;
revoke execute on function public.dashboard_finanzas(int) from public, anon;
grant execute on function public.dashboard_finanzas(int) to authenticated;

-- Planilla cargada por mes (sueldos 90.2, 94.2, 95.2). En 0 = el mes todavía no tiene la planilla registrada:
-- el dashboard lo marca como incompleto y no lo compara contra las metas.
create or replace function public.dashboard_planilla(p_anio int)
returns table (mes int, planilla numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with p as (
    select m.mes, sum(m.neto) s from public._dash_movimientos(p_anio) m
    where m.cuenta like '90.2%' or m.cuenta like '94.2%' or m.cuenta like '95.2%' group by 1
  )
  select g::int, round(coalesce(p.s, 0), 2) from generate_series(1, 12) g left join p on p.mes = g order by 1;
end $$;
revoke execute on function public.dashboard_planilla(int) from public, anon;
grant execute on function public.dashboard_planilla(int) to authenticated;

-- Detalle de un año (o de un mes): costos por cuenta y compras por proveedor
create or replace function public.dashboard_detalle(p_anio int, p_mes int default null)
returns table (grupo text, clave text, nombre text, monto numeric, documentos bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with m as (select * from public._dash_movimientos(p_anio) x where p_mes is null or x.mes = p_mes),
  costos as (
    select public._dash_rubro(m.cuenta) g, m.cuenta, sum(m.neto) s, count(*) n
    from m where public._dash_rubro(m.cuenta) in ('VARIABLE', 'FIJO') group by 1, 2
  ),
  prov as (
    select m.tercero, -sum(m.neto) s, count(distinct m.asiento) n
    from m where m.libro = 'RC' and m.cuenta like '42%' and m.tercero is not null group by 1
  )
  (select c.g, c.cuenta, coalesce(a.nombre, c.cuenta), round(c.s, 2), c.n
   from costos c left join public.accounts a on a.anio = p_anio and a.codigo = c.cuenta
   where c.s <> 0 order by c.s desc limit 40)
  union all
  (select 'PROVEEDOR', p.tercero, coalesce(s.razon_social, p.tercero), round(p.s, 2), p.n
   from prov p left join public.suppliers s on s.ruc = p.tercero
   where p.s > 0 order by p.s desc limit 15);
end $$;
revoke execute on function public.dashboard_detalle(int, int) from public, anon;
grant execute on function public.dashboard_detalle(int, int) to authenticated;

-- KPIs del personal: producción (etapas), calidad (rechazos), tiempos y materiales retirados del almacén
create or replace function public.dashboard_personal(p_desde date, p_hasta date)
returns table (empleado_id text, nombres text, area text, cargo text, etapas_terminadas bigint, etapas_rechazadas bigint,
               ots bigint, horas_etapas numeric, horas_promedio numeric, materiales numeric, vales bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with e as (select * from public.employees where activo),
  st as (
    select s.responsable_id rid,
      count(*) filter (where s.estado = 'TERMINADA') term,
      count(*) filter (where s.estado = 'RECHAZADA') rech,
      count(distinct s.orden_id) ots,
      sum(extract(epoch from (s.fin - s.inicio)) / 3600) filter (where s.fin is not null and s.inicio is not null) horas
    from public.order_stages s
    where s.responsable_id is not null and coalesce(s.fin, s.inicio, s.created_at) >= p_desde and coalesce(s.fin, s.inicio, s.created_at) < p_hasta + 1
    group by 1
  ),
  mat_todo as (
    select m.responsable r, sum(m.cantidad * coalesce(m.costo_unitario, 0)) monto, count(*) n
    from public.inventory_movements m
    where m.tipo = 'SALIDA' and m.responsable is not null and m.fecha >= p_desde and m.fecha < p_hasta + 1
    group by 1
  ),
  mat_emp as (
    select mt.r, e.id from mat_todo mt
    join e on mt.r = e.nombres or (e.dni is not null and length(e.dni) >= 8 and mt.r like '%(' || e.dni || ')')
  ),
  mat as (select me.id, sum(mt.monto) monto, sum(mt.n) n from mat_todo mt join mat_emp me on me.r = mt.r group by 1)
  select e.id, e.nombres, e.area, e.cargo, coalesce(st.term, 0), coalesce(st.rech, 0), coalesce(st.ots, 0),
         round(coalesce(st.horas, 0), 1), round(coalesce(st.horas / nullif(st.term + st.rech, 0), 0), 1),
         round(coalesce(mat.monto, 0), 2), coalesce(mat.n, 0)::bigint
  from e left join st on st.rid = e.id left join mat on mat.id = e.id
  union all
  -- quienes retiraron material y no están en la ficha de personal (p. ej. del sistema anterior)
  select null, mt.r, 'SIN FICHA', null, 0::bigint, 0::bigint, 0::bigint, 0::numeric, 0::numeric, round(mt.monto, 2), mt.n
  from mat_todo mt where not exists (select 1 from mat_emp me where me.r = mt.r)
  order by 5 desc, 10 desc, 2;
end $$;
revoke execute on function public.dashboard_personal(date, date) from public, anon;
grant execute on function public.dashboard_personal(date, date) to authenticated;

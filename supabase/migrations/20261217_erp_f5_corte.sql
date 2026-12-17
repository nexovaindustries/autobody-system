-- ERP · Fase 5: corte contable. Traspaso del sistema anterior (legado.contable) al libro oficial (journal),
-- un año por vez, y conciliación mes a mes. Se ejecuta el día del corte (ADMIN):
--   select public.legado_migrar_anio(2022); … (2023, 2024, 2025, 2026 hasta el mes del corte)
--   select * from public.legado_cuadre_mensual(2025);   -- debe salir todo en cero
--   select * from public.legado_conciliar(2025);         -- cuentas con diferencia (vacío = cuadra)

-- 1) Libro de recibos por honorarios del sistema anterior
alter table public.journal drop constraint if exists journal_libro_check;
alter table public.journal add constraint journal_libro_check check (libro in ('RV', 'RC', 'CB', 'DI', 'AP', 'CI', 'RH'));

-- 2) Tipos de comprobante (catálogo 10 SUNAT) que usa el histórico
insert into public.tipos_comprobante (codigo, nombre, clase) values
  ('05', 'Boleto de transporte aéreo', 'COMPROBANTE'),
  ('10', 'Recibo por arrendamiento', 'OTRO'),
  ('18', 'Documento emitido por AFP', 'OTRO'),
  ('19', 'Boleto o entrada a espectáculos públicos', 'COMPROBANTE'),
  ('30', 'Documento de entidades del sistema financiero (tarjetas)', 'OTRO'),
  ('40', 'Comprobante de percepción', 'OTRO'),
  ('50', 'Declaración Única de Aduanas (DUA)', 'OTRO'),
  ('53', 'Declaración de mensajería o courier', 'OTRO'),
  ('54', 'Liquidación de cobranza', 'OTRO')
on conflict (codigo) do nothing;

-- 3) Ajustes explícitos al histórico (visibles para Contabilidad; no se esconden en el código)
create table if not exists legado.ajustes (
  peri text not null, mes text not null, tipo text not null, codi text not null, cont text,
  campo text not null check (campo in ('cuenta', 'fecha')),
  valor text not null,
  motivo text not null,
  primary key (peri, mes, tipo, codi, campo, cont)
);
insert into legado.ajustes values
  ('2024', '11', 'RV', '00009', '2', 'cuenta', '70.4.1.001', 'F001-2316: la base imponible (49.20) quedó sin cuenta en el sistema anterior; corresponde a ingresos por servicios'),
  ('2022', '10', 'DI', '00015', '', 'fecha', '2022-10-14', 'Fecha digitada como 2023-10-14 en un asiento del período 2022-10')
on conflict do nothing;

-- 4) Traspaso de un año
create or replace function public.legado_migrar_anio(p_anio int, p_hasta_mes int default 12) returns json
language plpgsql volatile security definer set search_path = public as $$
declare
  v_peri text := p_anio::text;
  v_asientos int; v_lineas int; v_debe numeric; v_haber numeric; v_omitidas int;
begin
  if not public.es_admin() then raise exception 'Solo un administrador hace el corte'; end if;
  if p_hasta_mes not between 0 and 12 then raise exception 'Mes de corte no válido'; end if;
  if exists (select 1 from public.journal where anio = p_anio and origen_tipo = 'LEGADO') then
    raise exception 'El año % ya fue traspasado', p_anio;
  end if;
  if exists (select 1 from public.periodos where anio = p_anio and mes <= p_hasta_mes and estado = 'CERRADO') then
    raise exception 'Hay períodos cerrados en %: ábralos antes del traspaso', p_anio;
  end if;
  if not exists (select 1 from public.accounts where anio = p_anio) then raise exception 'No hay plan de cuentas para %', p_anio; end if;

  -- Varios años en una misma transacción: se limpian las tablas de trabajo del año anterior
  drop table if exists pg_temp.t_lin, pg_temp.t_cab, pg_temp.t_map;
  insert into public.periodos (anio, mes) select p_anio, m from generate_series(0, p_hasta_mes) m on conflict do nothing;

  -- Líneas con efecto en soles, con los ajustes aplicados
  create temp table t_lin on commit drop as
  select c.peri, c.mes, c.tipo, c.codi, c.cont, c.iden,
         coalesce(c.cuen, aj.valor) as cuenta,
         coalesce(c.sdeb, 0) as debe, coalesce(c.shab, 0) as haber, coalesce(c.ddeb, 0) as debe_me, coalesce(c.dhab, 0) as haber_me,
         c.fech, c.mone, c.tc, c.ruc, c.tdoc, c.seri, c.docu, c.glos
  from legado.contable c
  left join legado.ajustes aj on aj.peri = c.peri and aj.mes = c.mes and aj.tipo = c.tipo and aj.codi = c.codi and aj.cont = c.cont and aj.campo = 'cuenta'
  where c.peri = v_peri and c.mes::int <= p_hasta_mes and (coalesce(c.sdeb, 0) <> 0 or coalesce(c.shab, 0) <> 0);

  select count(*) into v_omitidas from legado.contable c where c.peri = v_peri and c.mes::int <= p_hasta_mes and coalesce(c.sdeb, 0) = 0 and coalesce(c.shab, 0) = 0;
  if exists (select 1 from t_lin where cuenta is null) then
    raise exception 'Hay líneas sin cuenta en %: regístrelas en legado.ajustes', p_anio;
  end if;

  -- Cabeceras (un asiento por período, libro y número del sistema anterior)
  create temp table t_cab on commit drop as
  select l.peri, l.mes, l.tipo, l.codi,
         case l.tipo when 'II' then 'AP' else l.tipo end as libro,
         l.mes::int as mes_n,
         case when l.mes = '00' then make_date(p_anio, 1, 1)
              else coalesce((select aj.valor::date from legado.ajustes aj where aj.peri = l.peri and aj.mes = l.mes and aj.tipo = l.tipo and aj.codi = l.codi and aj.campo = 'fecha'),
                            min(l.fech) filter (where extract(year from l.fech) = p_anio and extract(month from l.fech) = l.mes::int),
                            make_date(p_anio, l.mes::int, 1)) end as fecha,
         case when bool_or(l.mone = 'US$') then 'USD' else 'PEN' end as moneda,
         coalesce(max(l.tc) filter (where l.mone = 'US$'), 1) as tc,
         coalesce(left(max(l.glos), 300), l.tipo || ' ' || l.codi) as glosa
  from t_lin l
  group by l.peri, l.mes, l.tipo, l.codi;

  create temp table t_map (id bigint, origen_id text) on commit drop;
  with ins as (
    insert into public.journal (anio, mes, libro, numero, fecha, glosa, moneda, tipo_cambio, operacion, origen_tipo, origen_id, created_by)
    select p_anio, c.mes_n, c.libro, c.codi::int, c.fecha, c.glosa, c.moneda, case when c.moneda = 'USD' and c.tc > 0 then c.tc else 1 end,
           'legado', 'LEGADO', concat_ws('-', c.peri, c.mes, c.tipo, c.codi), (select auth.uid())::text
    from t_cab c
    order by c.mes_n, c.libro, c.codi
    returning id, origen_id)
  insert into t_map select id, origen_id from ins;

  insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, tercero_doc, doc_tipo, doc_serie, doc_numero, glosa)
  select m.id, row_number() over (partition by m.id order by nullif(l.cont, '')::int nulls last, l.iden), p_anio, l.cuenta,
         l.debe, l.haber, l.debe_me, l.haber_me, nullif(l.ruc, ''),
         (select t.codigo from public.tipos_comprobante t where t.codigo = l.tdoc), nullif(l.seri, ''), nullif(l.docu, ''), left(l.glos, 300)
  from t_lin l
  join t_map m on m.origen_id = concat_ws('-', l.peri, l.mes, l.tipo, l.codi);

  -- Los correlativos de asientos siguen después del último número migrado
  insert into public.contadores (clave, ultimo)
  select format('ASI-%s-%s-%s', p_anio, lpad(c.mes_n::text, 2, '0'), c.libro), max(c.codi::int) from t_cab c group by c.mes_n, c.libro
  on conflict (clave) do update set ultimo = greatest(public.contadores.ultimo, excluded.ultimo), updated_at = now();

  select count(*), sum(debe), sum(haber) into v_lineas, v_debe, v_haber from t_lin;
  select count(*) into v_asientos from t_cab;
  return json_build_object('anio', p_anio, 'hasta_mes', p_hasta_mes, 'asientos', v_asientos, 'lineas', v_lineas,
    'debe', v_debe, 'haber', v_haber, 'lineas_en_cero_omitidas', v_omitidas);
end $$;
revoke all on function public.legado_migrar_anio(int, int) from public, anon;
grant execute on function public.legado_migrar_anio(int, int) to authenticated;

-- 5) Cuadre mensual: sistema anterior vs libro oficial (en soles)
create or replace function public.legado_cuadre_mensual(p_anio int)
returns table (mes int, legado_debe numeric, legado_haber numeric, oficial_debe numeric, oficial_haber numeric, diferencia numeric)
language sql stable security definer set search_path = public as $$
  with l as (
    select c.mes::int m, sum(coalesce(c.sdeb, 0)) d, sum(coalesce(c.shab, 0)) h from legado.contable c where c.peri = p_anio::text group by 1),
  o as (
    select j.mes m, sum(jl.debe) d, sum(jl.haber) h from public.journal j join public.journal_lines jl on jl.journal_id = j.id
    where j.anio = p_anio and j.origen_tipo = 'LEGADO' group by 1)
  select coalesce(l.m, o.m), coalesce(l.d, 0), coalesce(l.h, 0), coalesce(o.d, 0), coalesce(o.h, 0),
         (coalesce(l.d, 0) - coalesce(o.d, 0)) + (coalesce(l.h, 0) - coalesce(o.h, 0))
  from l full join o on o.m = l.m
  where public.tiene_rol('CONTABILIDAD', 'GERENCIA')
  order by 1;
$$;
revoke all on function public.legado_cuadre_mensual(int) from public, anon;
grant execute on function public.legado_cuadre_mensual(int) to authenticated;

-- 6) Conciliación por cuenta y mes: solo lo que no cuadra (vacío = todo cuadra)
create or replace function public.legado_conciliar(p_anio int)
returns table (mes int, cuenta text, legado_debe numeric, legado_haber numeric, oficial_debe numeric, oficial_haber numeric)
language sql stable security definer set search_path = public as $$
  with l as (
    select c.mes::int m, coalesce(c.cuen, aj.valor) cta, sum(coalesce(c.sdeb, 0)) d, sum(coalesce(c.shab, 0)) h
    from legado.contable c
    left join legado.ajustes aj on aj.peri = c.peri and aj.mes = c.mes and aj.tipo = c.tipo and aj.codi = c.codi and aj.cont = c.cont and aj.campo = 'cuenta'
    where c.peri = p_anio::text and (coalesce(c.sdeb, 0) <> 0 or coalesce(c.shab, 0) <> 0) group by 1, 2),
  o as (
    select j.mes m, jl.cuenta cta, sum(jl.debe) d, sum(jl.haber) h from public.journal j join public.journal_lines jl on jl.journal_id = j.id
    where j.anio = p_anio and j.origen_tipo = 'LEGADO' group by 1, 2)
  select coalesce(l.m, o.m), coalesce(l.cta, o.cta), l.d, l.h, o.d, o.h
  from l full join o on o.m = l.m and o.cta = l.cta
  where public.tiene_rol('CONTABILIDAD', 'GERENCIA')
    and (coalesce(l.d, 0) <> coalesce(o.d, 0) or coalesce(l.h, 0) <> coalesce(o.h, 0))
  order by 1, 2;
$$;
revoke all on function public.legado_conciliar(int) from public, anon;
grant execute on function public.legado_conciliar(int) to authenticated;

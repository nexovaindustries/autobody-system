-- ERP · Legado: copia del sistema anterior (MySQL "autobody") para consulta, conciliación y corte.
-- Esquema NO expuesto por la API. Se recarga entera con cada backup nuevo; NO es la contabilidad oficial.
-- El paso al libro oficial (journal) se hace el día del corte con legado_migrar_anio.
create schema if not exists legado;

create table if not exists legado.contable (
  iden bigint, area text, peri text, mes text, tipo text, codi text, movi text, cuen text, auxi text,
  sdeb numeric, shab numeric, ddeb numeric, dhab numeric, mone text, tc numeric, exon numeric, neto numeric, igv numeric,
  fech date, fdoc date, fven date, ruc text, tdoc text, seri text, docu text, sald numeric, esta text, glos text,
  tcue text, cont text, afec text, usua text, fope text, estt text, asig text, gast text, impo bigint,
  tdoc1 text, seri1 text, docu1 text, fech1 text, otro numeric, detr text, rete text, perc text,
  detm numeric, retm numeric, perm numeric, edet text, ddet text, fdet text, rela text, pago text, dref text,
  usu1 text, fope1 text, usua1 text, cent text, dist text, plac text, pres text, plac1 text, pres1 text, plac2 text, pres2 text
);

create table if not exists legado.plancuentas (
  peri text, cuen text, nive text, deta text, vent bigint, comp bigint, anti bigint, ctac bigint, tcta text,
  gast bigint, cost bigint, acti bigint, alma bigint, caja bigint, tcaj text, inve bigint, natu bigint, func bigint,
  auto bigint, deb1 text, hab1 text, mone text, mdebe numeric, mhabe numeric, idebe numeric, ihabe numeric,
  sdebe numeric, shabe numeric, auxi text, control text, auxi1 text
);

create index if not exists contable_asiento_idx on legado.contable (peri, mes, tipo, codi);
create index if not exists contable_cuenta_idx on legado.contable (peri, cuen);
create index if not exists plancuentas_idx on legado.plancuentas (peri, cuen);

-- Resto de tablas del legado: fila completa como objeto JSON
create table if not exists legado.filas (
  tabla text not null,
  n int not null,
  datos jsonb not null,
  primary key (tabla, n)
);

create table if not exists legado.cargas (
  id bigint generated always as identity primary key,
  tabla text not null,
  filas int not null,
  usuario text,
  created_at timestamptz not null default now()
);

-- Carga por lotes (solo ADMIN). p_reiniciar = true vacía esa tabla del legado antes del lote.
create or replace function public.legado_cargar(p_tabla text, p_desde int, p_filas jsonb, p_reiniciar boolean default false)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede cargar el legado';
  end if;
  if p_tabla = 'password' then
    raise exception 'La tabla password del sistema anterior no se migra';
  end if;
  if p_tabla = 'contable' then
    if p_reiniciar then delete from legado.contable where true; end if;
    insert into legado.contable select * from jsonb_populate_recordset(null::legado.contable, p_filas);
  elsif p_tabla = 'plancuentas' then
    if p_reiniciar then delete from legado.plancuentas where true; end if;
    insert into legado.plancuentas select * from jsonb_populate_recordset(null::legado.plancuentas, p_filas);
  else
    if p_reiniciar then delete from legado.filas where tabla = p_tabla; end if;
    insert into legado.filas (tabla, n, datos)
    select p_tabla, p_desde + (o - 1)::int, e from jsonb_array_elements(p_filas) with ordinality as x(e, o);
  end if;
  get diagnostics v_n = row_count;
  insert into legado.cargas (tabla, filas, usuario) values (p_tabla, v_n, (select auth.uid())::text);
  return v_n;
end;
$$;

revoke all on function public.legado_cargar(text, int, jsonb, boolean) from public, anon;
grant execute on function public.legado_cargar(text, int, jsonb, boolean) to authenticated;

-- Resumen del legado por mes y libro, en soles (ADMIN / CONTABILIDAD / GERENCIA)
create or replace function public.legado_resumen(p_anio int)
returns table (mes text, libro text, asientos bigint, lineas bigint, debe numeric, haber numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.tiene_rol('ADMIN', 'CONTABILIDAD', 'GERENCIA') then
    raise exception 'Sin permiso';
  end if;
  return query
    select c.mes, c.tipo, count(distinct c.codi), count(*), sum(c.sdeb), sum(c.shab)
    from legado.contable c
    where c.peri = p_anio::text
    group by c.mes, c.tipo
    order by c.mes, c.tipo;
end;
$$;

revoke all on function public.legado_resumen(int) from public, anon;
grant execute on function public.legado_resumen(int) to authenticated;

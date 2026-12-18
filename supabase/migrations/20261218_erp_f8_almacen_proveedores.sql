-- =====================================================================
-- Autobody ERP · F8: Almacén (general y por unidad/placa) y Proveedores
--  * Catálogo de productos del sistema anterior (602) con su grupo.
--  * Kardex del sistema anterior (detallado: C = compra → ENTRADA, T = vale de salida → SALIDA a una placa).
--    El neto del kardex coincide con el stock del sistema anterior en los 602 productos.
--  * Movimientos con placa, presupuesto/O.T., responsable y documento.
--  * Por unidad (placa): materiales sacados del almacén + compras cargadas a la placa (cuentas 9x)
--    + lo facturado a esa placa (cuenta 12), del sistema anterior y del nuevo.
--  * Proveedores: historial de compras (registro de compras del sistema anterior + compras nuevas).
-- legado_migrar_almacen() se puede volver a correr el día del corte: borra y recarga lo LEGADO.
-- =====================================================================

alter table public.parts add column if not exists grupo text;
alter table public.parts add column if not exists tipo text;      -- MP materia prima · PT producto · SE servicio · IN insumo
alter table public.parts add column if not exists origen text;

alter table public.inventory_movements add column if not exists placa text;
alter table public.inventory_movements add column if not exists presupuesto text;
alter table public.inventory_movements add column if not exists responsable text;
alter table public.inventory_movements add column if not exists documento text;
alter table public.inventory_movements add column if not exists placa_norm text
  generated always as (nullif(upper(regexp_replace(coalesce(placa, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored;

create index if not exists inventory_movements_part_idx on public.inventory_movements (part_id, fecha);
create index if not exists inventory_movements_placa_idx on public.inventory_movements (placa_norm) where placa_norm is not null;
create index if not exists inventory_movements_origen_idx on public.inventory_movements (origen_tipo);
create index if not exists contable_placa_idx on legado.contable ((upper(regexp_replace(plac, '[^A-Za-z0-9]', '', 'g')))) where coalesce(plac, '') <> '';
create index if not exists contable_ruc_rc_idx on legado.contable (ruc) where tipo = 'RC';
create index if not exists invoices_placa_idx on public.invoices ((upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g')))) where placa is not null;

-- Stock y costo promedio (de las entradas con costo)
-- Columnas nuevas al final (create or replace no permite reordenar las existentes)
create or replace view public.inventario with (security_invoker = true) as
  select p.id, p.codigo, p.descripcion, p.unidad, p.marca, p.stock_minimo,
         coalesce(sum(case when m.tipo = 'SALIDA' then -m.cantidad else m.cantidad end), 0) as stock,
         p.grupo, p.tipo, p.activo,
         round(coalesce(sum(m.cantidad * m.costo_unitario) filter (where m.tipo = 'ENTRADA' and m.costo_unitario > 0)
               / nullif(sum(m.cantidad) filter (where m.tipo = 'ENTRADA' and m.costo_unitario > 0), 0), 0), 4) as costo_promedio,
         max(m.fecha) as ultimo_movimiento
  from public.parts p left join public.inventory_movements m on m.part_id = p.id
  group by p.id;
grant select on public.inventario to authenticated;

-- ---------- Movimiento manual de almacén ----------
create or replace function public.almacen_movimiento(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_tipo text := upper(coalesce(p->>'tipo', ''));
  v_part text := p->>'part_id';
  v_cant numeric := nullif(p->>'cantidad', '')::numeric;
  v_stock numeric; v_costo numeric; v_orden text;
  v_placa text := nullif(upper(trim(coalesce(p->>'placa', ''))), '');
  v_id text;
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO') then raise exception 'Sin permiso para mover el almacén'; end if;
  if v_tipo not in ('ENTRADA', 'SALIDA', 'AJUSTE') then raise exception 'Tipo de movimiento no válido'; end if;
  if v_cant is null or v_cant = 0 or (v_tipo <> 'AJUSTE' and v_cant < 0) then raise exception 'Cantidad no válida'; end if;
  select stock, costo_promedio into v_stock, v_costo from public.inventario where id = v_part;
  if not found then raise exception 'Producto no encontrado'; end if;

  if nullif(p->>'numero_ot', '') is not null then
    select o.id, coalesce(v_placa, upper(v.placa)) into v_orden, v_placa
    from public.orders o left join public.vehicles v on v.id = o."vehiculoId"
    where o.numero_ot = (p->>'numero_ot')::int;
    if v_orden is null then raise exception 'No existe la O.T. %', p->>'numero_ot'; end if;
  end if;

  if v_tipo = 'SALIDA' and v_cant > v_stock then
    raise exception 'Stock insuficiente: hay % y se quiere sacar %', v_stock, v_cant;
  end if;
  if v_tipo = 'AJUSTE' then
    if coalesce(trim(p->>'nota'), '') = '' then raise exception 'Indique el motivo del ajuste'; end if;
    if v_stock + v_cant < 0 then raise exception 'El ajuste deja el stock en negativo (hay %)', v_stock; end if;
  end if;
  if v_tipo = 'ENTRADA' and coalesce(nullif(p->>'costo_unitario', '')::numeric, -1) < 0 then
    raise exception 'Indique el costo unitario de la entrada';
  end if;

  insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, orden_id, placa,
    presupuesto, responsable, documento, nota, created_by)
  values (v_part,
    coalesce(((nullif(p->>'fecha', ''))::date + time '12:00') at time zone 'America/Lima', now()),
    v_tipo, v_cant,
    case when v_tipo = 'ENTRADA' then (p->>'costo_unitario')::numeric else v_costo end,
    'manual', v_orden, v_placa,
    nullif(trim(coalesce(p->>'presupuesto', '')), ''), nullif(trim(coalesce(p->>'responsable', '')), ''),
    nullif(trim(coalesce(p->>'documento', '')), ''), nullif(trim(coalesce(p->>'nota', '')), ''),
    (select auth.uid())::text)
  returning id into v_id;
  return json_build_object('id', v_id);
end $$;
revoke execute on function public.almacen_movimiento(jsonb) from public, anon;
grant execute on function public.almacen_movimiento(jsonb) to authenticated;

-- ---------- Por unidad (placa): resumen ----------
create or replace function public.almacen_unidades(p_buscar text default null, p_desde date default null, p_hasta date default null)
returns table (placa text, materiales numeric, compras numeric, facturado numeric, ultimo date, registros bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_b text := nullif(upper(regexp_replace(coalesce(p_buscar, ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  return query
  with mov as (
    -- materiales del almacén
    select m.placa_norm pn, m.placa pl, m.cantidad * coalesce(m.costo_unitario, 0) mat, 0::numeric comp, 0::numeric fact, m.fecha::date f
    from public.inventory_movements m
    where m.tipo = 'SALIDA' and m.placa_norm is not null
      and (p_desde is null or m.fecha >= p_desde) and (p_hasta is null or m.fecha < p_hasta + 1)
    union all
    -- compras cargadas a la placa en el sistema anterior (cuentas 9x, en soles)
    select upper(regexp_replace(c.plac, '[^A-Za-z0-9]', '', 'g')), upper(trim(c.plac)), 0, c.sdeb - c.shab, 0, coalesce(c.fdoc, c.fech)
    from legado.contable c
    where c.tipo = 'RC' and coalesce(c.plac, '') <> '' and c.cuen like '9%'
      and (p_desde is null or c.fech >= p_desde) and (p_hasta is null or c.fech <= p_hasta)
    union all
    -- compras nuevas con O.T.
    select upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')), upper(v.placa), 0,
           pi.total * case when pu.moneda = 'USD' then coalesce(pu.tipo_cambio, 1) else 1 end, 0, pu.fecha_emision
    from public.purchase_items pi
    join public.purchases pu on pu.id = pi.purchase_id and pu.estado <> 'ANULADA'
    join public.orders o on o.id = coalesce(pi.orden_id, pu.orden_id)
    join public.vehicles v on v.id = o."vehiculoId"
    where pi.part_id is null  -- los repuestos del catálogo ya cuentan como material (entrada y salida a la placa)
      and (p_desde is null or pu.fecha_emision >= p_desde) and (p_hasta is null or pu.fecha_emision <= p_hasta)
    union all
    -- facturado en el sistema anterior (cuenta 12, con IGV)
    select upper(regexp_replace(c.plac, '[^A-Za-z0-9]', '', 'g')), upper(trim(c.plac)), 0, 0, c.sdeb - c.shab, coalesce(c.fdoc, c.fech)
    from legado.contable c
    where c.tipo = 'RV' and coalesce(c.plac, '') <> '' and c.cuen like '12%'
      and (p_desde is null or c.fech >= p_desde) and (p_hasta is null or c.fech <= p_hasta)
    union all
    -- facturado en el sistema nuevo (NC resta)
    select upper(regexp_replace(i.placa, '[^A-Za-z0-9]', '', 'g')), upper(i.placa), 0, 0,
           i.total * case when i.tipo = '07' then -1 else 1 end, i.fecha_emision
    from public.invoices i
    where i.placa is not null and coalesce(i.estado, '') <> 'ANULADO'
      and (p_desde is null or i.fecha_emision >= p_desde) and (p_hasta is null or i.fecha_emision <= p_hasta)
  )
  select max(mov.pl), round(sum(mov.mat), 2), round(sum(mov.comp), 2), round(sum(mov.fact), 2), max(mov.f), count(*)
  from mov
  where mov.pn is not null and length(mov.pn) >= 5 and (v_b is null or mov.pn like '%' || v_b || '%')
  group by mov.pn
  order by max(mov.f) desc nulls last
  limit 300;
end $$;
revoke execute on function public.almacen_unidades(text, date, date) from public, anon;
grant execute on function public.almacen_unidades(text, date, date) to authenticated;

-- ---------- Por unidad (placa): detalle ----------
create or replace function public.almacen_unidad_detalle(p_placa text)
returns table (fecha date, origen text, documento text, descripcion text, cantidad numeric, unidad text,
               importe numeric, tercero text, referencia text, responsable text)
language plpgsql stable security definer set search_path = public as $$
declare v_pn text := upper(regexp_replace(coalesce(p_placa, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  if length(v_pn) < 5 then return; end if;
  return query
  select * from (
    select m.fecha::date, 'ALMACEN'::text, m.documento, coalesce(p.codigo || ' · ', '') || p.descripcion, m.cantidad, p.unidad,
           round(m.cantidad * coalesce(m.costo_unitario, 0), 2), null::text,
           coalesce('O.T. ' || o.numero_ot, 'Presup. ' || m.presupuesto), m.responsable
    from public.inventory_movements m
    join public.parts p on p.id = m.part_id
    left join public.orders o on o.id = m.orden_id
    where m.tipo = 'SALIDA' and m.placa_norm = v_pn
    union all
    -- el documento y el proveedor están en la línea de la 42 del mismo asiento
    select coalesce(c.fdoc, c.fech), 'COMPRA', concat_ws('-', d.tdoc || ' ' || d.seri, d.docu), c.glos, null::numeric, null::text,
           c.sdeb - c.shab, coalesce(s.razon_social, d.ruc), nullif('Presup. ' || nullif(c.pres, ''), ''), null::text
    from legado.contable c
    left join lateral (select c2.tdoc, c2.seri, c2.docu, c2.ruc from legado.contable c2
                       where c2.peri = c.peri and c2.mes = c.mes and c2.tipo = 'RC' and c2.codi = c.codi and c2.cuen like '42%' and c2.ruc is not null
                       limit 1) d on true
    left join public.suppliers s on s.ruc = coalesce(c.ruc, d.ruc)
    where c.tipo = 'RC' and coalesce(c.plac, '') <> '' and c.cuen like '9%'
      and upper(regexp_replace(c.plac, '[^A-Za-z0-9]', '', 'g')) = v_pn
    union all
    select pu.fecha_emision, 'COMPRA', pu.doc_tipo || ' ' || pu.serie || '-' || pu.numero, pi.descripcion, pi.cantidad, pi.unidad,
           pi.total * case when pu.moneda = 'USD' then coalesce(pu.tipo_cambio, 1) else 1 end, s.razon_social, 'O.T. ' || o.numero_ot, null
    from public.purchase_items pi
    join public.purchases pu on pu.id = pi.purchase_id and pu.estado <> 'ANULADA'
    join public.suppliers s on s.id = pu.supplier_id
    join public.orders o on o.id = coalesce(pi.orden_id, pu.orden_id)
    join public.vehicles v on v.id = o."vehiculoId"
    where pi.part_id is null and upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) = v_pn
    union all
    select coalesce(c.fdoc, c.fech), 'FACTURA', concat_ws('-', c.tdoc || ' ' || c.seri, c.docu), c.glos, null, null,
           c.sdeb - c.shab, c.ruc, nullif('Presup. ' || nullif(c.pres, ''), ''), null
    from legado.contable c
    where c.tipo = 'RV' and coalesce(c.plac, '') <> '' and c.cuen like '12%'
      and upper(regexp_replace(c.plac, '[^A-Za-z0-9]', '', 'g')) = v_pn
    union all
    select i.fecha_emision, 'FACTURA', i.tipo || ' ' || i.serie || '-' || i.numero, i.receptor_nombre, null, null,
           i.total * case when i.tipo = '07' then -1 else 1 end, i.receptor_doc, null, null
    from public.invoices i
    where i.placa is not null and coalesce(i.estado, '') <> 'ANULADO'
      and upper(regexp_replace(i.placa, '[^A-Za-z0-9]', '', 'g')) = v_pn
  ) x
  order by 1 desc, 2;
end $$;
revoke execute on function public.almacen_unidad_detalle(text) from public, anon;
grant execute on function public.almacen_unidad_detalle(text) to authenticated;

-- ---------- Proveedor: historial de compras ----------
create or replace function public.proveedor_historial(p_ruc text)
returns table (fecha date, documento text, glosa text, moneda text, total numeric, origen text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return query
  select * from (
    -- Registro de compras del sistema anterior: la línea de la 42 lleva el total del documento
    select min(coalesce(c.fdoc, c.fech)), concat_ws('-', min(c.tdoc) || ' ' || min(c.seri), min(c.docu)), min(c.glos),
           case when min(c.mone) like 'US%' then 'USD' else 'PEN' end,
           case when min(c.mone) like 'US%' then sum(c.dhab - c.ddeb) else sum(c.shab - c.sdeb) end, 'ANTERIOR'::text
    from legado.contable c
    where c.tipo = 'RC' and c.ruc = p_ruc and c.cuen like '42%'
    group by c.peri, c.mes, c.codi, c.tdoc, c.seri, c.docu
    union all
    select pu.fecha_emision, pu.doc_tipo || ' ' || pu.serie || '-' || pu.numero,
           (select string_agg(pi.descripcion, ', ') from public.purchase_items pi where pi.purchase_id = pu.id),
           pu.moneda, pu.total, 'NUEVO'
    from public.purchases pu join public.suppliers s on s.id = pu.supplier_id
    where s.ruc = p_ruc and pu.estado <> 'ANULADA'
  ) x
  order by 1 desc
  limit 500;
end $$;
revoke execute on function public.proveedor_historial(text) from public, anon;
grant execute on function public.proveedor_historial(text) to authenticated;

-- ---------- Carga del sistema anterior (se puede repetir el día del corte) ----------
create or replace function public.legado_migrar_almacen() returns json
language plpgsql volatile security definer set search_path = public as $$
declare v_partes int; v_movs int;
begin
  delete from public.inventory_movements where origen_tipo = 'LEGADO';

  insert into public.parts (codigo, descripcion, unidad, grupo, tipo, activo, origen)
  select trim(x.d->>'codi'), upper(trim(x.d->>'deta')), coalesce(nullif(trim(x.d->>'unid'), ''), 'Uni'),
         g.datos->>'deta', nullif(x.d->>'tpro', ''), coalesce(x.d->>'acti', 'SI') = 'SI', 'LEGADO'
  from (select datos d from legado.filas where tabla = 'productos') x
  left join legado.filas g on g.tabla = 'grupo' and g.datos->>'codi' = x.d->>'grup'
  where coalesce(trim(x.d->>'codi'), '') <> ''
  on conflict (codigo) do update set descripcion = excluded.descripcion, unidad = excluded.unidad, grupo = excluded.grupo,
    tipo = excluded.tipo, activo = excluded.activo
  where parts.origen = 'LEGADO';

  -- Códigos del kardex sin ficha de producto
  insert into public.parts (codigo, descripcion, unidad, activo, origen)
  select distinct trim(datos->>'prod'), 'PRODUCTO ' || trim(datos->>'prod') || ' (SIN FICHA EN EL SISTEMA ANTERIOR)', 'Uni', false, 'LEGADO'
  from legado.filas where tabla = 'detallado' and coalesce(trim(datos->>'prod'), '') <> ''
  on conflict (codigo) do nothing;
  get diagnostics v_partes = row_count;

  insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id,
    placa, presupuesto, responsable, documento, nota)
  select p.id, ((x.d->>'fech')::date + time '12:00') at time zone 'America/Lima',
    case when x.d->>'tipo' = 'C' then 'ENTRADA' else 'SALIDA' end,
    (x.d->>'cant')::numeric,
    case when (x.d->>'cant')::numeric > 0 then round(coalesce((x.d->>'monc')::numeric, 0) / (x.d->>'cant')::numeric, 4) end,
    'LEGADO', x.d->>'iden',
    case when x.d->>'tipo' = 'T' then nullif(upper(substring(x.d->>'deta' from 'Placa:\s*([A-Za-z0-9-]+)')), '') end,
    case when x.d->>'tipo' = 'T' then nullif(substring(x.d->>'deta' from 'Presupuestos:\s*([0-9]+)'), '') end,
    case when x.d->>'tipo' = 'T' then coalesce(e.nombres, nullif(x.d->>'ruc', '')) end,
    case when x.d->>'tipo' = 'C' then trim(coalesce(x.d->>'tdoc', '') || ' ' || coalesce(x.d->>'seri', '') || '-' || coalesce(x.d->>'docu', ''))
         else 'Vale ' || coalesce(x.d->>'docu', '') end,
    case when x.d->>'tipo' = 'C' then 'Compra · ' || coalesce(x.d->>'deta', '') || coalesce(' (RUC ' || nullif(x.d->>'ruc', '') || ')', '')
         else x.d->>'deta' end
  from (select datos d from legado.filas where tabla = 'detallado') x
  join public.parts p on p.codigo = trim(x.d->>'prod')
  left join lateral (
    select coalesce(
      (select em.nombres from public.employees em where em.dni = x.d->>'ruc' limit 1),
      (select nullif(trim(concat_ws(' ', f.datos->>'nomb', f.datos->>'pate', f.datos->>'mate')), '') || ' (' || (x.d->>'ruc') || ')'
       from legado.filas f where f.tabla = 'personal' and f.datos->>'pers' = x.d->>'ruc' limit 1)) as nombres
  ) e on true;
  get diagnostics v_movs = row_count;

  return json_build_object('productos_sin_ficha', v_partes, 'movimientos', v_movs,
    'productos', (select count(*) from public.parts where origen = 'LEGADO'));
end $$;
revoke execute on function public.legado_migrar_almacen() from public, anon, authenticated;

-- Carga (paso aparte, también el día del corte):  select public.legado_migrar_almacen();

-- ---------- Compra: los repuestos del catálogo entran al almacén; si la compra es para una O.T.,
--            salen en el acto a esa placa (así el almacén por unidad los cuenta una sola vez) ----------
create or replace function public.registrar_compra(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_sup text;
  v_id text := gen_random_uuid()::text;
  v_journal bigint;
  v_clase text;
  it jsonb;
  v_tc numeric := case when coalesce(nullif(p->>'moneda', ''), 'PEN') = 'USD' then coalesce(nullif(p->>'tipo_cambio', '')::numeric, 1) else 1 end;
  v_costo numeric;
  v_orden text;
  v_placa text;
  v_doc text := trim(coalesce(p->>'doc_tipo', '') || ' ' || coalesce(p->>'serie', '') || '-' || coalesce(p->>'numero', ''));
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para registrar compras'; end if;
  select id into v_sup from public.suppliers where ruc = p->'proveedor'->>'ruc';
  if v_sup is null then
    insert into public.suppliers (ruc, razon_social) values (p->'proveedor'->>'ruc', p->'proveedor'->>'razon_social') returning id into v_sup;
  end if;
  select clase into v_clase from public.tipos_comprobante where codigo = p->>'doc_tipo';

  v_journal := public.registrar_operacion(case when v_clase = 'NOTA_CREDITO' then 'nota_credito_compra' else 'compra' end,
    jsonb_build_object('fecha', p->>'fecha_emision', 'glosa', 'Compra ' || (p->>'serie') || '-' || (p->>'numero') || ' ' || (p->'proveedor'->>'razon_social'),
      'moneda', coalesce(nullif(p->>'moneda', ''), 'PEN'), 'tipo_cambio', p->>'tipo_cambio',
      'cuenta_gasto', p->>'cuenta_gasto',
      'tercero', jsonb_build_object('doc', p->'proveedor'->>'ruc', 'nombre', p->'proveedor'->>'razon_social'),
      'documento', jsonb_build_object('tipo', p->>'doc_tipo', 'serie', p->>'serie', 'numero', p->>'numero'),
      'importes', jsonb_build_object('base', p->>'base', 'igv', p->>'igv', 'total', p->>'total'),
      'origen', jsonb_build_object('tipo', 'purchase', 'id', v_id)));

  insert into public.purchases (id, supplier_id, fecha_emision, fecha_vencimiento, doc_tipo, serie, numero, moneda, tipo_cambio,
    base, igv, no_gravado, total, detraccion, orden_id, journal_id, created_by)
  values (v_id, v_sup, (p->>'fecha_emision')::date, nullif(p->>'fecha_vencimiento', '')::date, p->>'doc_tipo', p->>'serie', p->>'numero',
    coalesce(nullif(p->>'moneda', ''), 'PEN'), nullif(p->>'tipo_cambio', '')::numeric, (p->>'base')::numeric, (p->>'igv')::numeric,
    coalesce(nullif(p->>'no_gravado', '')::numeric, 0), (p->>'total')::numeric, nullif(p->>'detraccion', '')::numeric,
    nullif(p->>'orden_id', ''), v_journal, (select auth.uid())::text);

  for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    insert into public.purchase_items (purchase_id, part_id, descripcion, cantidad, unidad, costo_unitario, total, orden_id)
    values (v_id, nullif(it->>'part_id', ''), it->>'descripcion', (it->>'cantidad')::numeric, coalesce(nullif(it->>'unidad', ''), 'UND'),
            coalesce((it->>'costo_unitario')::numeric, 0), round(coalesce((it->>'cantidad')::numeric, 0) * coalesce((it->>'costo_unitario')::numeric, 0), 2),
            nullif(it->>'orden_id', ''));
    if nullif(it->>'part_id', '') is not null then
      v_costo := round(coalesce((it->>'costo_unitario')::numeric, 0) * v_tc, 4);   -- el almacén se valoriza en soles
      v_orden := coalesce(nullif(it->>'orden_id', ''), nullif(p->>'orden_id', ''));
      insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, documento, nota, created_by)
      values (it->>'part_id', ((p->>'fecha_emision')::date + time '12:00') at time zone 'America/Lima',
              case when v_clase = 'NOTA_CREDITO' then 'SALIDA' else 'ENTRADA' end, (it->>'cantidad')::numeric,
              v_costo, 'purchase', v_id, v_orden, v_doc, 'Compra · ' || coalesce(p->'proveedor'->>'razon_social', ''), (select auth.uid())::text);
      if v_orden is not null and coalesce(v_clase, '') <> 'NOTA_CREDITO' then
        select upper(v.placa) into v_placa from public.orders o left join public.vehicles v on v.id = o."vehiculoId" where o.id = v_orden;
        insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, placa, documento, nota, created_by)
        values (it->>'part_id', ((p->>'fecha_emision')::date + time '12:00') at time zone 'America/Lima', 'SALIDA', (it->>'cantidad')::numeric,
                v_costo, 'purchase', v_id, v_orden, v_placa, v_doc, 'Compra directa para la O.T.', (select auth.uid())::text);
      end if;
    end if;
  end loop;
  return json_build_object('id', v_id, 'journal_id', v_journal);
end $$;

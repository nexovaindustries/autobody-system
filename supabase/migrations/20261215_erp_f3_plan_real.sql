-- ERP · Fase 3a: plan de cuentas REAL de M & T AUTO BODY (el del sistema anterior) y asientos de destino.
-- Requiere 20261215_erp_legado.sql con legado.plancuentas cargado.
-- Modelo del sistema anterior: en compras se elige la cuenta analítica 9x (p. ej. 90.5.1.023 OPE REPUESTOS);
-- la 9x lleva su cuenta de cargo 6x (deb1) y su abono 79.1.0.001 (hab1). El motor genera las 5 líneas.

alter table public.accounts add column if not exists nivel int;
alter table public.accounts add column if not exists destino_cargo text;
alter table public.accounts add column if not exists destino_abono text;

-- 1) Plan de cuentas de todos los años del legado (2022-2026)
insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono)
select p.peri::int, p.cuen, trim(p.deta),
  case left(p.cuen, 1)
    when '0' then 'ORDEN' when '1' then 'ACTIVO' when '2' then 'ACTIVO' when '3' then 'ACTIVO'
    when '4' then 'PASIVO' when '5' then 'PATRIMONIO' when '6' then 'GASTO' when '7' then 'INGRESO'
    when '8' then 'RESULTADO' else 'GASTO' end,
  case when left(p.cuen, 1) in ('4', '5', '7') then 'A' else 'D' end,
  p.nive = '4', true, p.nive::int,
  case when p.auto = 1 then nullif(trim(p.deb1), '') end,
  case when p.auto = 1 then nullif(trim(p.hab1), '') end
from legado.plancuentas p
where p.cuen is not null and p.deta is not null
on conflict (anio, codigo) do update set
  nombre = excluded.nombre, tipo = excluded.tipo, naturaleza = excluded.naturaleza,
  acepta_movimiento = excluded.acepta_movimiento, activa = true, nivel = excluded.nivel,
  destino_cargo = excluded.destino_cargo, destino_abono = excluded.destino_abono;

-- Las cuentas provisionales de la fase 1 (sin puntos y que no existen en el plan real) quedan inactivas
update public.accounts a set activa = false, acepta_movimiento = false
where a.anio = 2026 and a.codigo !~ '\.'
  and not exists (select 1 from legado.plancuentas p where p.peri = '2026' and p.cuen = a.codigo);

-- 2) Cuentas por defecto (editables en Configuración)
insert into public.settings (key, value) values ('cuentas_contables', jsonb_build_object(
  'caja_efectivo', '10.1.1.001',
  'caja_yape', '10.1.0.002',
  'bancos', jsonb_build_object(
    'BCP', jsonb_build_object('PEN', '10.4.1.011', 'USD', '10.4.1.021'),
    'BBVA', jsonb_build_object('PEN', '10.4.1.012', 'USD', '10.4.1.022')),
  'banco_defecto', 'BCP',
  'detracciones', '10.4.2.001',
  'por_cobrar', '12.1.2.001',
  'por_pagar', '42.1.2.001',
  'igv', '40.1.1.001',
  'ingreso_servicio', '70.4.1.001',
  'gasto_compra', '90.5.1.023'))
on conflict (key) do nothing;

-- 3) Plantillas con las cuentas reales; {ingreso} y {gasto} se eligen en cada operación
update public.plantillas_asiento set cuenta = case cuenta
    when '1212' then '12.1.2.001'
    when '40111' then '40.1.1.001'
    when '4212' then '42.1.2.001'
    when '1071' then '10.4.2.001'
    when '7041' then '{ingreso}'
    when '6033' then '{gasto}'
    else cuenta end
where cuenta in ('1212', '40111', '4212', '1071', '7041', '6033');

-- 4) Cuenta de caja/banco según medio, moneda y banco
create or replace function public.cuenta_caja(p_medio text, p_moneda text, p_banco text default null) returns text
language sql stable security definer set search_path = public as $$
  with c as (select value v from public.settings where key = 'cuentas_contables')
  select case
    when upper(coalesce(p_medio, '')) = 'EFECTIVO' then c.v->>'caja_efectivo'
    when upper(coalesce(p_medio, '')) in ('YAPE', 'PLIN', 'YAPE_PLIN') then c.v->>'caja_yape'
    else coalesce(
      c.v->'bancos'->upper(coalesce(nullif(p_banco, ''), c.v->>'banco_defecto'))->>coalesce(nullif(p_moneda, ''), 'PEN'),
      c.v->'bancos'->(c.v->>'banco_defecto')->>coalesce(nullif(p_moneda, ''), 'PEN'))
  end
  from c;
$$;
grant execute on function public.cuenta_caja(text, text, text) to authenticated;

-- 5) Motor de asientos: cuentas reales, plan del año nuevo automático y asientos de destino
-- p: { fecha, glosa, moneda, tipo_cambio, cuenta_caja, cuenta_ingreso, cuenta_gasto,
--      tercero: {doc, nombre}, documento: {tipo, serie, numero},
--      importes: {base, igv, total, monto}, origen: {tipo, id} }
create or replace function public.registrar_operacion(p_operacion text, p jsonb) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  v_fecha date := coalesce((p->>'fecha')::date, (now() at time zone 'America/Lima')::date);
  v_anio int := extract(year from v_fecha)::int;
  v_mes int := extract(month from v_fecha)::int;
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  v_tc numeric(10,4) := case when coalesce(nullif(p->>'moneda', ''), 'PEN') = 'USD' then (p->>'tipo_cambio')::numeric else 1 end;
  v_libro text;
  v_doc_tipo text := p->'documento'->>'tipo';
  v_clase text;
  v_base numeric(14,2) := coalesce((p->'importes'->>'base')::numeric, 0);
  v_igv numeric(14,2) := coalesce((p->'importes'->>'igv')::numeric, 0);
  v_total numeric(14,2) := coalesce((p->'importes'->>'total')::numeric, 0);
  v_monto numeric(14,2) := coalesce((p->'importes'->>'monto')::numeric, 0);
  v_cfg jsonb := coalesce((select value from public.settings where key = 'cuentas_contables'), '{}'::jsonb);
  v_id bigint;
  v_item int := 0;
  t record;
  v_imp numeric(14,2);
  v_cuenta text;
  v_dest text;
  v_abono text;
  v_elegida text;
  v_total_pen numeric(14,2);
  v_igv_pen numeric(14,2);
  v_base_pen numeric(14,2);
  v_monto_pen numeric(14,2);
  v_pen numeric(14,2);
  v_ultimo int;
begin
  -- Permisos: caja puede registrar cobros; todo lo demás, Contabilidad
  if p_operacion in ('cobro') then
    if not public.tiene_rol('CONTABILIDAD', 'RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para registrar cobros'; end if;
  elsif not public.tiene_rol('CONTABILIDAD') then
    raise exception 'Sin permiso para registrar operaciones contables';
  end if;

  if not exists (select 1 from public.plantillas_asiento where operacion = p_operacion) then
    raise exception 'Operación contable desconocida: %', p_operacion;
  end if;
  if v_moneda = 'USD' and coalesce(v_tc, 0) <= 0 then
    raise exception 'Falta el tipo de cambio para una operación en dólares';
  end if;

  v_libro := case
    when p_operacion in ('venta', 'nota_credito_venta') then 'RV'
    when p_operacion in ('compra', 'nota_credito_compra') then 'RC'
    else 'CB' end;

  if v_libro in ('RV', 'RC') then
    select clase into v_clase from public.tipos_comprobante where codigo = v_doc_tipo;
    if v_clase is null then
      raise exception 'Tipo de comprobante % no válido', coalesce(v_doc_tipo, '(vacío)');
    end if;
    if p_operacion like 'nota_credito_%' and v_clase <> 'NOTA_CREDITO' then
      raise exception 'El comprobante % no es una nota de crédito', v_doc_tipo;
    end if;
    if p_operacion in ('venta', 'compra') and v_clase = 'NOTA_CREDITO' then
      raise exception 'Una nota de crédito (%) no se registra como %', v_doc_tipo, p_operacion;
    end if;
    if v_base + v_igv <> v_total then
      raise exception 'Base (%) + IGV (%) no es igual al total (%)', v_base, v_igv, v_total;
    end if;
  elsif v_monto <= 0 then
    raise exception 'El monto debe ser mayor a cero';
  end if;

  -- Año nuevo sin plan: se copia el del último año (la contadora lo ajusta después)
  if not exists (select 1 from public.accounts where anio = v_anio) then
    select max(anio) into v_ultimo from public.accounts where anio < v_anio;
    if v_ultimo is null then raise exception 'No hay plan de cuentas para %', v_anio; end if;
    insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono)
    select v_anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono
    from public.accounts where anio = v_ultimo and activa;
  end if;

  v_total_pen := round(v_total * v_tc, 2);
  v_igv_pen := round(v_igv * v_tc, 2);
  v_base_pen := v_total_pen - v_igv_pen;
  v_monto_pen := round(v_monto * v_tc, 2);

  insert into public.periodos (anio, mes) values (v_anio, v_mes) on conflict do nothing;

  insert into public.journal (anio, mes, libro, numero, fecha, glosa, moneda, tipo_cambio, operacion, origen_tipo, origen_id, created_by)
  values (v_anio, v_mes, v_libro,
          public.siguiente_correlativo(format('ASI-%s-%s-%s', v_anio, lpad(v_mes::text, 2, '0'), v_libro))::int,
          v_fecha, coalesce(nullif(p->>'glosa', ''), p_operacion), v_moneda, v_tc, p_operacion,
          p->'origen'->>'tipo', p->'origen'->>'id', (select auth.uid())::text)
  returning id into v_id;

  for t in select * from public.plantillas_asiento where operacion = p_operacion order by item loop
    v_imp := case t.importe when 'base' then v_base when 'igv' then v_igv when 'total' then v_total else v_monto end;
    continue when coalesce(v_imp, 0) = 0;
    v_pen := case t.importe when 'base' then v_base_pen when 'igv' then v_igv_pen when 'total' then v_total_pen else v_monto_pen end;
    v_dest := null; v_abono := null;

    if t.cuenta = '{caja}' then
      v_cuenta := coalesce(nullif(p->>'cuenta_caja', ''), public.cuenta_caja('BANCO', v_moneda, null));
    elsif t.cuenta = '{ingreso}' then
      v_cuenta := coalesce(nullif(p->>'cuenta_ingreso', ''), v_cfg->>'ingreso_servicio', '70.4.1.001');
    elsif t.cuenta = '{gasto}' then
      v_elegida := coalesce(nullif(p->>'cuenta_gasto', ''), v_cfg->>'gasto_compra', '90.5.1.023');
      select destino_cargo, destino_abono into v_cuenta, v_abono
      from public.accounts where anio = v_anio and codigo = v_elegida;
      if v_cuenta is not null then
        v_dest := v_elegida;           -- se eligió la 9x: cargo en su 6x
      else
        v_cuenta := v_elegida;         -- se eligió la 6x directamente
      end if;
    else
      v_cuenta := t.cuenta;
    end if;

    -- Toda cuenta 6x lleva su destino 9x / 79 (como el sistema anterior)
    if left(v_cuenta, 1) = '6' and v_dest is null then
      select codigo, destino_abono into v_dest, v_abono from public.accounts
      where anio = v_anio and destino_cargo = v_cuenta and acepta_movimiento
      order by (codigo like '90%') desc, codigo limit 1;
    end if;

    v_item := v_item + 1;
    insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me,
      tercero_doc, tercero_nombre, doc_tipo, doc_serie, doc_numero, glosa)
    values (v_id, v_item, v_anio, v_cuenta,
      case when t.lado = 'D' then v_pen else 0 end,
      case when t.lado = 'H' then v_pen else 0 end,
      case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end,
      case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end,
      p->'tercero'->>'doc', p->'tercero'->>'nombre', nullif(v_doc_tipo, ''),
      p->'documento'->>'serie', p->'documento'->>'numero', t.glosa);

    if v_dest is not null then
      v_abono := coalesce(v_abono, '79.1.0.001');
      v_item := v_item + 1;
      insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, glosa)
      values (v_id, v_item, v_anio, v_dest,
        case when t.lado = 'D' then v_pen else 0 end, case when t.lado = 'H' then v_pen else 0 end,
        case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end, case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end,
        'Destino');
      v_item := v_item + 1;
      insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, glosa)
      values (v_id, v_item, v_anio, v_abono,
        case when t.lado = 'H' then v_pen else 0 end, case when t.lado = 'D' then v_pen else 0 end,
        case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end, case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end,
        'Destino');
    end if;
  end loop;

  return v_id;
end $$;
grant execute on function public.registrar_operacion(text, jsonb) to authenticated;

-- 6) Cobro: la cuenta sale del medio, la moneda y el banco
create or replace function public.registrar_cobro(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_id text := gen_random_uuid()::text;
  v_journal bigint;
  v_medio text := p->>'medio';
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA') then raise exception 'Sin permiso para registrar cobros'; end if;
  if coalesce((p->>'monto')::numeric, 0) <= 0 then raise exception 'El monto debe ser mayor a cero'; end if;

  v_journal := public.registrar_operacion('cobro', jsonb_build_object(
    'fecha', coalesce(p->>'fecha', to_char(now() at time zone 'America/Lima', 'YYYY-MM-DD')),
    'glosa', 'Cobro ' || coalesce(p->>'concepto', '') || coalesce(' O.T. ' || (p->>'numero_ot'), ''),
    'moneda', v_moneda, 'tipo_cambio', p->>'tipo_cambio',
    'cuenta_caja', public.cuenta_caja(v_medio, v_moneda, p->>'banco'),
    'tercero', jsonb_build_object('doc', p->>'pagador_doc', 'nombre', p->>'pagador'),
    'importes', jsonb_build_object('monto', p->>'monto'),
    'origen', jsonb_build_object('tipo', 'payment', 'id', v_id)));

  insert into public.payments (id, fecha, orden_id, cotizacion_id, cliente_id, concepto, pagador, medio, banco, operacion_numero,
    moneda, tipo_cambio, monto, invoice_id, journal_id, created_by)
  values (v_id, coalesce((p->>'fecha')::timestamptz, now()), nullif(p->>'orden_id', ''), nullif(p->>'cotizacion_id', ''),
    nullif(p->>'cliente_id', ''), p->>'concepto', nullif(p->>'pagador', ''), v_medio, nullif(p->>'banco', ''),
    nullif(p->>'operacion_numero', ''), v_moneda, nullif(p->>'tipo_cambio', '')::numeric, (p->>'monto')::numeric,
    nullif(p->>'invoice_id', ''), v_journal, (select auth.uid())::text);

  insert into public.cash_movements (fecha, tipo, medio, moneda, monto, concepto, payment_id, journal_id, created_by)
  values (coalesce((p->>'fecha')::timestamptz, now()), 'INGRESO', v_medio, v_moneda, (p->>'monto')::numeric,
    'Cobro ' || coalesce(p->>'concepto', '') || coalesce(' O.T. ' || (p->>'numero_ot'), ''), v_id, v_journal, (select auth.uid())::text);

  return json_build_object('id', v_id, 'journal_id', v_journal);
end $$;

-- 7) Compra: se elige la cuenta de gasto (9x analítica o 6x)
create or replace function public.registrar_compra(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_sup text;
  v_id text := gen_random_uuid()::text;
  v_journal bigint;
  v_clase text;
  it jsonb;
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
      insert into public.inventory_movements (part_id, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, created_by)
      values (it->>'part_id', case when v_clase = 'NOTA_CREDITO' then 'SALIDA' else 'ENTRADA' end, (it->>'cantidad')::numeric,
              (it->>'costo_unitario')::numeric, 'purchase', v_id, nullif(it->>'orden_id', ''), (select auth.uid())::text);
    end if;
  end loop;
  return json_build_object('id', v_id, 'journal_id', v_journal);
end $$;

-- 8) Cuentas de gasto que se ofrecen al registrar una compra (las 9x con destino, más usadas primero)
create or replace function public.cuentas_gasto(p_anio int) returns table (codigo text, nombre text, cargo text, usos bigint)
language sql stable security definer set search_path = public as $$
  select a.codigo, a.nombre, a.destino_cargo,
    (select count(*) from legado.contable c where c.peri = (p_anio - 0)::text and c.cuen = a.codigo and c.tipo = 'RC')
    + (select count(*) from legado.contable c where c.peri = (p_anio - 1)::text and c.cuen = a.codigo and c.tipo = 'RC')
  from public.accounts a
  where a.anio = p_anio and a.activa and a.acepta_movimiento and a.destino_cargo is not null and a.codigo like '9%'
    and public.es_personal()
  order by 4 desc, a.codigo;
$$;
grant execute on function public.cuentas_gasto(int) to authenticated;

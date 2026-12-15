-- =====================================================================
-- ERP Autobody · Fase 1 · Esquema contable y motor de asientos
-- Reglas: montos numeric(14,2); todo en transacción; correlativos con
-- contadores (nunca max+1); nada se borra (anulación = asiento de reversión);
-- debe = haber validado por la base; período filtrado SIEMPRE por año+mes.
-- =====================================================================

-- ---------- Tipos de comprobante (SUNAT, tabla 10) ----------
create table if not exists public.tipos_comprobante (
  codigo text primary key,
  nombre text not null,
  clase text not null check (clase in ('COMPROBANTE','NOTA_CREDITO','NOTA_DEBITO','OTRO'))
);
insert into public.tipos_comprobante (codigo, nombre, clase) values
  ('01', 'Factura', 'COMPROBANTE'),
  ('03', 'Boleta de venta', 'COMPROBANTE'),
  ('02', 'Recibo por honorarios', 'COMPROBANTE'),
  ('12', 'Ticket de máquina registradora', 'COMPROBANTE'),
  ('14', 'Recibo de servicios públicos', 'COMPROBANTE'),
  ('91', 'Comprobante de no domiciliado', 'COMPROBANTE'),
  ('07', 'Nota de crédito', 'NOTA_CREDITO'),
  ('87', 'Nota de crédito especial', 'NOTA_CREDITO'),
  ('97', 'Nota de crédito - no domiciliado', 'NOTA_CREDITO'),
  ('08', 'Nota de débito', 'NOTA_DEBITO'),
  ('88', 'Nota de débito especial', 'NOTA_DEBITO'),
  ('98', 'Nota de débito - no domiciliado', 'NOTA_DEBITO'),
  ('00', 'Otros', 'OTRO')
on conflict (codigo) do nothing;

-- ---------- Plan de cuentas por año ----------
create table if not exists public.accounts (
  anio int not null,
  codigo text not null,
  nombre text not null,
  tipo text not null check (tipo in ('ACTIVO','PASIVO','PATRIMONIO','GASTO','INGRESO','RESULTADO','ORDEN')),
  naturaleza char(1) not null check (naturaleza in ('D','A')),
  acepta_movimiento boolean not null default true,
  activa boolean not null default true,
  primary key (anio, codigo)
);

-- ---------- Períodos ----------
create table if not exists public.periodos (
  anio int not null,
  mes int not null check (mes between 0 and 13),  -- 0 apertura, 13 cierre
  estado text not null default 'ABIERTO' check (estado in ('ABIERTO','CERRADO')),
  cerrado_por text,
  cerrado_en timestamptz,
  primary key (anio, mes)
);

-- ---------- Asientos ----------
create table if not exists public.journal (
  id bigint generated always as identity primary key,
  anio int not null,
  mes int not null,
  libro text not null check (libro in ('RV','RC','CB','DI','AP','CI')),
  numero int not null,
  fecha date not null,
  glosa text not null,
  moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  tipo_cambio numeric(10,4) not null default 1,
  operacion text,
  origen_tipo text,
  origen_id text,
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO','ANULADO')),
  revierte_a bigint references public.journal(id),
  anulado_por bigint references public.journal(id),
  motivo_anulacion text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (anio, mes, libro, numero),
  foreign key (anio, mes) references public.periodos(anio, mes)
);
create index if not exists journal_origen_idx on public.journal(origen_tipo, origen_id);

create table if not exists public.journal_lines (
  id bigint generated always as identity primary key,
  journal_id bigint not null references public.journal(id),
  item int not null,
  anio int not null,
  cuenta text not null,
  debe numeric(14,2) not null default 0,
  haber numeric(14,2) not null default 0,
  debe_me numeric(14,2) not null default 0,
  haber_me numeric(14,2) not null default 0,
  tercero_doc text,
  tercero_nombre text,
  doc_tipo text references public.tipos_comprobante(codigo),
  doc_serie text,
  doc_numero text,
  glosa text,
  check (debe >= 0 and haber >= 0 and not (debe > 0 and haber > 0) and (debe > 0 or haber > 0)),
  unique (journal_id, item),
  foreign key (anio, cuenta) references public.accounts(anio, codigo)
);
create index if not exists journal_lines_cuenta_idx on public.journal_lines(anio, cuenta);

-- ---------- Plantillas de asiento (editables por Contabilidad) ----------
create table if not exists public.plantillas_asiento (
  operacion text not null,
  item int not null,
  cuenta text not null,             -- '{caja}' = cuenta de caja/banco indicada en la operación
  lado char(1) not null check (lado in ('D','H')),
  importe text not null check (importe in ('base','igv','total','monto')),
  glosa text,
  primary key (operacion, item)
);

-- ---------- Auditoría ----------
create table if not exists public.auditoria (
  id bigint generated always as identity primary key,
  tabla text not null,
  registro_id text,
  accion text not null,
  antes jsonb,
  despues jsonb,
  usuario text,
  fecha timestamptz not null default now()
);

create or replace function public.auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values (tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', ''),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          (select auth.uid())::text);
  return coalesce(new, old);
end $$;

-- ---------- Reglas que hace cumplir la base ----------
-- 1) Nada se borra
create or replace function public.prohibir_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'No se permite borrar en %: se anula con un asiento de reversión', tg_table_name;
end $$;

-- 2) Líneas inmutables una vez registradas
create or replace function public.prohibir_edicion_lineas() returns trigger
language plpgsql as $$
begin
  raise exception 'Las líneas de asiento no se modifican: anule el asiento y registre uno nuevo';
end $$;

-- 3) Del asiento solo se puede marcar la anulación
create or replace function public.validar_edicion_asiento() returns trigger
language plpgsql as $$
begin
  if (new.anio, new.mes, new.libro, new.numero, new.fecha, new.glosa, new.moneda, new.tipo_cambio)
     is distinct from (old.anio, old.mes, old.libro, old.numero, old.fecha, old.glosa, old.moneda, old.tipo_cambio)
     or old.estado = 'ANULADO' then
    raise exception 'El asiento % no se puede modificar (solo anular)', old.id;
  end if;
  return new;
end $$;

-- 4) Período abierto, y año/mes coherentes con la fecha
create or replace function public.validar_periodo_asiento() returns trigger
language plpgsql as $$
declare v_estado text;
begin
  if new.anio <> extract(year from new.fecha)::int or (new.mes between 1 and 12 and new.mes <> extract(month from new.fecha)::int) then
    raise exception 'La fecha % no corresponde al período %-%', new.fecha, new.anio, new.mes;
  end if;
  select estado into v_estado from public.periodos where anio = new.anio and mes = new.mes;
  if v_estado is distinct from 'ABIERTO' then
    raise exception 'El período %-% está cerrado o no existe', new.anio, lpad(new.mes::text, 2, '0');
  end if;
  return new;
end $$;

-- 5) Solo cuentas de movimiento, del mismo año que el asiento
create or replace function public.validar_linea() returns trigger
language plpgsql as $$
declare v_anio int; v_mov boolean;
begin
  select anio into v_anio from public.journal where id = new.journal_id;
  if new.anio <> v_anio then
    raise exception 'La línea usa el plan de cuentas % pero el asiento es del año %', new.anio, v_anio;
  end if;
  select acepta_movimiento into v_mov from public.accounts where anio = new.anio and codigo = new.cuenta;
  if not coalesce(v_mov, false) then
    raise exception 'La cuenta % no acepta movimiento en %', new.cuenta, new.anio;
  end if;
  return new;
end $$;

-- 6) Debe = Haber (se valida al confirmar la transacción)
create or replace function public.validar_cuadre() returns trigger
language plpgsql as $$
declare v_debe numeric; v_haber numeric; v_n int;
begin
  select coalesce(sum(debe), 0), coalesce(sum(haber), 0), count(*)
    into v_debe, v_haber, v_n
  from public.journal_lines where journal_id = new.journal_id;
  if v_n < 2 or v_debe <> v_haber then
    raise exception 'Asiento % descuadrado: debe % / haber % (% líneas)', new.journal_id, v_debe, v_haber, v_n;
  end if;
  return null;
end $$;

create trigger journal_no_borrar before delete on public.journal for each row execute function public.prohibir_borrado();
create trigger journal_lines_no_borrar before delete on public.journal_lines for each row execute function public.prohibir_borrado();
create trigger journal_lines_no_editar before update on public.journal_lines for each row execute function public.prohibir_edicion_lineas();
create trigger journal_editar before update on public.journal for each row execute function public.validar_edicion_asiento();
create trigger journal_periodo before insert on public.journal for each row execute function public.validar_periodo_asiento();
create trigger journal_lines_validar before insert on public.journal_lines for each row execute function public.validar_linea();
create constraint trigger journal_lines_cuadre after insert on public.journal_lines
  deferrable initially deferred for each row execute function public.validar_cuadre();
create trigger journal_auditoria after insert or update on public.journal for each row execute function public.auditar();

-- ---------- Plan de cuentas inicial (PCGE) 2026 ----------
insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento) values
  (2026, '10',    'Efectivo y equivalentes de efectivo', 'ACTIVO', 'D', false),
  (2026, '1011',  'Caja', 'ACTIVO', 'D', true),
  (2026, '1041',  'Cuentas corrientes operativas', 'ACTIVO', 'D', true),
  (2026, '1071',  'Fondos sujetos a restricción (detracciones)', 'ACTIVO', 'D', true),
  (2026, '12',    'Cuentas por cobrar comerciales - terceros', 'ACTIVO', 'D', false),
  (2026, '1212',  'Facturas, boletas y otros comprobantes por cobrar - emitidas en cartera', 'ACTIVO', 'D', true),
  (2026, '20',    'Mercaderías', 'ACTIVO', 'D', false),
  (2026, '2011',  'Mercaderías - repuestos', 'ACTIVO', 'D', true),
  (2026, '40',    'Tributos por pagar', 'PASIVO', 'A', false),
  (2026, '40111', 'IGV - Cuenta propia', 'PASIVO', 'A', true),
  (2026, '42',    'Cuentas por pagar comerciales - terceros', 'PASIVO', 'A', false),
  (2026, '4212',  'Facturas, boletas y otros comprobantes por pagar - emitidas', 'PASIVO', 'A', true),
  (2026, '60',    'Compras', 'GASTO', 'D', false),
  (2026, '6033',  'Repuestos', 'GASTO', 'D', true),
  (2026, '63',    'Gastos de servicios prestados por terceros', 'GASTO', 'D', false),
  (2026, '6391',  'Servicios de terceros (trabajos tercerizados)', 'GASTO', 'D', true),
  (2026, '70',    'Ventas', 'INGRESO', 'A', false),
  (2026, '7041',  'Prestación de servicios - terceros', 'INGRESO', 'A', true),
  (2026, '7012',  'Venta de repuestos - terceros', 'INGRESO', 'A', true)
on conflict do nothing;

-- ---------- Plantillas iniciales ----------
insert into public.plantillas_asiento (operacion, item, cuenta, lado, importe, glosa) values
  ('venta', 1, '1212', 'D', 'total', 'Por cobrar al cliente'),
  ('venta', 2, '40111', 'H', 'igv', 'IGV de la venta'),
  ('venta', 3, '7041', 'H', 'base', 'Servicio de reparación'),
  ('nota_credito_venta', 1, '7041', 'D', 'base', 'Anulación/descuento del servicio'),
  ('nota_credito_venta', 2, '40111', 'D', 'igv', 'IGV de la nota de crédito'),
  ('nota_credito_venta', 3, '1212', 'H', 'total', 'Menor cuenta por cobrar'),
  ('compra', 1, '6033', 'D', 'base', 'Compra de repuestos'),
  ('compra', 2, '40111', 'D', 'igv', 'IGV crédito fiscal'),
  ('compra', 3, '4212', 'H', 'total', 'Por pagar al proveedor'),
  ('nota_credito_compra', 1, '4212', 'D', 'total', 'Menor cuenta por pagar'),
  ('nota_credito_compra', 2, '40111', 'H', 'igv', 'Menor crédito fiscal'),
  ('nota_credito_compra', 3, '6033', 'H', 'base', 'Devolución/descuento de repuestos'),
  ('cobro', 1, '{caja}', 'D', 'monto', 'Cobro recibido'),
  ('cobro', 2, '1212', 'H', 'monto', 'Cancelación de cuenta por cobrar'),
  ('pago', 1, '4212', 'D', 'monto', 'Cancelación de cuenta por pagar'),
  ('pago', 2, '{caja}', 'H', 'monto', 'Pago realizado'),
  ('detraccion', 1, '1071', 'D', 'monto', 'Detracción depositada en Banco de la Nación'),
  ('detraccion', 2, '1212', 'H', 'monto', 'Cancelación parcial por detracción')
on conflict do nothing;

-- ---------- Motor de asientos único ----------
-- p: { fecha, glosa, moneda, tipo_cambio, cuenta_caja,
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
  v_id bigint;
  v_item int := 0;
  t record;
  v_imp numeric(14,2);
  v_cuenta text;
  v_total_pen numeric(14,2);
  v_igv_pen numeric(14,2);
  v_base_pen numeric(14,2);
  v_monto_pen numeric(14,2);
  v_pen numeric(14,2);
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

  -- Libro según la operación
  v_libro := case
    when p_operacion in ('venta', 'nota_credito_venta') then 'RV'
    when p_operacion in ('compra', 'nota_credito_compra') then 'RC'
    else 'CB' end;

  -- Reglas de tipo de comprobante (evita la NC tipo 97 mal clasificada)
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

  -- Importes en soles: total e IGV se convierten y la base sale por diferencia (el asiento siempre cuadra)
  v_total_pen := round(v_total * v_tc, 2);
  v_igv_pen := round(v_igv * v_tc, 2);
  v_base_pen := v_total_pen - v_igv_pen;
  v_monto_pen := round(v_monto * v_tc, 2);

  -- Período: se abre solo si no existe (los cerrados se rechazan en el trigger)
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
    v_cuenta := case when t.cuenta = '{caja}' then coalesce(nullif(p->>'cuenta_caja', ''), '1041') else t.cuenta end;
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
  end loop;

  return v_id;
end $$;
grant execute on function public.registrar_operacion(text, jsonb) to authenticated;

-- ---------- Anulación por reversión ----------
create or replace function public.anular_asiento(p_id bigint, p_motivo text) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  a public.journal%rowtype;
  v_fecha date := (now() at time zone 'America/Lima')::date;
  v_anio int := extract(year from v_fecha)::int;
  v_mes int := extract(month from v_fecha)::int;
  v_nuevo bigint;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para anular asientos'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo de la anulación'; end if;
  select * into a from public.journal where id = p_id for update;
  if not found then raise exception 'Asiento % no existe', p_id; end if;
  if a.estado = 'ANULADO' then raise exception 'El asiento % ya está anulado', p_id; end if;
  if a.revierte_a is not null then raise exception 'Un asiento de reversión no se anula'; end if;

  -- La reversión va en el período abierto actual (si el del asiento sigue abierto, en ese mismo)
  if exists (select 1 from public.periodos where anio = a.anio and mes = a.mes and estado = 'ABIERTO') then
    v_fecha := a.fecha; v_anio := a.anio; v_mes := a.mes;
  else
    insert into public.periodos (anio, mes) values (v_anio, v_mes) on conflict do nothing;
  end if;

  insert into public.journal (anio, mes, libro, numero, fecha, glosa, moneda, tipo_cambio, operacion, origen_tipo, origen_id, revierte_a, created_by)
  values (v_anio, v_mes, a.libro,
          public.siguiente_correlativo(format('ASI-%s-%s-%s', v_anio, lpad(v_mes::text, 2, '0'), a.libro))::int,
          v_fecha, 'Reversión: ' || a.glosa || ' — ' || p_motivo, a.moneda, a.tipo_cambio, a.operacion, a.origen_tipo, a.origen_id, a.id,
          (select auth.uid())::text)
  returning id into v_nuevo;

  insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me,
    tercero_doc, tercero_nombre, doc_tipo, doc_serie, doc_numero, glosa)
  select v_nuevo, l.item, v_anio, l.cuenta, l.haber, l.debe, l.haber_me, l.debe_me,
         l.tercero_doc, l.tercero_nombre, l.doc_tipo, l.doc_serie, l.doc_numero, 'Reversión: ' || coalesce(l.glosa, '')
  from public.journal_lines l where l.journal_id = a.id;

  update public.journal set estado = 'ANULADO', anulado_por = v_nuevo, motivo_anulacion = p_motivo where id = a.id;
  return v_nuevo;
end $$;
grant execute on function public.anular_asiento(bigint, text) to authenticated;

-- ---------- Cierre de período (siempre por año + mes) ----------
create or replace function public.cerrar_periodo(p_anio int, p_mes int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_desc int;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso para cerrar períodos'; end if;
  select count(*) into v_desc from (
    select j.id from public.journal j join public.journal_lines l on l.journal_id = j.id
    where j.anio = p_anio and j.mes = p_mes
    group by j.id having sum(l.debe) <> sum(l.haber)) x;
  if v_desc > 0 then raise exception 'Hay % asientos descuadrados en %-%', v_desc, p_anio, p_mes; end if;
  update public.periodos set estado = 'CERRADO', cerrado_por = (select auth.uid())::text, cerrado_en = now()
   where anio = p_anio and mes = p_mes and estado = 'ABIERTO';
  if not found then raise exception 'El período %-% no existe o ya está cerrado', p_anio, p_mes; end if;
end $$;
grant execute on function public.cerrar_periodo(int, int) to authenticated;

-- ---------- Balance de comprobación (solo lectura, filtrado por año) ----------
create or replace function public.balance_comprobacion(p_anio int, p_mes_desde int default 1, p_mes_hasta int default 12)
returns table (cuenta text, nombre text, debe numeric, haber numeric, saldo_deudor numeric, saldo_acreedor numeric)
language sql stable security definer set search_path = public as $$
  select l.cuenta, a.nombre, sum(l.debe), sum(l.haber),
         greatest(sum(l.debe) - sum(l.haber), 0), greatest(sum(l.haber) - sum(l.debe), 0)
  from public.journal j
  join public.journal_lines l on l.journal_id = j.id
  join public.accounts a on a.anio = l.anio and a.codigo = l.cuenta
  where j.anio = p_anio and j.mes between p_mes_desde and p_mes_hasta
    and public.tiene_rol('CONTABILIDAD', 'GERENCIA')
  group by l.cuenta, a.nombre
  order by l.cuenta;
$$;
grant execute on function public.balance_comprobacion(int, int, int) to authenticated;

-- ---------- RLS: lectura para Contabilidad/Gerencia; escritura solo vía funciones ----------
alter table public.tipos_comprobante enable row level security;
alter table public.accounts enable row level security;
alter table public.periodos enable row level security;
alter table public.journal enable row level security;
alter table public.journal_lines enable row level security;
alter table public.plantillas_asiento enable row level security;
alter table public.auditoria enable row level security;

create policy personal_lee on public.tipos_comprobante for select to authenticated using ((select public.es_personal()));
create policy conta_lee on public.accounts for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA')));
create policy conta_crea on public.accounts for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD')));
create policy conta_edita on public.accounts for update to authenticated using ((select public.tiene_rol('CONTABILIDAD'))) with check ((select public.tiene_rol('CONTABILIDAD')));
create policy conta_lee on public.periodos for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA')));
create policy conta_lee on public.journal for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA')));
create policy conta_lee on public.journal_lines for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA')));
create policy conta_lee on public.plantillas_asiento for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA')));
create policy conta_edita on public.plantillas_asiento for update to authenticated using ((select public.tiene_rol('CONTABILIDAD'))) with check ((select public.tiene_rol('CONTABILIDAD')));
create policy gerencia_lee on public.auditoria for select to authenticated using ((select public.tiene_rol('GERENCIA')));

grant select on public.tipos_comprobante, public.accounts, public.periodos, public.journal, public.journal_lines, public.plantillas_asiento, public.auditoria to authenticated;
grant insert, update on public.accounts to authenticated;
grant update on public.plantillas_asiento to authenticated;

notify pgrst, 'reload schema';

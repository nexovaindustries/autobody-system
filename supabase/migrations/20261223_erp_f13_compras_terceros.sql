-- =====================================================================
-- Autobody ERP · F13: compras completas, proveedores/clientes y personal
--  * Compras: período propio (año/mes), voucher, clase (gasto/almacén/activo), base + IGV + total, placa,
--    documento afecto, detracción/retención/percepción, asiento editable; actualizar, cambiar de período y anular.
--    Nada se borra: cada cambio revierte el asiento anterior y registra uno nuevo.
--  * Proveedores por tipo de documento; clientes con contacto e historial; buscadores del padrón y de cuentas.
--  * Contabilidad agrega personal y cambia de área (sin ver ni tocar sueldos).
-- Se aplica junto con F14, F15, F16 y F17, en ese orden (guardar_compra usa el libro caja y bancos de F16).
-- =====================================================================

-- ---------- Proveedores y clientes ----------
-- Tipo de documento (catálogo 06 de SUNAT): 6 RUC · 1 DNI · 4 carnet de extranjería · 7 pasaporte · 0 otro
alter table public.suppliers add column if not exists tipo_doc text;
alter table public.suppliers add column if not exists contacto text;
update public.suppliers set tipo_doc = case when ruc ~ '^\d{11}$' then '6' when ruc ~ '^\d{8}$' then '1' else '0' end where tipo_doc is null;
alter table public.suppliers alter column tipo_doc set default '6';
alter table public.suppliers alter column tipo_doc set not null;
alter table public.suppliers add constraint suppliers_tipo_doc_check check (tipo_doc in ('6', '1', '4', '7', '0'));

alter table public.customers add column if not exists contacto text;
alter table public.customers add column if not exists tipo_doc text;
alter table public.customers add column if not exists activo boolean not null default true;
update public.customers set tipo_doc = case when dni_ruc ~ '^\d{11}$' then '6' when dni_ruc ~ '^\d{8}$' then '1' when coalesce(dni_ruc, '') <> '' then '0' end where tipo_doc is null;
alter table public.customers add constraint customers_tipo_doc_check check (tipo_doc in ('6', '1', '4', '7', '0'));
alter table public.customers alter column id set default gen_random_uuid()::text;
alter table public.customers alter column "updatedAt" set default now();

create policy conta_crea on public.customers for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD')));
create policy conta_edita on public.customers for update to authenticated using ((select public.tiene_rol('CONTABILIDAD'))) with check ((select public.tiene_rol('CONTABILIDAD')));

-- ---------- Buscadores ----------
create or replace function public._sin_tildes(p text) returns text language sql immutable set search_path = public as $$
  select translate(upper(coalesce(p, '')), 'ÁÉÍÓÚÜÑ', 'AEIOUUN');
$$;

-- Padrón propio: proveedores, clientes y terceros del sistema anterior, por documento o por nombre
create or replace function public.buscar_terceros(p_texto text, p_ambito text default 'PROVEEDOR', p_limite int default 15)
returns table (doc text, nombre text, tipo_doc text, direccion text, telefono text, origen text)
language plpgsql stable security definer set search_path = public as $$
declare v_b text := replace(replace(public._sin_tildes(trim(p_texto)), '%', ''), '_', ' ');
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  if length(v_b) < 2 then return; end if;
  return query
  with t as (
    select s.ruc d, s.razon_social n, s.tipo_doc td, s.direccion dir, s.telefono tel, 'PROVEEDOR'::text o,
           case when p_ambito = 'PROVEEDOR' then 0 else 1 end pr
    from public.suppliers s where s.activo and (s.ruc like v_b || '%' or public._sin_tildes(s.razon_social) like '%' || v_b || '%')
    union all
    select c.dni_ruc, c.nombre, c.tipo_doc, c.direccion, c.telefono, 'CLIENTE', case when p_ambito = 'CLIENTE' then 0 else 1 end
    from public.customers c where c.activo and coalesce(c.dni_ruc, '') <> '' and (c.dni_ruc like v_b || '%' or public._sin_tildes(c.nombre) like '%' || v_b || '%')
    union all
    select x.ruc, x.razon, case when x.ruc ~ '^\d{11}$' then '6' when x.ruc ~ '^\d{8}$' then '1' else '0' end, null, null, 'ANTERIOR', 2
    from legado.terceros x where x.ruc like v_b || '%' or public._sin_tildes(x.razon) like '%' || v_b || '%'
  ),
  u as (select distinct on (t.d) t.* from t order by t.d, t.pr)
  select u.d, u.n, u.td, u.dir, nullif(u.tel, ''), u.o from u
  order by (public._sin_tildes(u.n) like v_b || '%') desc, u.pr, u.n
  limit least(greatest(p_limite, 1), 50);
end $$;

-- Cuentas del plan por número (con o sin puntos) o por nombre (varias palabras en cualquier orden)
create or replace function public.buscar_cuentas(p_anio int, p_texto text default '', p_clase text default null, p_limite int default 40)
returns table (codigo text, nombre text, tipo text, destino text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_anio int;
  v_b text := replace(replace(public._sin_tildes(trim(p_texto)), '%', ''), '_', ' ');
  v_num text := regexp_replace(coalesce(p_texto, ''), '[^0-9]', '', 'g');
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA', 'VENTAS') then raise exception 'Sin permiso'; end if;
  select coalesce(max(a.anio) filter (where a.anio <= p_anio), max(a.anio)) into v_anio from public.accounts a;
  return query
  select a.codigo, a.nombre, a.tipo, a.destino_cargo
  from public.accounts a
  where a.anio = v_anio and a.activa and a.acepta_movimiento
    and case p_clase
      when 'GASTO' then (a.codigo like '9%' and a.destino_cargo is not null) or a.codigo like '6%'
      when 'ALMACEN' then a.codigo like '2%'
      when 'ACTIVO' then a.codigo like '3%'
      when 'CAJA' then a.codigo like '10%'
      else true end
    and (v_b = ''
      or (v_b ~ '^[0-9. ]+$' and replace(a.codigo, '.', '') like v_num || '%')
      or (v_b !~ '^[0-9. ]+$' and not exists (
        select 1 from regexp_split_to_table(v_b, '\s+') w where public._sin_tildes(a.nombre) not like '%' || w || '%')))
  order by (p_clase = 'GASTO' and a.codigo not like '9%'), a.codigo
  limit least(greatest(p_limite, 1), 200);
end $$;

create or replace function public.cliente_historial(p_id text)
returns table (fecha date, clase text, documento text, detalle text, placa text, moneda text, total numeric, origen text)
language plpgsql stable security definer set search_path = public as $$
declare v_doc text;
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS', 'GERENCIA', 'RECEPCIONISTA') then raise exception 'Sin permiso'; end if;
  select nullif(trim(c.dni_ruc), '') into v_doc from public.customers c where c.id = p_id;
  return query
  select * from (
    select i.fecha_emision, 'COMPROBANTE'::text, i.tipo || ' ' || i.serie || '-' || i.numero,
           case when i.estado = 'ANULADO' then 'ANULADO' else coalesce(i.motivo, i.orden_compra, '') end, i.placa, i.moneda,
           case when i.tipo = '07' then -i.total else i.total end, 'NUEVO'::text
    from public.invoices i where i.cliente_id = p_id or (v_doc is not null and i.receptor_doc = v_doc)
    union all
    select q."createdAt"::date, 'PROFORMA', q.numero, case when q.aprobada then 'Aprobada' else 'Sin aprobar' end || coalesce(' · O.T. ' || q.numero_ot, ''),
           v.placa, q.moneda, q.total, 'NUEVO'
    from public.quotations q left join public.vehicles v on v.id = q."vehiculoId" where q."clienteId" = p_id
    union all
    select min(coalesce(c.fdoc, c.fech)), 'COMPROBANTE', concat_ws('-', c.tdoc || ' ' || c.seri, c.docu), min(c.glos), min(c.plac),
           case when min(c.mone) like 'US%' then 'USD' else 'PEN' end,
           case when min(c.mone) like 'US%' then sum(c.ddeb - c.dhab) else sum(c.sdeb - c.shab) end, 'ANTERIOR'
    from legado.contable c where v_doc is not null and c.tipo = 'RV' and c.ruc = v_doc and c.cuen like '12%'
    group by c.peri, c.mes, c.codi, c.tdoc, c.seri, c.docu
    union all
    select p.fecha, 'PROFORMA', p.numero, coalesce(p.tipo_servicio, p.situacion), p.placa, case when p.moneda like 'US%' then 'USD' else 'PEN' end, p.total, 'ANTERIOR'
    from public.presupuestos_anteriores p where v_doc is not null and p.cliente_doc = v_doc
  ) x
  order by 1 desc nulls last limit 500;
end $$;

-- ---------- Personal: Contabilidad agrega y cambia de área ----------
-- Los sueldos los sigue cargando solo Gerencia
create policy rrhh_crea_conta on public.employees for insert to authenticated
  with check ((select public.tiene_rol('CONTABILIDAD')) and sueldo is null and user_id is null);
create or replace function public.empleado_cambiar_area(p_id text, p_area text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso para cambiar de área'; end if;
  if p_area is null or p_area not in ('PLANTA', 'ADMINISTRATIVO', 'VENTAS') then raise exception 'Área no válida'; end if;
  update public.employees set area = p_area where id = p_id;
  if not found then raise exception 'Trabajador no encontrado'; end if;
end $$;
create trigger auditoria_employees after insert or update on public.employees for each row execute function public.auditar();

-- ---------- Asientos: motor con líneas libres ----------
-- Lo que escribió el usuario (antes de los destinos automáticos), para volver a abrirlo y editarlo
alter table public.journal add column if not exists entrada jsonb;

-- Compras y diario: el período puede ser posterior a la fecha del documento (hasta 12 meses), nunca anterior
create or replace function public.validar_periodo_asiento() returns trigger
language plpgsql set search_path = public as $$
declare
  v_estado text;
  v_dif int := (new.anio * 12 + new.mes) - (extract(year from new.fecha)::int * 12 + extract(month from new.fecha)::int);
begin
  if new.libro in ('RC', 'DI') and new.mes between 1 and 12 then
    if v_dif < 0 then raise exception 'El período %/% es anterior a la fecha del documento (%)', lpad(new.mes::text, 2, '0'), new.anio, to_char(new.fecha, 'DD/MM/YYYY'); end if;
    if v_dif > 12 then raise exception 'La fecha % tiene más de 12 meses respecto del período %/%', to_char(new.fecha, 'DD/MM/YYYY'), lpad(new.mes::text, 2, '0'), new.anio; end if;
  elsif new.anio <> extract(year from new.fecha)::int or (new.mes between 1 and 12 and new.mes <> extract(month from new.fecha)::int) then
    raise exception 'La fecha % no corresponde al período %-%', new.fecha, new.anio, new.mes;
  end if;
  select estado into v_estado from public.periodos where anio = new.anio and mes = new.mes;
  if v_estado is distinct from 'ABIERTO' then
    raise exception 'El período %-% está cerrado o no existe', new.anio, lpad(new.mes::text, 2, '0');
  end if;
  return new;
end $$;

-- p: { anio, mes, libro, numero?, fecha, glosa, moneda, tipo_cambio, operacion, origen: {tipo, id},
--      lineas: [{ cuenta, lado: D|H, importe (en la moneda del asiento), glosa, tercero_doc, tercero_nombre, doc_tipo, doc_serie, doc_numero }] }
-- Interna: los permisos los valida quien la llama.
create or replace function public._crear_asiento(p jsonb) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  v_fecha date := (p->>'fecha')::date;
  v_anio int := coalesce(nullif(p->>'anio', '')::int, extract(year from v_fecha)::int);
  v_mes int := coalesce(nullif(p->>'mes', '')::int, extract(month from v_fecha)::int);
  v_libro text := p->>'libro';
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  v_tc numeric(10,4) := case when coalesce(nullif(p->>'moneda', ''), 'PEN') = 'USD' then nullif(p->>'tipo_cambio', '')::numeric else 1 end;
  v_num int := nullif(p->>'numero', '')::int;
  v_clave text; v_id bigint; v_item int := 0; v_ultimo int; v_n int := 0;
  l jsonb; v_imp numeric(14,2); v_pen numeric(14,2);
  d_me numeric := 0; h_me numeric := 0; d_pen numeric := 0; h_pen numeric := 0; v_dif numeric;
  v_max int; v_max_imp numeric := -1; v_lado text; v_manual boolean := false;
  v_cuenta text; v_dest text; v_abono text; i int := 0;
begin
  if v_fecha is null then raise exception 'Falta la fecha'; end if;
  if v_mes not between 1 and 12 then raise exception 'Mes no válido'; end if;
  if v_moneda not in ('PEN', 'USD') then raise exception 'Moneda no válida'; end if;
  if coalesce(v_tc, 0) <= 0 then raise exception 'Falta el tipo de cambio para una operación en dólares'; end if;

  -- 1) Sumas y diferencia de redondeo (en dólares cada línea se redondea a soles por separado)
  for l in select * from jsonb_array_elements(coalesce(p->'lineas', '[]'::jsonb)) loop
    i := i + 1;
    v_imp := round(nullif(l->>'importe', '')::numeric, 2);
    v_lado := l->>'lado';
    if coalesce(v_lado, '') not in ('D', 'H') then raise exception 'La línea % no indica Debe o Haber', i; end if;
    if coalesce(v_imp, 0) <= 0 then raise exception 'La línea % debe tener un importe mayor a cero', i; end if;
    if coalesce(trim(l->>'cuenta'), '') = '' then raise exception 'La línea % no tiene cuenta', i; end if;
    if l->>'cuenta' ~ '^(79|61)' then v_manual := true; end if;   -- ya trae sus destinos
    v_pen := round(v_imp * v_tc, 2);
    if v_lado = 'D' then d_me := d_me + v_imp; d_pen := d_pen + v_pen; else h_me := h_me + v_imp; h_pen := h_pen + v_pen; end if;
    if v_imp > v_max_imp then v_max_imp := v_imp; v_max := i; end if;
  end loop;
  if i < 2 then raise exception 'El asiento necesita al menos dos líneas'; end if;
  if d_me <> h_me then raise exception 'El asiento no cuadra: Debe % / Haber % (diferencia %)', d_me, h_me, d_me - h_me; end if;
  v_dif := d_pen - h_pen;

  -- 2) Año sin plan: se copia el último
  if not exists (select 1 from public.accounts where anio = v_anio) then
    select max(anio) into v_ultimo from public.accounts where anio < v_anio;
    if v_ultimo is null then raise exception 'No hay plan de cuentas para %', v_anio; end if;
    insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono)
    select v_anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono
    from public.accounts where anio = v_ultimo and activa;
  end if;
  insert into public.periodos (anio, mes) values (v_anio, v_mes) on conflict do nothing;

  -- 3) Voucher: el que se escribió, o el siguiente
  v_clave := format('ASI-%s-%s-%s', v_anio, lpad(v_mes::text, 2, '0'), v_libro);
  if v_num is null then
    v_num := public.siguiente_correlativo(v_clave)::int;
  else
    if v_num not between 1 and 99999 then raise exception 'Número de voucher no válido'; end if;
    if exists (select 1 from public.journal where anio = v_anio and mes = v_mes and libro = v_libro and numero = v_num) then
      raise exception 'El voucher %-% ya está usado en %/%', v_libro, v_num, lpad(v_mes::text, 2, '0'), v_anio;
    end if;
    insert into public.contadores as c (clave, ultimo) values (v_clave, v_num)
    on conflict (clave) do update set ultimo = greatest(c.ultimo, excluded.ultimo), updated_at = now();
  end if;

  insert into public.journal (anio, mes, libro, numero, fecha, glosa, moneda, tipo_cambio, operacion, origen_tipo, origen_id, entrada, created_by)
  values (v_anio, v_mes, v_libro, v_num, v_fecha, coalesce(nullif(trim(p->>'glosa'), ''), p->>'operacion', v_libro), v_moneda, v_tc,
          p->>'operacion', p->'origen'->>'tipo', p->'origen'->>'id', p->'lineas', (select auth.uid())::text)
  returning id into v_id;

  -- 4) Líneas, con su destino 9x/79 (o 2x/61) cuando corresponde
  for l in select * from jsonb_array_elements(p->'lineas') loop
    v_n := v_n + 1;
    v_imp := round((l->>'importe')::numeric, 2);
    v_lado := l->>'lado';
    v_pen := round(v_imp * v_tc, 2);
    if v_n = v_max then v_pen := v_pen + case when v_lado = 'D' then -v_dif else v_dif end; end if;
    v_cuenta := trim(l->>'cuenta'); v_dest := null; v_abono := null;
    if not v_manual then
      select a.destino_cargo, a.destino_abono into v_cuenta, v_abono from public.accounts a where a.anio = v_anio and a.codigo = trim(l->>'cuenta');
      if v_cuenta is not null then v_dest := trim(l->>'cuenta');
      else
        v_cuenta := trim(l->>'cuenta');
        if left(v_cuenta, 1) = '6' then
          select a.codigo, a.destino_abono into v_dest, v_abono from public.accounts a
          where a.anio = v_anio and a.destino_cargo = v_cuenta and a.acepta_movimiento order by (a.codigo like '90%') desc, a.codigo limit 1;
        end if;
      end if;
    end if;
    v_item := v_item + 1;
    insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, tercero_doc, tercero_nombre, doc_tipo, doc_serie, doc_numero, glosa)
    values (v_id, v_item, v_anio, v_cuenta,
      case when v_lado = 'D' then v_pen else 0 end, case when v_lado = 'H' then v_pen else 0 end,
      case when v_lado = 'D' and v_moneda = 'USD' then v_imp else 0 end, case when v_lado = 'H' and v_moneda = 'USD' then v_imp else 0 end,
      nullif(trim(l->>'tercero_doc'), ''), nullif(trim(l->>'tercero_nombre'), ''), nullif(l->>'doc_tipo', ''), nullif(trim(l->>'doc_serie'), ''),
      nullif(trim(l->>'doc_numero'), ''), nullif(trim(l->>'glosa'), ''));
    if v_dest is not null then
      insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, glosa) values
        (v_id, v_item + 1, v_anio, v_dest,
          case when v_lado = 'D' then v_pen else 0 end, case when v_lado = 'H' then v_pen else 0 end,
          case when v_lado = 'D' and v_moneda = 'USD' then v_imp else 0 end, case when v_lado = 'H' and v_moneda = 'USD' then v_imp else 0 end, 'Destino'),
        (v_id, v_item + 2, v_anio, coalesce(v_abono, '79.1.0.001'),
          case when v_lado = 'H' then v_pen else 0 end, case when v_lado = 'D' then v_pen else 0 end,
          case when v_lado = 'H' and v_moneda = 'USD' then v_imp else 0 end, case when v_lado = 'D' and v_moneda = 'USD' then v_imp else 0 end, 'Destino');
      v_item := v_item + 2;
    end if;
  end loop;
  return v_id;
end $$;

-- El cuadre se revisa al confirmar, ya con los permisos del usuario: quien no puede leer asientos (Recepción al
-- transferir a caja chica) veía cero líneas y el control rechazaba un asiento correcto
alter function public.validar_cuadre() security definer;
alter function public.validar_cuadre() set search_path = public;

-- Reversión sin control de rol (la usan las funciones que ya lo validaron y la confirmación de SUNAT)
create or replace function public._revertir_asiento(p_id bigint, p_motivo text, p_mismo_periodo boolean default false) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  a public.journal%rowtype;
  v_fecha date := (now() at time zone 'America/Lima')::date;
  v_anio int := extract(year from v_fecha)::int;
  v_mes int := extract(month from v_fecha)::int;
  v_nuevo bigint;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo de la anulación'; end if;
  select * into a from public.journal where id = p_id for update;
  if not found then raise exception 'Asiento % no existe', p_id; end if;
  if a.estado = 'ANULADO' then raise exception 'El asiento % ya está anulado', p_id; end if;
  if a.revierte_a is not null then raise exception 'Un asiento de reversión no se anula'; end if;

  if exists (select 1 from public.periodos where anio = a.anio and mes = a.mes and estado = 'ABIERTO') then
    v_fecha := a.fecha; v_anio := a.anio; v_mes := a.mes;
  elsif p_mismo_periodo then
    raise exception 'El período %/% está cerrado: no se puede modificar', lpad(a.mes::text, 2, '0'), a.anio;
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

-- Desde Contabilidad solo se anulan sueltos los asientos escritos a mano: los de una compra, comprobante o caja
-- se anulan desde su documento (si no, el documento quedaría vigente sin asiento)
create or replace function public.anular_asiento(p_id bigint, p_motivo text) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare v_que text;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para anular asientos'; end if;
  select case when exists (select 1 from public.purchases x where x.journal_id = p_id and x.estado = 'REGISTRADA') then 'la compra (módulo Compras)'
              when exists (select 1 from public.invoices x where x.journal_id = p_id and x.estado = 'REGISTRADO') then 'el comprobante (módulo Comprobantes)'
              when exists (select 1 from public.caja_bancos x where x.journal_id = p_id and x.estado = 'REGISTRADO') then 'el movimiento (Libro caja y bancos o Caja chica)' end into v_que;
  if v_que is not null then raise exception 'Este asiento se anula desde %', v_que; end if;
  return public._revertir_asiento(p_id, p_motivo);
end $$;

-- ---------- Compras ----------
alter table public.purchases add column if not exists periodo_anio int;
alter table public.purchases add column if not exists periodo_mes int;
alter table public.purchases add column if not exists clase text not null default 'GASTO';
alter table public.purchases add column if not exists igv_pct numeric(5,2) not null default 18;
alter table public.purchases add column if not exists glosa text;
alter table public.purchases add column if not exists afectacion text not null default 'GRAVADA';
alter table public.purchases add column if not exists placa text;
alter table public.purchases add column if not exists plazo_dias int;
alter table public.purchases add column if not exists cuenta_gasto text;
alter table public.purchases add column if not exists ref_doc_tipo text references public.tipos_comprobante(codigo);
alter table public.purchases add column if not exists ref_serie text;
alter table public.purchases add column if not exists ref_numero text;
alter table public.purchases add column if not exists ref_fecha date;
alter table public.purchases add column if not exists retencion numeric(14,2);
alter table public.purchases add column if not exists percepcion numeric(14,2);
alter table public.purchases add column if not exists afecta_caja boolean not null default false;
alter table public.purchases add column if not exists cuenta_caja text;
alter table public.purchases add column if not exists motivo_anulacion text;
alter table public.purchases add column if not exists items_firma text;
alter table public.purchases add column if not exists updated_at timestamptz;
update public.purchases p set periodo_anio = extract(year from fecha_emision)::int, periodo_mes = extract(month from fecha_emision)::int where periodo_anio is null;
alter table public.purchases alter column periodo_anio set not null;
alter table public.purchases alter column periodo_mes set not null;
alter table public.purchases add constraint purchases_periodo_mes_check check (periodo_mes between 1 and 12);
alter table public.purchases add constraint purchases_clase_check check (clase in ('GASTO', 'ALMACEN', 'ACTIVO'));
alter table public.purchases add constraint purchases_afectacion_check check (afectacion in ('GRAVADA', 'MIXTA', 'NO_GRAVADA', 'EXONERADA'));
create index if not exists purchases_periodo_idx on public.purchases (periodo_anio, periodo_mes);

-- Un comprobante anulado se puede volver a registrar: la unicidad es solo entre los vigentes
alter table public.purchases drop constraint if exists purchases_supplier_id_doc_tipo_serie_numero_key;
create unique index if not exists purchases_doc_vigente_key on public.purchases (supplier_id, doc_tipo, serie, numero) where estado <> 'ANULADA';
-- Las compras se escriben solo con guardar_compra / anular_compra (asiento, almacén y caja van juntos)
drop policy if exists compras_crea on public.purchases;
drop policy if exists compras_edita on public.purchases;
drop policy if exists compras_crea on public.purchase_items;
create trigger auditoria_purchase_items after delete on public.purchase_items for each row execute function public.auditar();

-- Entradas de la compra al almacén, y su salida inmediata si es para una placa
create or replace function public._compra_almacen(p_id text, p_revertir boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare c record; it record; v_tc numeric; v_costo numeric; v_doc text; v_nc boolean; v_part text;
begin
  if p_revertir then
    -- Mismo movimiento con cantidad negativa: el stock, el costo promedio y el consumo de la placa quedan como antes
    insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, placa, documento, nota, created_by)
    select m.part_id, max(m.fecha), m.tipo, -sum(m.cantidad), m.costo_unitario, 'purchase', p_id, m.orden_id, m.placa, m.documento, 'Reversión de compra', (select auth.uid())::text
    from public.inventory_movements m where m.origen_tipo = 'purchase' and m.origen_id = p_id
    group by m.part_id, m.tipo, m.costo_unitario, m.orden_id, m.placa, m.documento having sum(m.cantidad) <> 0;
    return;
  end if;
  select pu.*, s.razon_social, t.clase = 'NOTA_CREDITO' as es_nc into c
  from public.purchases pu join public.suppliers s on s.id = pu.supplier_id join public.tipos_comprobante t on t.codigo = pu.doc_tipo where pu.id = p_id;
  v_tc := case when c.moneda = 'USD' then c.tipo_cambio else 1 end;
  v_doc := c.doc_tipo || ' ' || c.serie || '-' || c.numero;
  for it in select * from public.purchase_items where purchase_id = p_id and part_id is not null loop
    v_costo := round(it.costo_unitario * v_tc, 4);
    insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, placa, documento, nota, created_by)
    values (it.part_id, (c.fecha_emision + time '12:00') at time zone 'America/Lima', case when c.es_nc then 'SALIDA' else 'ENTRADA' end, it.cantidad,
            v_costo, 'purchase', p_id, c.orden_id, null, v_doc, 'Compra · ' || c.razon_social, (select auth.uid())::text);
    if c.placa is not null and not c.es_nc then
      insert into public.inventory_movements (part_id, fecha, tipo, cantidad, costo_unitario, origen_tipo, origen_id, orden_id, placa, documento, nota, created_by)
      values (it.part_id, (c.fecha_emision + time '12:00') at time zone 'America/Lima', 'SALIDA', it.cantidad,
              v_costo, 'purchase', p_id, c.orden_id, c.placa, v_doc, 'Compra directa para la unidad', (select auth.uid())::text);
    end if;
  end loop;
end $$;

create or replace function public._compra_stock_ok(p_id text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  select string_agg(distinct i.descripcion, ', ') into v from public.inventario i
  where i.stock < 0 and i.id in (select part_id from public.inventory_movements where origen_tipo = 'purchase' and origen_id = p_id);
  if v is not null then raise exception 'El material de esta compra ya se usó y el stock quedaría negativo: %', v; end if;
end $$;

-- Registra o actualiza (si llega p.id) una compra. El asiento llega en p.lineas; sin líneas se arma el usual.
create or replace function public.guardar_compra(p jsonb) returns json
language plpgsql volatile security definer set search_path = public as $$
declare
  v_id text := nullif(p->>'id', '');
  v_nuevo boolean := v_id is null;
  a public.purchases%rowtype;
  v_sup text; v_ruc text := trim(coalesce(p->'proveedor'->>'ruc', '')); v_razon text := upper(trim(coalesce(p->'proveedor'->>'razon_social', '')));
  v_tdoc text := coalesce(nullif(p->'proveedor'->>'tipo_doc', ''), case when v_ruc ~ '^\d{11}$' then '6' when v_ruc ~ '^\d{8}$' then '1' else '0' end);
  v_fecha date := (p->>'fecha_emision')::date;
  v_anio int := coalesce(nullif(p->>'periodo_anio', '')::int, extract(year from v_fecha)::int);
  v_mes int := coalesce(nullif(p->>'periodo_mes', '')::int, extract(month from v_fecha)::int);
  v_clase_doc text;
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  v_tc numeric(10,4) := nullif(p->>'tipo_cambio', '')::numeric;
  v_base numeric(14,2) := coalesce(nullif(p->>'base', '')::numeric, 0);
  v_igv numeric(14,2) := coalesce(nullif(p->>'igv', '')::numeric, 0);
  v_nograv numeric(14,2) := coalesce(nullif(p->>'no_gravado', '')::numeric, 0);
  v_total numeric(14,2) := coalesce(nullif(p->>'total', '')::numeric, 0);
  v_detr numeric(14,2) := nullif(p->>'detraccion', '')::numeric;
  v_ret numeric(14,2) := nullif(p->>'retencion', '')::numeric;
  v_perc numeric(14,2) := nullif(p->>'percepcion', '')::numeric;
  v_serie text := upper(trim(coalesce(p->>'serie', ''))); v_numero text := trim(coalesce(p->>'numero', ''));
  v_placa text := nullif(upper(trim(coalesce(p->>'placa', ''))), '');
  v_orden text; v_clase text := coalesce(nullif(p->>'clase', ''), 'GASTO');
  v_cfg jsonb := coalesce((select value from public.settings where key = 'cuentas_contables'), '{}'::jsonb);
  v_cta text := nullif(p->>'cuenta_gasto', '');
  v_lineas jsonb := coalesce(p->'lineas', '[]'::jsonb); v_debe numeric; v_dd text; v_hh text;
  v_glosa text; v_journal bigint; v_firma text; v_caja boolean := coalesce((p->>'afecta_caja')::boolean, false); v_voucher int := nullif(p->>'voucher', '')::int;
  m record;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para registrar compras'; end if;
  if v_ruc = '' or v_razon = '' then raise exception 'Falta el proveedor'; end if;
  if v_tdoc = '6' and v_ruc !~ '^\d{11}$' then raise exception 'El RUC debe tener 11 dígitos'; end if;
  if v_tdoc = '1' and v_ruc !~ '^\d{8}$' then raise exception 'El DNI debe tener 8 dígitos'; end if;
  if v_fecha is null then raise exception 'Falta la fecha de compra'; end if;
  if v_serie = '' or v_numero = '' then raise exception 'Falta la serie o el número del comprobante'; end if;
  if v_total <= 0 then raise exception 'El total debe ser mayor a cero'; end if;
  if v_base < 0 or v_igv < 0 or v_nograv < 0 or coalesce(v_detr, 0) < 0 or coalesce(v_ret, 0) < 0 or coalesce(v_perc, 0) < 0 then raise exception 'Los montos no pueden ser negativos'; end if;
  if v_base + v_igv + v_nograv <> v_total then raise exception 'Base (%) + no gravado (%) + IGV (%) no es igual al total (%)', v_base, v_nograv, v_igv, v_total; end if;
  if v_moneda = 'USD' and coalesce(v_tc, 0) <= 0 then raise exception 'Falta el tipo de cambio'; end if;
  select clase into v_clase_doc from public.tipos_comprobante where codigo = p->>'doc_tipo';
  if v_clase_doc is null then raise exception 'Tipo de comprobante no válido'; end if;
  if v_clase_doc in ('NOTA_CREDITO', 'NOTA_DEBITO') and coalesce(p->>'ref_numero', '') = '' then raise exception 'Indique el documento afecto (el que modifica la nota)'; end if;

  if not v_nuevo then
    select * into a from public.purchases where id = v_id for update;
    if not found or a.estado = 'ANULADA' then raise exception 'La compra no existe o está anulada'; end if;
  end if;

  -- Proveedor: se crea si no está en el directorio
  select id into v_sup from public.suppliers where ruc = v_ruc;
  if v_sup is null then
    insert into public.suppliers (ruc, razon_social, tipo_doc) values (v_ruc, v_razon, v_tdoc) returning id into v_sup;
  end if;
  if exists (select 1 from public.purchases where supplier_id = v_sup and doc_tipo = p->>'doc_tipo' and serie = v_serie and numero = v_numero
             and estado <> 'ANULADA' and id is distinct from v_id) then
    raise exception 'Ese comprobante ya está registrado: % %-%', p->>'doc_tipo', v_serie, v_numero;
  end if;

  -- Con pagos vinculados no se cambia lo que esos pagos cancelan
  if not v_nuevo and exists (select 1 from public.caja_bancos_docs d join public.caja_bancos b on b.id = d.movimiento_id
      where d.purchase_id = v_id and b.estado = 'REGISTRADO' and b.origen_compra is distinct from v_id)
     and (a.supplier_id, a.moneda, a.total, coalesce(a.detraccion, 0), a.doc_tipo, a.serie, a.numero)
         is distinct from (v_sup, v_moneda, v_total, coalesce(v_detr, 0), p->>'doc_tipo', v_serie, v_numero) then
    raise exception 'La compra tiene pagos en el Libro caja y bancos: anúlelos antes de cambiar proveedor, documento o importes';
  end if;

  -- La placa enlaza sola la orden vigente (si hay)
  if v_placa is not null then
    select o.id into v_orden from public.orders o join public.vehicles v on v.id = o."vehiculoId"
    where regexp_replace(upper(v.placa), '[^A-Z0-9]', '', 'g') = regexp_replace(v_placa, '[^A-Z0-9]', '', 'g') and o.status::text <> 'ANULADO'
    order by o."createdAt" desc limit 1;
  end if;

  -- Asiento
  v_dd := case when v_clase_doc = 'NOTA_CREDITO' then 'H' else 'D' end;
  v_hh := case when v_clase_doc = 'NOTA_CREDITO' then 'D' else 'H' end;
  if jsonb_array_length(v_lineas) = 0 then
    if v_cta is null and v_clase <> 'GASTO' then raise exception 'Elija la cuenta de % en el asiento', lower(v_clase); end if;
    v_cta := coalesce(v_cta, v_cfg->>'gasto_compra', '90.5.1.023');
    v_lineas := jsonb_build_array(jsonb_build_object('cuenta', v_cta, 'lado', v_dd, 'importe', v_base + v_nograv));
    if v_igv > 0 then v_lineas := v_lineas || jsonb_build_object('cuenta', coalesce(v_cfg->>'igv', '40.1.1.001'), 'lado', v_dd, 'importe', v_igv); end if;
    if coalesce(v_perc, 0) > 0 then v_lineas := v_lineas || jsonb_build_object('cuenta', '40.1.1.003', 'lado', v_dd, 'importe', v_perc); end if;
    v_lineas := v_lineas || jsonb_build_object('cuenta', coalesce(v_cfg->>'por_pagar', '42.1.2.001'), 'lado', v_hh, 'importe', v_total + coalesce(v_perc, 0));
  end if;
  -- La cuenta por pagar tiene que reflejar el comprobante: si no, el saldo del proveedor quedaría mal
  select coalesce(sum(case when x->>'lado' = v_hh then (x->>'importe')::numeric else -(x->>'importe')::numeric end), 0) into v_debe
  from jsonb_array_elements(v_lineas) x where x->>'cuenta' ~ '^4[2-6]';
  if v_debe <> v_total + coalesce(v_perc, 0) then
    raise exception 'La cuenta por pagar (42) del asiento suma % y el comprobante es por %', v_debe, v_total + coalesce(v_perc, 0);
  end if;
  -- El tercero y el documento van en la línea por pagar
  select jsonb_agg(case when x->>'cuenta' ~ '^4[2-6]' then x || jsonb_build_object('tercero_doc', v_ruc, 'tercero_nombre', v_razon,
      'doc_tipo', p->>'doc_tipo', 'doc_serie', v_serie, 'doc_numero', v_numero) else x end order by o) into v_lineas
  from jsonb_array_elements(v_lineas) with ordinality t(x, o);
  v_glosa := coalesce(nullif(trim(p->>'glosa'), ''), 'Compra ' || v_serie || '-' || v_numero || ' ' || v_razon);

  v_firma := md5(coalesce(p->'items', '[]'::jsonb)::text || v_fecha || coalesce(v_placa, '') || v_moneda || coalesce(v_tc, 1) || (p->>'doc_tipo') || v_serie || v_numero);

  if v_nuevo then
    v_id := gen_random_uuid()::text;
  else
    -- Movimiento de caja que nació con la compra: se rehace
    for m in select id from public.caja_bancos where origen_compra = v_id and estado = 'REGISTRADO' loop
      perform public._anular_caja_bancos(m.id, 'Actualización de la compra', true);
    end loop;
    -- El voucher anterior queda en el asiento que se anula: si no se cambió, se toma el siguiente
    if v_voucher is not null and exists (select 1 from public.journal j where j.id = a.journal_id and j.numero = v_voucher and j.anio = v_anio and j.mes = v_mes) then v_voucher := null; end if;
  end if;
  v_journal := public._crear_asiento(jsonb_build_object('anio', v_anio, 'mes', v_mes, 'libro', 'RC', 'numero', v_voucher, 'fecha', v_fecha,
    'glosa', v_glosa, 'moneda', v_moneda, 'tipo_cambio', v_tc, 'operacion', case when v_clase_doc = 'NOTA_CREDITO' then 'nota_credito_compra' else 'compra' end,
    'origen', jsonb_build_object('tipo', 'purchase', 'id', v_id), 'lineas', v_lineas));
  -- El nuevo se registra primero para que la reversión no le quite el número elegido
  if not v_nuevo and a.journal_id is not null then perform public._revertir_asiento(a.journal_id, 'Actualización de la compra', true); end if;

  if v_nuevo then
    insert into public.purchases (id, supplier_id, fecha_emision, doc_tipo, serie, numero, periodo_anio, periodo_mes, created_by)
    values (v_id, v_sup, v_fecha, p->>'doc_tipo', v_serie, v_numero, v_anio, v_mes, (select auth.uid())::text);
  end if;
  update public.purchases set supplier_id = v_sup, fecha_emision = v_fecha, fecha_vencimiento = nullif(p->>'fecha_vencimiento', '')::date,
    plazo_dias = nullif(p->>'plazo_dias', '')::int, doc_tipo = p->>'doc_tipo', serie = v_serie, numero = v_numero, moneda = v_moneda, tipo_cambio = v_tc,
    base = v_base, igv = v_igv, no_gravado = v_nograv, total = v_total, igv_pct = coalesce(nullif(p->>'igv_pct', '')::numeric, 18),
    detraccion = nullif(v_detr, 0), retencion = nullif(v_ret, 0), percepcion = nullif(v_perc, 0), orden_id = v_orden, placa = v_placa,
    periodo_anio = v_anio, periodo_mes = v_mes, clase = v_clase, glosa = v_glosa, afectacion = coalesce(nullif(p->>'afectacion', ''), 'GRAVADA'),
    cuenta_gasto = v_cta, ref_doc_tipo = nullif(p->>'ref_doc_tipo', ''), ref_serie = nullif(upper(trim(p->>'ref_serie')), ''), ref_numero = nullif(trim(p->>'ref_numero'), ''),
    ref_fecha = nullif(p->>'ref_fecha', '')::date, afecta_caja = v_caja, cuenta_caja = case when v_caja then nullif(p->>'cuenta_caja', '') end,
    journal_id = v_journal, updated_at = now()
  where id = v_id;

  -- Ítems y almacén (solo si cambiaron)
  if v_nuevo or a.items_firma is distinct from v_firma then
    if not v_nuevo then
      perform public._compra_almacen(v_id, true);
      delete from public.purchase_items where purchase_id = v_id;   -- queda copia en auditoría
    end if;
    insert into public.purchase_items (purchase_id, part_id, descripcion, cantidad, unidad, costo_unitario, total, orden_id)
    select v_id, nullif(x->>'part_id', ''), x->>'descripcion', (x->>'cantidad')::numeric, coalesce(nullif(x->>'unidad', ''), 'UND'),
           coalesce(nullif(x->>'costo_unitario', '')::numeric, 0), round((x->>'cantidad')::numeric * coalesce(nullif(x->>'costo_unitario', '')::numeric, 0), 2), v_orden
    from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x;
    perform public._compra_almacen(v_id, false);
    if not v_nuevo then perform public._compra_stock_ok(v_id); end if;
    update public.purchases set items_firma = v_firma where id = v_id;
  end if;

  -- Afecta registro de caja: el pago entra en el acto al Libro caja y bancos (menos la detracción y la retención)
  if v_caja then
    if nullif(p->>'cuenta_caja', '') is null then raise exception 'Elija la cuenta de caja o banco con la que se pagó'; end if;
    if v_clase_doc = 'NOTA_CREDITO' then raise exception 'Una nota de crédito no genera pago de caja'; end if;
    perform public._registrar_caja_bancos(jsonb_build_object('tipo', 'EGRESO', 'fecha', v_fecha, 'cuenta', p->>'cuenta_caja', 'moneda', v_moneda, 'tipo_cambio', v_tc,
      'tercero_doc', v_ruc, 'tercero_nombre', v_razon, 'glosa', 'Pago ' || v_serie || '-' || v_numero || ' ' || v_razon, 'origen_compra', v_id,
      'docs', jsonb_build_array(jsonb_build_object('purchase_id', v_id, 'monto',
        v_total + coalesce(v_perc, 0) - round((coalesce(v_detr, 0) + coalesce(v_ret, 0)) / case when v_moneda = 'USD' then v_tc else 1 end, 2)))));
  end if;
  return json_build_object('id', v_id, 'journal_id', v_journal, 'voucher', (select numero from public.journal where id = v_journal));
end $$;

-- Se conserva el nombre anterior
create or replace function public.registrar_compra(p jsonb) returns json
language sql volatile security definer set search_path = public as $$ select public.guardar_compra(p - 'id'); $$;

-- Mover una compra registrada en el mes equivocado
create or replace function public.compra_cambiar_periodo(p_id text, p_anio int, p_mes int) returns json
language plpgsql volatile security definer set search_path = public as $$
declare a public.purchases%rowtype; j public.journal%rowtype; v_journal bigint;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para cambiar el período'; end if;
  select * into a from public.purchases where id = p_id for update;
  if not found or a.estado = 'ANULADA' then raise exception 'La compra no existe o está anulada'; end if;
  if (a.periodo_anio, a.periodo_mes) = (p_anio, p_mes) then raise exception 'La compra ya está en ese período'; end if;
  select * into j from public.journal where id = a.journal_id;
  if j.entrada is null then raise exception 'La compra no tiene el detalle de su asiento: use Actualizar'; end if;
  perform public._revertir_asiento(a.journal_id, format('Cambio de período a %s/%s', lpad(p_mes::text, 2, '0'), p_anio), true);
  v_journal := public._crear_asiento(jsonb_build_object('anio', p_anio, 'mes', p_mes, 'libro', 'RC', 'fecha', j.fecha, 'glosa', j.glosa, 'moneda', j.moneda,
    'tipo_cambio', j.tipo_cambio, 'operacion', j.operacion, 'origen', jsonb_build_object('tipo', 'purchase', 'id', p_id), 'lineas', j.entrada));
  update public.purchases set periodo_anio = p_anio, periodo_mes = p_mes, journal_id = v_journal, updated_at = now() where id = p_id;
  return json_build_object('id', p_id, 'journal_id', v_journal, 'voucher', (select numero from public.journal where id = v_journal));
end $$;

create or replace function public.anular_compra(p_id text, p_motivo text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a public.purchases%rowtype; m record;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para eliminar compras'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  select * into a from public.purchases where id = p_id for update;
  if not found or a.estado = 'ANULADA' then raise exception 'La compra no existe o ya está anulada'; end if;
  for m in select id from public.caja_bancos where origen_compra = p_id and estado = 'REGISTRADO' loop
    perform public._anular_caja_bancos(m.id, p_motivo, false);
  end loop;
  if exists (select 1 from public.caja_bancos_docs d join public.caja_bancos b on b.id = d.movimiento_id where d.purchase_id = p_id and b.estado = 'REGISTRADO') then
    raise exception 'La compra tiene pagos en Libro caja y bancos o Caja chica: anúlelos primero';
  end if;
  if a.journal_id is not null then perform public._revertir_asiento(a.journal_id, p_motivo); end if;
  perform public._compra_almacen(p_id, true);
  perform public._compra_stock_ok(p_id);
  update public.purchases set estado = 'ANULADA', motivo_anulacion = p_motivo, updated_at = now() where id = p_id;
end $$;

-- ---------- Almacén por unidad: las compras nuevas van por su placa (antes, por la O.T.) ----------
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.almacen_unidades(text, date, date)'::regprocedure);
  n := regexp_replace(d, 'select upper\(regexp_replace\(v\.placa.*?union all', $n$-- compras nuevas con placa: los ítems fuera del catálogo; sin ítems, el valor de compra completo
    select upper(regexp_replace(x.pl, '[^A-Za-z0-9]', '', 'g')), x.pl, 0, x.monto, 0, x.f
    from public._compras_placa() x
    where (p_desde is null or x.f >= p_desde) and (p_hasta is null or x.f <= p_hasta)
    union all$n$);
  if n = d then raise exception 'almacen_unidades cambió: no se pudo ajustar'; end if;
  execute n;
  d := pg_get_functiondef('public.almacen_unidad_detalle(text)'::regprocedure);
  n := regexp_replace(d, 'select pu\.fecha_emision, ''COMPRA''.*?= v_pn\s+union all', $n$select x.f, 'COMPRA', x.doc, x.detalle, x.cantidad, x.unidad, x.monto, x.proveedor, x.ot, null
    from public._compras_placa() x where upper(regexp_replace(x.pl, '[^A-Za-z0-9]', '', 'g')) = v_pn
    union all$n$);
  if n = d then raise exception 'almacen_unidad_detalle cambió: no se pudo ajustar'; end if;
  execute n;
end $$;

create or replace function public._compras_placa()
returns table (pl text, f date, doc text, detalle text, cantidad numeric, unidad text, monto numeric, proveedor text, ot text)
language sql stable security definer set search_path = public as $$
  select pu.placa, pu.fecha_emision, pu.doc_tipo || ' ' || pu.serie || '-' || pu.numero, coalesce(i.descripcion, pu.glosa), i.cantidad, i.unidad,
         round(coalesce(i.total, pu.base + pu.no_gravado) * case when pu.moneda = 'USD' then pu.tipo_cambio else 1 end
               * case when t.clase = 'NOTA_CREDITO' then -1 else 1 end, 2),
         s.razon_social, 'O.T. ' || o.numero_ot
  from public.purchases pu
  join public.suppliers s on s.id = pu.supplier_id
  join public.tipos_comprobante t on t.codigo = pu.doc_tipo
  left join public.purchase_items i on i.purchase_id = pu.id
  left join public.orders o on o.id = pu.orden_id
  where pu.estado <> 'ANULADA' and pu.placa is not null and i.part_id is null;
$$;

-- ---------- Permisos ----------
revoke execute on function public._crear_asiento(jsonb), public._revertir_asiento(bigint, text, boolean), public._compra_almacen(text, boolean),
  public._compra_stock_ok(text), public._compras_placa() from public, anon, authenticated;
revoke execute on function public.buscar_terceros(text, text, int), public.buscar_cuentas(int, text, text, int), public.cliente_historial(text),
  public.empleado_cambiar_area(text, text), public.guardar_compra(jsonb), public.registrar_compra(jsonb), public.compra_cambiar_periodo(text, int, int),
  public.anular_compra(text, text), public.anular_asiento(bigint, text) from public, anon;
grant execute on function public.buscar_terceros(text, text, int), public.buscar_cuentas(int, text, text, int), public.cliente_historial(text),
  public.empleado_cambiar_area(text, text), public.guardar_compra(jsonb), public.registrar_compra(jsonb), public.compra_cambiar_periodo(text, int, int),
  public.anular_compra(text, text), public.anular_asiento(bigint, text) to authenticated;
notify pgrst, 'reload schema';

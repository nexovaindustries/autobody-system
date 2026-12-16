-- =====================================================================
-- ERP Autobody · Fase 2 · Proformas AB-OP-F-02, recepción, producción,
-- caja, compras, comprobantes y guardianía. Todo en funciones transaccionales.
-- =====================================================================

-- ---------- Pagadores (aseguradoras, rentings, mineras, empresas) ----------
create table if not exists public.pagadores (
  id text primary key default gen_random_uuid()::text,
  nombre text not null unique,
  tipo text not null check (tipo in ('SEGURO','RENTING','MINERIA','EMPRESA')),
  ruc text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.pagadores (nombre, tipo) values
  ('Pacífico Seguros','SEGURO'), ('Mapfre','SEGURO'), ('Rímac Seguros','SEGURO'), ('La Positiva','SEGURO'), ('Qualitas','SEGURO'),
  ('MB Renting','RENTING'), ('ALD Automotive','RENTING'), ('Arval','RENTING'), ('Novaflat','RENTING'), ('Eurorenting','RENTING'),
  ('Sociedad Minera Cerro Verde','MINERIA'), ('Yura','MINERIA'), ('Perú Rail','MINERIA'), ('Minera San Rafael','MINERIA'),
  ('Minera Ares','MINERIA'), ('Minera Sierra Caraz','MINERIA'), ('Komatsu','MINERIA'),
  ('Dominion','EMPRESA'), ('Transportes Cruz de Lara','EMPRESA'), ('Transportes Arleth','EMPRESA'), ('Iron Horse','EMPRESA')
on conflict (nombre) do nothing;
alter table public.pagadores enable row level security;
create policy personal_lee on public.pagadores for select to authenticated using ((select public.es_personal()));
create policy gerencia_crea on public.pagadores for insert to authenticated with check ((select public.tiene_rol('GERENCIA','VENTAS','CONTABILIDAD')));
create policy gerencia_edita on public.pagadores for update to authenticated using ((select public.tiene_rol('GERENCIA','VENTAS','CONTABILIDAD'))) with check ((select public.tiene_rol('GERENCIA','VENTAS','CONTABILIDAD')));
grant select, insert, update on public.pagadores to authenticated;

-- ---------- Proforma AB-OP-F-02 ----------
alter table public.quotations add column if not exists tipo_cliente text check (tipo_cliente in ('SEGURO','RENTING','MINERIA','PARTICULAR'));
alter table public.quotations add column if not exists severidad text check (severidad in ('LEVE','MEDIO','FUERTE'));
alter table public.quotations add column if not exists empresa_flota text;
alter table public.quotations add column if not exists numero_ot int;
alter table public.quotations add column if not exists contacto text;
alter table public.quotations add column if not exists origen_repuestos text check (origen_repuestos in ('NINGUNO','LIMA','IMPORTACION'));
alter table public.quotations add column if not exists dias_repuestos int;
alter table public.quotations add column if not exists dias_mecanico int;
alter table public.quotations add column if not exists dias_trabajo int;
alter table public.quotations add column if not exists fecha_entrega_estimada date;
alter table public.quotations add column if not exists tarifa_pano numeric(14,2);
alter table public.quotations add column if not exists tarifa_hora numeric(14,2);
alter table public.quotations add column if not exists formato int not null default 2;   -- 3 = AB-OP-F-02 por secciones

alter table public.quotation_items alter column "zonaId" drop not null;
alter table public.quotation_items alter column "zonaLabel" drop not null;
alter table public.quotation_items alter column "subcomponenteId" drop not null;
alter table public.quotation_items alter column "subcomponenteLabel" drop not null;
alter table public.quotation_items alter column "tipoIntervencion" drop not null;
alter table public.quotation_items add column if not exists seccion text check (seccion in ('REPUESTO','PLANCHADO','PINTURA','MECANICA'));
alter table public.quotation_items add column if not exists cantidad numeric(12,3);
alter table public.quotation_items add column if not exists medida text;
alter table public.quotation_items add column if not exists costo_unitario numeric(14,2);
alter table public.quotation_items add column if not exists costo_alternativo numeric(14,2);
alter table public.quotation_items add column if not exists usa_alternativo boolean not null default false;
alter table public.quotation_items add column if not exists panos numeric(5,2) check (panos is null or (panos >= 0.25 and panos * 4 = floor(panos * 4)));
alter table public.quotation_items add column if not exists orden int;

alter table public.orders add column if not exists numero_ot int;

-- ---------- Recepción / ingreso vehicular ----------
alter table public.vehicle_checkins add column if not exists numero_ot int unique;
alter table public.vehicle_checkins add column if not exists tipo_cliente text check (tipo_cliente in ('SEGURO','RENTING','MINERIA','PARTICULAR'));
alter table public.vehicle_checkins add column if not exists aseguradora text;
alter table public.vehicle_checkins add column if not exists empresa_flota text;
alter table public.vehicle_checkins add column if not exists severidad text check (severidad in ('LEVE','MEDIO','FUERTE'));
alter table public.vehicle_checkins add column if not exists tipo_servicio text;
alter table public.vehicle_checkins add column if not exists contacto text;
alter table public.vehicle_checkins add column if not exists fecha_salida timestamptz;
alter table public.vehicle_checkins add column if not exists indicador text not null default 'INGRESO'
  check (indicador in ('INGRESO','INGRESO_GARANTIA','PENDIENTE_PAGO','SALIDA','SALIDA_GARANTIA','PERDIDA','ANULADO'));

-- ---------- Configuración por defecto ----------
insert into public.settings (key, value) values
  ('tarifario', '{"SEGURO":{"moneda":"USD","pano":65,"hora":15},"RENTING":{"moneda":"PEN","pano":300,"hora":50},"MINERIA":{"moneda":"PEN","pano":300,"hora":50},"PARTICULAR":{"moneda":"PEN","pano":300,"hora":50},"tope_panos_liviano":8}'),
  ('severidades', '{"LEVE":{"fotos":20,"dias_evaluacion":1},"MEDIO":{"fotos":35,"dias_evaluacion":1},"FUERTE":{"fotos":70,"dias_evaluacion":2}}'),
  ('tiempos', '{"LIMA":10,"IMPORTACION":75,"IMPORTACION_MIN":30,"IMPORTACION_MAX":120,"MECANICO":5}'),
  ('empresa', '{"razon_social":"AUTOBODY SAC","ruc":"","direccion":"Av. Aviación Km. 6 Interior, Cerro Colorado - Arequipa","telefono":"","email":""}')
on conflict (key) do nothing;

-- ---------- Correlativos: continuar la numeración real ----------
insert into public.contadores (clave, ultimo) values ('OT', 12514), ('CPE-01-F001', 4309), ('CPE-03-B001', 511)
on conflict (clave) do nothing;

-- Ajuste manual el día de arranque: solo hacia adelante (nunca duplica)
create or replace function public.ajustar_correlativo(p_clave text, p_ultimo bigint) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare v_actual bigint;
begin
  if not public.tiene_rol('GERENCIA') then raise exception 'Sin permiso para ajustar correlativos'; end if;
  select ultimo into v_actual from public.contadores where clave = p_clave for update;
  if v_actual is not null and p_ultimo < v_actual then
    raise exception 'El correlativo % ya va en %: solo se puede avanzar', p_clave, v_actual;
  end if;
  insert into public.contadores (clave, ultimo) values (p_clave, p_ultimo)
  on conflict (clave) do update set ultimo = excluded.ultimo, updated_at = now();
  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values ('contadores', p_clave, 'AJUSTE', jsonb_build_object('ultimo', v_actual), jsonb_build_object('ultimo', p_ultimo), (select auth.uid())::text);
  return p_ultimo;
end $$;
grant execute on function public.ajustar_correlativo(text, bigint) to authenticated;

create or replace function public.ver_correlativos() returns table (clave text, ultimo bigint, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select clave, ultimo, updated_at from public.contadores where public.es_personal() order by clave;
$$;
grant execute on function public.ver_correlativos() to authenticated;

-- ---------- Cliente y vehículo (reutilizados por DNI/RUC y placa) ----------
create or replace function public._cliente_vehiculo(c jsonb, v jsonb, out o_cliente text, out o_vehiculo text)
language plpgsql volatile security invoker set search_path = public as $$
begin
  if coalesce(c->>'dni_ruc', '') <> '' then
    select id into o_cliente from public.customers where dni_ruc = c->>'dni_ruc' order by "createdAt" limit 1;
  end if;
  if o_cliente is null then
    o_cliente := gen_random_uuid()::text;
    insert into public.customers (id, nombre, dni_ruc, telefono, email, "updatedAt")
    values (o_cliente, c->>'nombre', nullif(c->>'dni_ruc', ''), coalesce(nullif(c->>'telefono', ''), '-'), nullif(c->>'email', ''), now());
  end if;
  select id into o_vehiculo from public.vehicles where placa = upper(v->>'placa');
  if o_vehiculo is null then
    o_vehiculo := gen_random_uuid()::text;
    insert into public.vehicles (id, placa, marca, modelo, anio, color, kilometraje, tipo, "customerId", "updatedAt")
    values (o_vehiculo, upper(v->>'placa'), coalesce(v->>'marca', ''), coalesce(v->>'modelo', ''), nullif(v->>'anio', '')::int,
            nullif(v->>'color', ''), nullif(v->>'kilometraje', '')::int, coalesce(nullif(v->>'tipo', ''), 'LIVIANO'), o_cliente, now());
  else
    update public.vehicles set
      tipo = coalesce(nullif(v->>'tipo', ''), tipo),
      kilometraje = coalesce(nullif(v->>'kilometraje', '')::int, kilometraje),
      "updatedAt" = now()
    where id = o_vehiculo;
  end if;
end $$;

-- ---------- Proforma (v3 por secciones; sigue aceptando el formato anterior) ----------
create or replace function public.crear_proforma(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_uid text := (select auth.uid())::text;
  cv record;
  v_anio text := to_char(now() at time zone 'America/Lima', 'YYYY');
  v_numero text;
  v_id text := gen_random_uuid()::text;
  v_sub numeric(14,2);
  v_igv numeric(14,2);
  v_horas numeric(14,2);
  v_mecanica boolean;
  v_entrega date;
  v_lineas jsonb;
begin
  if not public.es_personal() then raise exception 'Sin permiso para crear proformas'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then raise exception 'La proforma no tiene ítems'; end if;

  select * into cv from public._cliente_vehiculo(p->'cliente', p->'vehiculo');

  -- Total de cada línea según su sección (calculado en la base)
  select coalesce(jsonb_agg(jsonb_build_object('n', ord, 'i', i, 'total',
    round(case i->>'seccion'
      when 'REPUESTO' then coalesce((i->>'cantidad')::numeric, 1) *
             case when coalesce((i->>'usa_alternativo')::boolean, false) then coalesce((i->>'costo_alternativo')::numeric, 0)
                  else coalesce((i->>'costo_unitario')::numeric, 0) end
      when 'PINTURA' then coalesce((i->>'panos')::numeric, 0) * coalesce((i->>'costo_unitario')::numeric, 0)
      when 'PLANCHADO' then case when coalesce((i->>'horasHombre')::numeric, 0) > 0 and coalesce((i->>'costo_unitario')::numeric, 0) > 0
                                 then (i->>'horasHombre')::numeric * (i->>'costo_unitario')::numeric
                                 else coalesce((i->>'costoManoObra')::numeric, 0) end
      when 'MECANICA' then case when coalesce((i->>'horasHombre')::numeric, 0) > 0 and coalesce((i->>'costo_unitario')::numeric, 0) > 0
                                 then (i->>'horasHombre')::numeric * (i->>'costo_unitario')::numeric
                                 else coalesce((i->>'costoManoObra')::numeric, 0) end
      else coalesce((i->>'costoManoObra')::numeric, 0) + coalesce((i->>'costoMateriales')::numeric, 0)
    end, 2)) order by ord), '[]'::jsonb)
    into v_lineas
  from jsonb_array_elements(p->'items') with ordinality as x(i, ord);

  select coalesce(sum((l->>'total')::numeric), 0), coalesce(sum(coalesce((l->'i'->>'horasHombre')::numeric, 0)), 0),
         bool_or(l->'i'->>'seccion' = 'MECANICA')
    into v_sub, v_horas, v_mecanica from jsonb_array_elements(v_lineas) l;
  v_igv := round(v_sub * 0.18, 2);

  -- Fecha aproximada de entrega: repuestos + días de trabajo (+ mecánico si hay mecánica)
  v_entrega := (now() at time zone 'America/Lima')::date
    + coalesce((p->>'dias_repuestos')::int, 0)
    + coalesce((p->>'dias_trabajo')::int, (p->>'tiempoEstimadoDias')::int, 0)
    + case when coalesce(v_mecanica, false) then coalesce((p->>'dias_mecanico')::int, 0) else 0 end;

  v_numero := 'COT-' || v_anio || '-' || lpad(public.siguiente_correlativo('COT-' || v_anio)::text, 4, '0');

  insert into public.quotations (id, numero, "clienteId", "vehiculoId", aseguradora, "numeroSiniestro", "tiempoEstimadoDias",
    notas, "validezDias", subtotal, igv, total, aprobada, "createdById", "updatedAt", "valorHora", "totalHoras", moneda, "tipoCambio",
    tipo_cliente, severidad, empresa_flota, numero_ot, contacto, origen_repuestos, dias_repuestos, dias_mecanico, dias_trabajo,
    fecha_entrega_estimada, tarifa_pano, tarifa_hora, formato)
  values (v_id, v_numero, cv.o_cliente, cv.o_vehiculo, coalesce(nullif(p->>'aseguradora', ''), 'Particular'), nullif(p->>'numeroSiniestro', ''),
    coalesce((p->>'dias_trabajo')::int, (p->>'tiempoEstimadoDias')::int, 5), nullif(p->>'notas', ''), coalesce((p->>'validezDias')::int, 15),
    v_sub, v_igv, v_sub + v_igv, false, v_uid, now(), nullif((p->>'valorHora')::numeric, 0), v_horas,
    case when p->>'moneda' = 'USD' then 'USD' else 'PEN' end, nullif((p->>'tipoCambio')::numeric, 0),
    nullif(p->>'tipo_cliente', ''), nullif(p->>'severidad', ''), nullif(p->>'empresa_flota', ''), nullif(p->>'numero_ot', '')::int,
    nullif(p->>'contacto', ''), nullif(p->>'origen_repuestos', ''), nullif(p->>'dias_repuestos', '')::int,
    nullif(p->>'dias_mecanico', '')::int, nullif(p->>'dias_trabajo', '')::int, v_entrega,
    nullif((p->>'tarifa_pano')::numeric, 0), nullif((p->>'tarifa_hora')::numeric, 0),
    case when exists (select 1 from jsonb_array_elements(v_lineas) l where l->'i' ? 'seccion') then 3 else 2 end);

  insert into public.quotation_items (id, "cotizacionId", "zonaId", "zonaLabel", "subcomponenteId", "subcomponenteLabel",
    "tipoIntervencion", descripcion, "costoManoObra", "costoMateriales", subtotal, "horasHombre", "nivelDanio",
    seccion, cantidad, medida, costo_unitario, costo_alternativo, usa_alternativo, panos, orden)
  select gen_random_uuid()::text, v_id, nullif(l->'i'->>'zonaId', ''), nullif(l->'i'->>'zonaLabel', ''), nullif(l->'i'->>'subcomponenteId', ''),
    nullif(l->'i'->>'subcomponenteLabel', ''), nullif(l->'i'->>'tipoIntervencion', '')::"InterventionType", nullif(l->'i'->>'descripcion', ''),
    case when l->'i'->>'seccion' = 'REPUESTO' then 0 when l->'i' ? 'seccion' then (l->>'total')::numeric else round(coalesce((l->'i'->>'costoManoObra')::numeric, 0), 2) end,
    case when l->'i'->>'seccion' = 'REPUESTO' then (l->>'total')::numeric when l->'i' ? 'seccion' then 0 else round(coalesce((l->'i'->>'costoMateriales')::numeric, 0), 2) end,
    (l->>'total')::numeric, coalesce((l->'i'->>'horasHombre')::numeric, 0), nullif(l->'i'->>'nivelDanio', ''),
    nullif(l->'i'->>'seccion', ''), nullif(l->'i'->>'cantidad', '')::numeric, nullif(l->'i'->>'medida', ''), nullif(l->'i'->>'costo_unitario', '')::numeric,
    nullif(l->'i'->>'costo_alternativo', '')::numeric, coalesce((l->'i'->>'usa_alternativo')::boolean, false), nullif(l->'i'->>'panos', '')::numeric, (l->>'n')::int
  from jsonb_array_elements(v_lineas) l;

  -- Si viene de un ingreso (check-in), se enlaza
  if nullif(p->>'checkin_id', '') is not null then
    update public.vehicle_checkins set cotizacion_id = v_id where id = p->>'checkin_id';
  end if;

  return json_build_object('id', v_id, 'numero', v_numero, 'numero_ot', nullif(p->>'numero_ot', '')::int,
                           'clienteId', cv.o_cliente, 'vehiculoId', cv.o_vehiculo);
end $$;

-- ---------- Aprobar proforma = orden (con su número de O.T.) ----------
create or replace function public.aprobar_proforma(p_cotizacion_id text, p_tecnico_id text default null,
  p_notas text default null, p_fecha_estimada timestamptz default null) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  q public.quotations%rowtype;
  v_codigo text;
  v_orden text := gen_random_uuid()::text;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_ot int;
begin
  if not public.es_personal() then raise exception 'Sin permiso para aprobar proformas'; end if;
  select * into q from public.quotations where id = p_cotizacion_id for update;
  if not found then raise exception 'Proforma no encontrada'; end if;
  if exists (select 1 from public.orders where "cotizacionId" = p_cotizacion_id) then
    raise exception 'Ya existe una orden para esta proforma';
  end if;

  v_ot := coalesce(q.numero_ot, public.siguiente_correlativo('OT')::int);
  if q.numero_ot is null then
    update public.quotations set numero_ot = v_ot where id = q.id;
  end if;

  loop
    select string_agg(substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1), '')
      into v_codigo from generate_series(1, 6);
    exit when not exists (select 1 from public.orders where "codigoSeguimiento" = v_codigo);
  end loop;

  insert into public.orders (id, "codigoSeguimiento", "cotizacionId", "clienteId", "vehiculoId", "tecnicoId", status,
    notas, "fechaEstimadaEntrega", "updatedAt", numero_ot)
  values (v_orden, v_codigo, q.id, q."clienteId", q."vehiculoId", nullif(p_tecnico_id, ''), 'RECIBIDO',
    nullif(p_notas, ''), coalesce(p_fecha_estimada, q.fecha_entrega_estimada::timestamptz), now(), v_ot);

  insert into public.order_status_logs (id, "orderId", status, mensaje, "userId")
  values (gen_random_uuid()::text, v_orden, 'RECIBIDO', 'Vehículo recibido en taller', (select auth.uid())::text);

  update public.quotations set aprobada = true, "updatedAt" = now() where id = q.id;
  update public.vehicle_checkins set orden_id = v_orden where cotizacion_id = q.id and orden_id is null;

  return json_build_object('id', v_orden, 'codigoSeguimiento', v_codigo, 'numero_ot', v_ot);
end $$;

-- ---------- Recepción (AB-OP-F-01): asigna O.T. y guarda inventario en una transacción ----------
create or replace function public.registrar_checkin(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  cv record;
  v_id text := gen_random_uuid()::text;
  v_ot int;
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para registrar ingresos'; end if;
  if coalesce(p->'vehiculo'->>'placa', '') = '' then raise exception 'Falta la placa'; end if;
  select * into cv from public._cliente_vehiculo(p->'cliente', p->'vehiculo');
  v_ot := public.siguiente_correlativo('OT')::int;

  insert into public.vehicle_checkins (id, vehiculo_id, cliente_id, fecha, kilometraje, combustible, autoriza_traslado, danios,
    observaciones, firma_recepcionista_path, firma_cliente_path, created_by, numero_ot, tipo_cliente, aseguradora, empresa_flota,
    severidad, tipo_servicio, contacto)
  values (v_id, cv.o_vehiculo, cv.o_cliente, coalesce((p->>'fecha')::timestamptz, now()), nullif(p->'vehiculo'->>'kilometraje', '')::int,
    nullif(p->>'combustible', ''), coalesce((p->>'autoriza_traslado')::boolean, false), coalesce(p->'danios', '[]'::jsonb),
    nullif(p->>'observaciones', ''), nullif(p->>'firma_recepcionista_path', ''), nullif(p->>'firma_cliente_path', ''),
    (select auth.uid())::text, v_ot, nullif(p->>'tipo_cliente', ''), nullif(p->>'aseguradora', ''), nullif(p->>'empresa_flota', ''),
    nullif(p->>'severidad', ''), nullif(p->>'tipo_servicio', ''), nullif(p->>'contacto', ''));

  insert into public.checkin_items (checkin_id, grupo, item, presente, cantidad, nota)
  select v_id, x->>'grupo', x->>'item', (x->>'presente')::boolean, nullif(x->>'cantidad', '')::int, nullif(x->>'nota', '')
  from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x;

  return json_build_object('id', v_id, 'numero_ot', v_ot, 'clienteId', cv.o_cliente, 'vehiculoId', cv.o_vehiculo);
end $$;

create or replace function public.marcar_salida(p_checkin_id text, p_indicador text default 'SALIDA') returns void
language plpgsql volatile security invoker set search_path = public as $$
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso'; end if;
  update public.vehicle_checkins
     set indicador = p_indicador,
         fecha_salida = case when p_indicador in ('SALIDA','SALIDA_GARANTIA','PERDIDA') then coalesce(fecha_salida, now()) else fecha_salida end
   where id = p_checkin_id;
  if not found then raise exception 'Ingreso no encontrado'; end if;
end $$;

-- ---------- Producción: etapas con fecha y responsable ----------
create or replace function public.mover_etapa(p_orden_id text, p_etapa text, p_accion text, p_responsable_id text default null,
  p_nota text default null) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_stage public.order_stages%rowtype;
  v_status text;
begin
  if not public.tiene_rol('TECNICO', 'RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para mover etapas'; end if;

  if p_accion = 'INICIAR' then
    update public.order_stages set estado = 'TERMINADA', fin = coalesce(fin, now())
     where orden_id = p_orden_id and estado = 'EN_CURSO';
    insert into public.order_stages (orden_id, etapa, inicio, responsable_id, estado, nota, created_by)
    values (p_orden_id, p_etapa, now(), nullif(p_responsable_id, ''), 'EN_CURSO', nullif(p_nota, ''), (select auth.uid())::text)
    returning * into v_stage;
    v_status := case p_etapa when 'PLANCHADO' then 'EN_PLANCHADO' when 'PINTURA' then 'EN_PINTURA'
                     when 'CONTROL_CALIDAD' then 'EN_CONTROL_CALIDAD' else 'EN_PRODUCCION' end;
  elsif p_accion in ('TERMINAR', 'RECHAZAR') then
    update public.order_stages set estado = case when p_accion = 'RECHAZAR' then 'RECHAZADA' else 'TERMINADA' end,
           fin = now(), nota = coalesce(nullif(p_nota, ''), nota)
     where orden_id = p_orden_id and etapa = p_etapa and estado = 'EN_CURSO'
    returning * into v_stage;
    if not found then raise exception 'La etapa % no está en curso', p_etapa; end if;
    if p_accion = 'RECHAZAR' then
      -- Control de calidad rechaza: vuelve a reproceso
      insert into public.order_stages (orden_id, etapa, estado, nota, created_by)
      values (p_orden_id, 'REPROCESO', 'PENDIENTE', 'Rechazado en ' || p_etapa || coalesce(': ' || nullif(p_nota, ''), ''), (select auth.uid())::text);
      v_status := 'EN_PRODUCCION';
    elsif p_etapa = 'LAVADO' then
      v_status := 'LISTO';
    end if;
  else
    raise exception 'Acción % no válida', p_accion;
  end if;

  if v_status is not null then
    perform public.cambiar_estado_orden(p_orden_id, v_status,
      case when v_status = 'LISTO' then 'Vehículo listo para entrega' else null end, null, false);
  end if;
  return json_build_object('id', v_stage.id, 'etapa', v_stage.etapa, 'estado', v_stage.estado);
end $$;

-- ---------- Caja: cobro con su asiento ----------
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
    'cuenta_caja', case when v_medio = 'EFECTIVO' then '1011' else '1041' end,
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

create or replace function public.anular_cobro(p_id text, p_motivo text) returns void
language plpgsql volatile security invoker set search_path = public as $$
declare v_journal bigint;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad anula cobros'; end if;
  select journal_id into v_journal from public.payments where id = p_id and estado = 'REGISTRADO' for update;
  if not found then raise exception 'Cobro no encontrado o ya anulado'; end if;
  if v_journal is not null then perform public.anular_asiento(v_journal, p_motivo); end if;
  update public.payments set estado = 'ANULADO' where id = p_id;
  update public.cash_movements set estado = 'ANULADO' where payment_id = p_id;
end $$;

-- ---------- Compras: factura de proveedor + inventario + asiento ----------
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

-- ---------- Comprobantes electrónicos (numeración segura + asiento; envío a SUNAT en cola) ----------
create or replace function public.emitir_comprobante(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_tipo text := p->>'tipo';
  v_serie text;
  v_num int;
  v_id text := gen_random_uuid()::text;
  v_journal bigint;
  v_doc text := regexp_replace(coalesce(p->>'receptor_doc', ''), '\s', '', 'g');
  v_ref public.invoices%rowtype;
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS') then raise exception 'Sin permiso para emitir comprobantes'; end if;
  if v_tipo not in ('01', '03', '07') then raise exception 'Tipo de comprobante % no soportado', v_tipo; end if;
  if v_tipo = '01' and v_doc !~ '^(10|15|17|20)[0-9]{9}$' then raise exception 'La factura requiere un RUC válido del cliente'; end if;
  if coalesce((p->>'base')::numeric, 0) + coalesce((p->>'igv')::numeric, 0) <> coalesce((p->>'total')::numeric, -1) then
    raise exception 'Base + IGV no coincide con el total';
  end if;
  if v_tipo = '07' then
    select * into v_ref from public.invoices where id = p->>'referencia_id';
    if not found or v_ref.tipo not in ('01', '03') then raise exception 'La nota de crédito debe referir a una factura o boleta emitida'; end if;
    if coalesce(nullif(p->>'motivo', ''), '') = '' then raise exception 'Indique el motivo de la nota de crédito'; end if;
  end if;

  v_serie := coalesce(nullif(p->>'serie', ''), case v_tipo when '01' then 'F001' when '03' then 'B001'
                                                 else case when v_ref.tipo = '01' then 'FC01' else 'BC01' end end);
  v_num := public.siguiente_correlativo('CPE-' || v_tipo || '-' || v_serie)::int;

  v_journal := public.registrar_operacion(case when v_tipo = '07' then 'nota_credito_venta' else 'venta' end,
    jsonb_build_object('fecha', coalesce(p->>'fecha_emision', to_char(now() at time zone 'America/Lima', 'YYYY-MM-DD')),
      'glosa', case when v_tipo = '07' then 'NC ' else 'Venta ' end || v_serie || '-' || v_num || ' ' || (p->>'receptor_nombre'),
      'moneda', coalesce(nullif(p->>'moneda', ''), 'PEN'), 'tipo_cambio', p->>'tipo_cambio',
      'tercero', jsonb_build_object('doc', v_doc, 'nombre', p->>'receptor_nombre'),
      'documento', jsonb_build_object('tipo', v_tipo, 'serie', v_serie, 'numero', v_num::text),
      'importes', jsonb_build_object('base', p->>'base', 'igv', p->>'igv', 'total', p->>'total'),
      'origen', jsonb_build_object('tipo', 'invoice', 'id', v_id)));

  insert into public.invoices (id, tipo, serie, numero, fecha_emision, cliente_id, receptor_doc, receptor_nombre, moneda, tipo_cambio,
    base, igv, total, cotizacion_id, orden_id, referencia_id, motivo, journal_id, created_by)
  values (v_id, v_tipo, v_serie, v_num, coalesce((p->>'fecha_emision')::date, (now() at time zone 'America/Lima')::date),
    nullif(p->>'cliente_id', ''), v_doc, p->>'receptor_nombre', coalesce(nullif(p->>'moneda', ''), 'PEN'), nullif(p->>'tipo_cambio', '')::numeric,
    (p->>'base')::numeric, (p->>'igv')::numeric, (p->>'total')::numeric, nullif(p->>'cotizacion_id', ''), nullif(p->>'orden_id', ''),
    nullif(p->>'referencia_id', ''), nullif(p->>'motivo', ''), v_journal, (select auth.uid())::text);

  return json_build_object('id', v_id, 'serie', v_serie, 'numero', v_num, 'journal_id', v_journal);
end $$;

-- ---------- Guardianía / pérdida total ----------
create or replace function public.liquidar_guardiania(p_id text, p_fecha_retiro timestamptz default now()) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare g public.storage_charges%rowtype; v_dias int; v_monto numeric(14,2);
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  select * into g from public.storage_charges where id = p_id and estado = 'ABIERTO' for update;
  if not found then raise exception 'Guardianía no encontrada o ya liquidada'; end if;
  v_dias := greatest(0, ceil(extract(epoch from (p_fecha_retiro - g.fecha_inicio)) / 86400.0 - g.horas_gracia / 24.0)::int);
  v_monto := round(v_dias * g.tarifa_dia, 2);
  update public.storage_charges set fecha_retiro = p_fecha_retiro, dias_cobrados = v_dias, monto = v_monto, estado = 'LIQUIDADO'
   where id = p_id;
  return json_build_object('dias', v_dias, 'monto', v_monto, 'moneda', g.moneda);
end $$;

-- ---------- Permisos para ventas/notas de crédito: Contabilidad o Ventas ----------
create or replace function public.puede_operar(p_operacion text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_operacion = 'cobro' then public.tiene_rol('CONTABILIDAD', 'RECEPCIONISTA', 'VENTAS')
    when p_operacion in ('venta', 'nota_credito_venta') then public.tiene_rol('CONTABILIDAD', 'VENTAS')
    else public.tiene_rol('CONTABILIDAD') end;
$$;

do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.registrar_operacion(text,jsonb)'::regprocedure) into d;
  n := replace(d, E'  if p_operacion in (''cobro'') then
    if not public.tiene_rol(''CONTABILIDAD'', ''RECEPCIONISTA'', ''VENTAS'') then raise exception ''Sin permiso para registrar cobros''; end if;
  elsif not public.tiene_rol(''CONTABILIDAD'') then
    raise exception ''Sin permiso para registrar operaciones contables'';
  end if;',
                  E'  if not public.puede_operar(p_operacion) then
    raise exception ''Sin permiso para registrar operaciones contables'';
  end if;');
  if n = d then raise exception 'No se encontró el bloque de permisos en registrar_operacion'; end if;
  execute n;
end $do$;

grant execute on function public.crear_proforma(jsonb), public.aprobar_proforma(text, text, text, timestamptz),
  public.registrar_checkin(jsonb), public.marcar_salida(text, text), public.mover_etapa(text, text, text, text, text),
  public.registrar_cobro(jsonb), public.anular_cobro(text, text), public.registrar_compra(jsonb), public.emitir_comprobante(jsonb),
  public.liquidar_guardiania(text, timestamptz), public.puede_operar(text) to authenticated;

notify pgrst, 'reload schema';

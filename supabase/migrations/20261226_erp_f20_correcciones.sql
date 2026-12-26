-- =====================================================================
-- Autobody ERP · F20: corregir ingresos, proformas y órdenes ya creados
-- Las tres funciones corren como dueño (security definer) porque reemplazan líneas, algo que ningún rol puede hacer
-- directo sobre las tablas. Cada una revisa el rol, que nadie más haya cambiado el registro mientras se corregía,
-- y deja en auditoria cómo estaba antes, cómo quedó y el motivo.
-- =====================================================================
alter table public.vehicle_checkins add column if not exists editado_at timestamptz, add column if not exists editado_por text;
alter table public.quotations add column if not exists editado_at timestamptz, add column if not exists editado_por text;
alter table public.orders add column if not exists editado_at timestamptz, add column if not exists editado_por text;

-- ---------- Proforma: mismo cálculo para crear y para corregir ----------
CREATE OR REPLACE FUNCTION public._guardar_proforma(p jsonb, p_id text)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_uid text := (select auth.uid())::text;
  cv record;
  v_anio text := to_char(now() at time zone 'America/Lima', 'YYYY');
  v_numero text;
  v_id text := coalesce(p_id, gen_random_uuid()::text);
  q public.quotations%rowtype;
  v_sub numeric(14,2);
  v_igv numeric(14,2);
  v_horas numeric(14,2);
  v_mecanica boolean;
  v_entrega date;
  v_lineas jsonb;
  v_desc_pct numeric := 0;
  v_desc numeric(14,2) := 0;
begin
  if not public.es_personal() then raise exception 'Sin permiso para crear proformas'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then raise exception 'La proforma no tiene ítems'; end if;

  if p_id is null then
    p := public._proforma_mantenimiento(p);
    select * into cv from public._cliente_vehiculo(p->'cliente', p->'vehiculo');
  else
    -- Corregir solo entra por editar_proforma(), que revisa permisos, comprobantes y pagos
    if current_user in ('authenticated', 'anon') then raise exception 'Sin permiso'; end if;
    select * into strict q from public.quotations where id = p_id;
    select q."clienteId" o_cliente, q."vehiculoId" o_vehiculo into cv;
    p := p || jsonb_build_object('items', (select jsonb_agg(case when coalesce(q.origen_proforma_id, q.origen_anterior) is null then i - 'ref' - 'km' - 'adicional' else i - 'ref' - 'km' end order by ord)
      from jsonb_array_elements(p->'items') with ordinality x(i, ord)));
    if exists (select 1 from jsonb_array_elements(p->'items') i where least(coalesce((i->>'costo_unitario')::numeric, 0), coalesce((i->>'costo_alternativo')::numeric, 0),
         coalesce((i->>'costoManoObra')::numeric, 0), coalesce((i->>'cantidad')::numeric, 0), coalesce((i->>'panos')::numeric, 0), coalesce((i->>'horasHombre')::numeric, 0)) < 0) then
      raise exception 'Los precios y cantidades no pueden ser negativos';
    end if;
  end if;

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
  v_desc_pct := least(greatest(coalesce(nullif(p->>'descuento_pct', '')::numeric, 0), 0), 30);
  v_desc := round(v_sub * v_desc_pct / 100, 2);
  v_igv := round((v_sub - v_desc) * 0.18, 2);

  -- Al corregir, la entrega se sigue contando desde el día en que se hizo la proforma
  v_entrega := (coalesce(q."createdAt" at time zone 'UTC', now()) at time zone 'America/Lima')::date
    + coalesce((p->>'dias_repuestos')::int, 0)
    + coalesce((p->>'dias_trabajo')::int, (p->>'tiempoEstimadoDias')::int, 0)
    + case when coalesce(v_mecanica, false) then coalesce((p->>'dias_mecanico')::int, 0) else 0 end;

  if p_id is null then
  v_numero := 'COT-' || v_anio || '-' || lpad(public.siguiente_correlativo('COT-' || v_anio)::text, 4, '0');

  insert into public.quotations (id, numero, "clienteId", "vehiculoId", aseguradora, "numeroSiniestro", "tiempoEstimadoDias",
    notas, "validezDias", subtotal, igv, total, aprobada, "createdById", "updatedAt", "valorHora", "totalHoras", moneda, "tipoCambio",
    tipo_cliente, severidad, empresa_flota, numero_ot, contacto, origen_repuestos, dias_repuestos, dias_mecanico, dias_trabajo,
    fecha_entrega_estimada, tarifa_pano, tarifa_hora, formato, tipo_pintura, descuento_pct, descuento, tipo_servicio, origen_proforma_id, origen_anterior)
  values (v_id, v_numero, cv.o_cliente, cv.o_vehiculo, coalesce(nullif(p->>'aseguradora', ''), 'Particular'), nullif(p->>'numeroSiniestro', ''),
    coalesce((p->>'dias_trabajo')::int, (p->>'tiempoEstimadoDias')::int, 5), nullif(p->>'notas', ''), coalesce((p->>'validezDias')::int, 15),
    v_sub - v_desc, v_igv, v_sub - v_desc + v_igv, false, v_uid, now(), nullif((p->>'valorHora')::numeric, 0), v_horas,
    case when p->>'moneda' = 'USD' then 'USD' else 'PEN' end, nullif((p->>'tipoCambio')::numeric, 0),
    nullif(p->>'tipo_cliente', ''), nullif(p->>'severidad', ''), nullif(p->>'empresa_flota', ''), nullif(p->>'numero_ot', '')::int,
    nullif(p->>'contacto', ''), nullif(p->>'origen_repuestos', ''), nullif(p->>'dias_repuestos', '')::int,
    nullif(p->>'dias_mecanico', '')::int, nullif(p->>'dias_trabajo', '')::int, v_entrega,
    nullif((p->>'tarifa_pano')::numeric, 0), nullif((p->>'tarifa_hora')::numeric, 0),
    case when exists (select 1 from jsonb_array_elements(v_lineas) l where l->'i' ? 'seccion') then 3 else 2 end, case when p->>'tipo_pintura' in ('METALICO', 'TRICAPA') then p->>'tipo_pintura' else 'SOLIDO' end, v_desc_pct, v_desc,
    case when p->>'tipo_servicio' = 'MANTENIMIENTO' then 'MANTENIMIENTO' end, nullif(p->>'origen_proforma_id', ''), nullif(p->>'origen_anterior', ''));

  else
  v_numero := q.numero;
  update public.quotations set aseguradora = coalesce(nullif(p->>'aseguradora', ''), 'Particular'), "numeroSiniestro" = nullif(p->>'numeroSiniestro', ''),
    "tiempoEstimadoDias" = coalesce((p->>'dias_trabajo')::int, 5), notas = nullif(p->>'notas', ''), "validezDias" = coalesce((p->>'validezDias')::int, 15),
    subtotal = v_sub - v_desc, igv = v_igv, total = v_sub - v_desc + v_igv, "updatedAt" = now(), "valorHora" = nullif((p->>'valorHora')::numeric, 0), "totalHoras" = v_horas,
    moneda = case when p->>'moneda' = 'USD' then 'USD' else 'PEN' end, "tipoCambio" = nullif((p->>'tipoCambio')::numeric, 0),
    tipo_cliente = nullif(p->>'tipo_cliente', ''), severidad = nullif(p->>'severidad', ''), empresa_flota = nullif(p->>'empresa_flota', ''), contacto = nullif(p->>'contacto', ''),
    origen_repuestos = nullif(p->>'origen_repuestos', ''), dias_repuestos = nullif(p->>'dias_repuestos', '')::int, dias_mecanico = nullif(p->>'dias_mecanico', '')::int,
    dias_trabajo = nullif(p->>'dias_trabajo', '')::int, fecha_entrega_estimada = v_entrega, tarifa_pano = nullif((p->>'tarifa_pano')::numeric, 0),
    tarifa_hora = nullif((p->>'tarifa_hora')::numeric, 0), formato = 3, tipo_pintura = case when p->>'tipo_pintura' in ('METALICO', 'TRICAPA') then p->>'tipo_pintura' else 'SOLIDO' end,
    descuento_pct = v_desc_pct, descuento = v_desc, tipo_servicio = case when p->>'tipo_servicio' = 'MANTENIMIENTO' then 'MANTENIMIENTO' end
  where id = p_id;
  delete from public.quotation_items where "cotizacionId" = p_id;
  end if;

  insert into public.quotation_items (id, "cotizacionId", "zonaId", "zonaLabel", "subcomponenteId", "subcomponenteLabel",
    "tipoIntervencion", descripcion, "costoManoObra", "costoMateriales", subtotal, "horasHombre", "nivelDanio",
    seccion, cantidad, medida, costo_unitario, costo_alternativo, usa_alternativo, panos, orden, adicional)
  select gen_random_uuid()::text, v_id, nullif(l->'i'->>'zonaId', ''), nullif(l->'i'->>'zonaLabel', ''), nullif(l->'i'->>'subcomponenteId', ''),
    nullif(l->'i'->>'subcomponenteLabel', ''), nullif(l->'i'->>'tipoIntervencion', '')::"InterventionType", nullif(l->'i'->>'descripcion', ''),
    case when l->'i'->>'seccion' = 'REPUESTO' then 0 when l->'i' ? 'seccion' then (l->>'total')::numeric else round(coalesce((l->'i'->>'costoManoObra')::numeric, 0), 2) end,
    case when l->'i'->>'seccion' = 'REPUESTO' then (l->>'total')::numeric when l->'i' ? 'seccion' then 0 else round(coalesce((l->'i'->>'costoMateriales')::numeric, 0), 2) end,
    (l->>'total')::numeric, coalesce((l->'i'->>'horasHombre')::numeric, 0), nullif(l->'i'->>'nivelDanio', ''),
    nullif(l->'i'->>'seccion', ''), nullif(l->'i'->>'cantidad', '')::numeric, nullif(l->'i'->>'medida', ''), nullif(l->'i'->>'costo_unitario', '')::numeric,
    nullif(l->'i'->>'costo_alternativo', '')::numeric, coalesce((l->'i'->>'usa_alternativo')::boolean, false), nullif(l->'i'->>'panos', '')::numeric, (l->>'n')::int, coalesce((l->'i'->>'adicional')::boolean, false)
  from jsonb_array_elements(v_lineas) l;

  if p_id is null and nullif(p->>'checkin_id', '') is not null then
    update public.vehicle_checkins set cotizacion_id = v_id where id = p->>'checkin_id';
  end if;

  return json_build_object('id', v_id, 'numero', v_numero, 'numero_ot', coalesce(q.numero_ot, nullif(p->>'numero_ot', '')::int),
                           'clienteId', cv.o_cliente, 'vehiculoId', cv.o_vehiculo);
end $function$;

create or replace function public.crear_proforma(p jsonb)
returns json language sql volatile security invoker set search_path = public as $$ select public._guardar_proforma(p, null) $$;
revoke execute on function public._guardar_proforma(jsonb, text) from public, anon;
grant execute on function public._guardar_proforma(jsonb, text) to authenticated;

-- ---------- Comunes ----------
create or replace function public._placa(t text) returns text language sql immutable set search_path = public as
$$ select upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g')) $$;

create or replace function public._revisar_edicion(p_editado timestamptz, p_visto text, p_orden text)
returns void language plpgsql stable set search_path = public as $$
declare v_status text;
begin
  -- p_visto: marca de la última corrección que tenía en pantalla quien está corrigiendo
  if coalesce(date_trunc('milliseconds', p_editado), 'epoch') <> coalesce(date_trunc('milliseconds', nullif(p_visto, '')::timestamptz), 'epoch') then
    raise exception 'CONFLICTO: otra persona corrigió este registro mientras lo editabas. Vuelve a abrirlo para ver lo último';
  end if;
  select status::text into v_status from public.orders where id = p_orden;
  if v_status in ('ENTREGADO', 'ANULADO', 'PERDIDA_TOTAL') and not public.es_admin() then
    raise exception 'La orden ya está cerrada (%): solo un administrador puede corregirla', lower(replace(v_status, '_', ' '));
  end if;
end $$;

-- Corrige cliente y vehículo del ingreso, su proforma y su orden a la vez. Si el DNI o la placa nuevos ya existen,
-- se enlaza a ese registro sin tocarlo; si el actual se usa en otros trabajos y cambia de persona o de placa, se crea uno aparte.
create or replace function public._corregir_cliente_vehiculo(p_ck text, p_cot text, p_ord text, c jsonb, v jsonb)
returns text[] language plpgsql volatile set search_path = public as $$
declare
  k public.customers%rowtype; w public.vehicles%rowtype; o record;
  v_cli text; v_veh text; v_doc text := nullif(trim(c->>'dni_ruc'), ''); v_nombre text := nullif(trim(c->>'nombre'), '');
  v_placa text := nullif(upper(trim(v->>'placa')), ''); v_usado boolean; v_inicio timestamp; v_avisos text[] := '{}';
begin
  select cliente_id, vehiculo_id into v_cli, v_veh from public.vehicle_checkins where id = p_ck;
  if p_cot is not null then select "clienteId", "vehiculoId" into v_cli, v_veh from public.quotations where id = p_cot; end if;
  if p_ord is not null then select "clienteId", "vehiculoId" into v_cli, v_veh from public.orders where id = p_ord; end if;
  -- Lo que ya existía antes de este trabajo no se convierte en otra persona ni en otra placa
  select min(t) - interval '1 minute' into v_inicio from (select created_at at time zone 'UTC' t from public.vehicle_checkins where id = p_ck
    union all select "createdAt" from public.quotations where id = p_cot union all select "createdAt" from public.orders where id = p_ord) z;
  if v_nombre is null then raise exception 'Falta el nombre del cliente'; end if;
  if public._placa(v_placa) = '' then raise exception 'Falta la placa'; end if;

  select * into k from public.customers where id = v_cli for update;
  select x.id, x.nombre into o from public.customers x where v_doc is not null and x.dni_ruc = v_doc and x.id is distinct from k.id order by x."createdAt" limit 1;
  if o.id is not null and v_doc is distinct from k.dni_ruc then
    v_cli := o.id;
    if upper(o.nombre) <> upper(v_nombre) then v_avisos := v_avisos || format('El DNI/RUC %s ya estaba registrado como %s: se usó ese cliente', v_doc, o.nombre); end if;
  else
    v_usado := k."createdAt" < v_inicio or exists (select 1 from public.vehicle_checkins x where x.cliente_id = k.id and x.id is distinct from p_ck)
      or exists (select 1 from public.quotations x where x."clienteId" = k.id and x.id is distinct from p_cot)
      or exists (select 1 from public.orders x where x."clienteId" = k.id and x.id is distinct from p_ord)
      or exists (select 1 from public.payments x where x.cliente_id = k.id) or exists (select 1 from public.invoices x where x.cliente_id = k.id);
    if k.id is null or (v_usado and k.dni_ruc is not null and v_doc is distinct from k.dni_ruc and upper(v_nombre) <> upper(k.nombre)) then
      v_cli := gen_random_uuid()::text;
      insert into public.customers (id, nombre, dni_ruc, telefono, email, "updatedAt")
      values (v_cli, v_nombre, v_doc, coalesce(nullif(trim(c->>'telefono'), ''), '-'), nullif(trim(c->>'email'), ''), now());
    else
      update public.customers set nombre = v_nombre, dni_ruc = v_doc, telefono = coalesce(nullif(trim(c->>'telefono'), ''), '-'),
        email = nullif(trim(c->>'email'), ''), "updatedAt" = now() where id = k.id;
    end if;
  end if;

  select * into w from public.vehicles where id = v_veh for update;
  select x.id, x.placa, x.marca, x.modelo into o from public.vehicles x
    where public._placa(x.placa) = public._placa(v_placa) and x.id is distinct from w.id order by (x.placa = v_placa) desc, x."createdAt" limit 1;
  if o.id is not null and public._placa(w.placa) is distinct from public._placa(v_placa) then
    v_veh := o.id;
    v_avisos := v_avisos || format('La placa %s ya estaba registrada (%s %s): se usó ese vehículo', o.placa, o.marca, o.modelo);
    update public.vehicles set kilometraje = coalesce(nullif(v->>'kilometraje', '')::int, kilometraje), "updatedAt" = now() where id = v_veh;
  else
    v_usado := w."createdAt" < v_inicio or exists (select 1 from public.vehicle_checkins x where x.vehiculo_id = w.id and x.id is distinct from p_ck)
      or exists (select 1 from public.quotations x where x."vehiculoId" = w.id and x.id is distinct from p_cot)
      or exists (select 1 from public.orders x where x."vehiculoId" = w.id and x.id is distinct from p_ord);
    if w.id is null or (v_usado and public._placa(w.placa) <> public._placa(v_placa)) then
      v_veh := gen_random_uuid()::text;
      insert into public.vehicles (id, placa, marca, modelo, anio, color, kilometraje, tipo, "customerId", "updatedAt")
      values (v_veh, v_placa, coalesce(v->>'marca', ''), coalesce(v->>'modelo', ''), nullif(v->>'anio', '')::int, nullif(v->>'color', ''),
              nullif(v->>'kilometraje', '')::int, coalesce(nullif(v->>'tipo', ''), 'LIVIANO'), v_cli, now());
    else
      update public.vehicles set placa = case when o.id is null then v_placa else placa end, marca = coalesce(v->>'marca', marca), modelo = coalesce(v->>'modelo', modelo),
        anio = nullif(v->>'anio', '')::int, color = nullif(v->>'color', ''), kilometraje = coalesce(nullif(v->>'kilometraje', '')::int, kilometraje),
        tipo = coalesce(nullif(v->>'tipo', ''), tipo), "customerId" = case when "customerId" is not distinct from k.id then v_cli else "customerId" end, "updatedAt" = now()
      where id = w.id;
    end if;
  end if;

  update public.vehicle_checkins set cliente_id = v_cli, vehiculo_id = v_veh where id = p_ck;
  update public.quotations set "clienteId" = v_cli, "vehiculoId" = v_veh where id = p_cot;
  update public.orders set "clienteId" = v_cli, "vehiculoId" = v_veh where id = p_ord;
  return v_avisos;
end $$;

-- Foto del registro para el historial, con sus líneas, su cliente y su vehículo
create or replace function public._foto_registro(p_tabla text, p_id text)
returns jsonb language sql stable set search_path = public as $$
  select case p_tabla
    when 'vehicle_checkins' then (select to_jsonb(x) || jsonb_build_object('items', (select jsonb_agg(to_jsonb(i) - 'id' - 'checkin_id' order by i.grupo, i.item) from public.checkin_items i where i.checkin_id = x.id),
      'cliente', to_jsonb(c), 'vehiculo', to_jsonb(v)) from public.vehicle_checkins x left join public.customers c on c.id = x.cliente_id left join public.vehicles v on v.id = x.vehiculo_id where x.id = p_id)
    when 'quotations' then (select to_jsonb(x) || jsonb_build_object('items', (select jsonb_agg(to_jsonb(i) - 'cotizacionId' order by i.orden) from public.quotation_items i where i."cotizacionId" = x.id),
      'cliente', to_jsonb(c), 'vehiculo', to_jsonb(v)) from public.quotations x left join public.customers c on c.id = x."clienteId" left join public.vehicles v on v.id = x."vehiculoId" where x.id = p_id)
    when 'orders' then (select to_jsonb(x) || jsonb_build_object('cliente', to_jsonb(c), 'vehiculo', to_jsonb(v))
      from public.orders x left join public.customers c on c.id = x."clienteId" left join public.vehicles v on v.id = x."vehiculoId" where x.id = p_id) end $$;

-- Factura o boleta vigente de la proforma o de su orden (no cuenta la anulada ni la devuelta entera con nota de crédito)
create or replace function public._facturada(p_cot text, p_ord text)
returns text language sql stable set search_path = public as $$
  select i.serie || '-' || i.numero from public.invoices i
  where i.estado <> 'ANULADO' and i.tipo in ('01', '03') and (i.cotizacion_id = p_cot or i.orden_id = p_ord)
    and i.total > (select coalesce(sum(nc.total), 0) from public.invoices nc where nc.referencia_id = i.id and nc.tipo = '07' and nc.estado <> 'ANULADO') order by i.created_at desc limit 1 $$;

revoke execute on function public._corregir_cliente_vehiculo(text, text, text, jsonb, jsonb), public._foto_registro(text, text), public._facturada(text, text),
  public._revisar_edicion(timestamptz, text, text) from public, anon, authenticated;

-- ---------- Ingreso ----------
create or replace function public.editar_checkin(p_id text, p jsonb, p_motivo text default null)
returns json language plpgsql volatile security definer set search_path = public as $$
declare k public.vehicle_checkins%rowtype; v_antes jsonb; v_avisos text[]; v_cot text; v_ord text; v_firma boolean; v_q public.quotations%rowtype;
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para corregir ingresos'; end if;
  select * into k from public.vehicle_checkins where id = p_id for update;
  if not found then raise exception 'Ingreso no encontrado'; end if;
  v_cot := k.cotizacion_id;
  v_ord := coalesce(k.orden_id, (select id from public.orders where "cotizacionId" = v_cot));
  perform public._revisar_edicion(k.editado_at, p->>'editado_at', v_ord);
  v_antes := public._foto_registro('vehicle_checkins', p_id);

  v_avisos := public._corregir_cliente_vehiculo(p_id, v_cot, v_ord, p->'cliente', p->'vehiculo');
  update public.vehicle_checkins set kilometraje = nullif(p->'vehiculo'->>'kilometraje', '')::int, combustible = nullif(p->>'combustible', ''),
    autoriza_traslado = coalesce((p->>'autoriza_traslado')::boolean, false), danios = coalesce(p->'danios', danios), observaciones = nullif(p->>'observaciones', ''),
    firma_recepcionista_path = coalesce(nullif(p->>'firma_recepcionista_path', ''), firma_recepcionista_path),
    firma_cliente_path = coalesce(nullif(p->>'firma_cliente_path', ''), firma_cliente_path),
    tipo_cliente = nullif(p->>'tipo_cliente', ''), aseguradora = nullif(p->>'aseguradora', ''), empresa_flota = nullif(p->>'empresa_flota', ''),
    severidad = nullif(p->>'severidad', ''), tipo_servicio = nullif(p->>'tipo_servicio', ''), contacto = nullif(p->>'contacto', ''),
    editado_at = clock_timestamp(), editado_por = (select auth.uid())::text
  where id = p_id;
  delete from public.checkin_items where checkin_id = p_id;
  insert into public.checkin_items (checkin_id, grupo, item, presente, cantidad, nota)
  select p_id, x->>'grupo', x->>'item', (x->>'presente')::boolean, nullif(x->>'cantidad', '')::int, nullif(x->>'nota', '')
  from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x;

  select * into v_q from public.quotations where id = v_cot;
  if found and (coalesce(k.aseguradora, '') <> coalesce(p->>'aseguradora', '') or coalesce(k.tipo_cliente, '') <> coalesce(p->>'tipo_cliente', '')) then
    if public._facturada(v_cot, v_ord) is not null then
      v_avisos := v_avisos || 'La proforma ya tiene comprobante: no se le cambió el tipo de cliente'::text;
    elsif coalesce(v_q.aseguradora, '') = coalesce(k.aseguradora, '') then
      update public.quotations set tipo_cliente = nullif(p->>'tipo_cliente', ''), aseguradora = coalesce(nullif(p->>'aseguradora', ''), 'Particular'), "updatedAt" = now() where id = v_cot;
      v_avisos := v_avisos || 'La proforma cambió de tipo de cliente, pero conserva sus precios: revísala'::text;
    end if;
  end if;

  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values ('vehicle_checkins', p_id, 'CORRECCION', v_antes, public._foto_registro('vehicle_checkins', p_id) || jsonb_build_object('motivo', nullif(trim(p_motivo), '')), (select auth.uid())::text);
  return json_build_object('id', p_id, 'numero_ot', k.numero_ot, 'avisos', v_avisos);
end $$;

-- ---------- Proforma ----------
create or replace function public.editar_proforma(p_id text, p jsonb, p_motivo text default null)
returns json language plpgsql volatile security definer set search_path = public as $$
declare q public.quotations%rowtype; o public.orders%rowtype; v_ck text; v_antes jsonb; v_avisos text[]; v_r json; v_doc text; v_nueva date;
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para corregir proformas'; end if;
  select * into q from public.quotations where id = p_id for update;
  if not found then raise exception 'Proforma no encontrada'; end if;
  select * into o from public.orders where "cotizacionId" = p_id for update;
  perform public._revisar_edicion(q.editado_at, p->>'editado_at', o.id);
  v_doc := public._facturada(p_id, o.id);
  if v_doc is not null then raise exception 'Esta proforma ya tiene el comprobante %. Para cambiarla, primero anúlalo o emite su nota de crédito', v_doc; end if;
  if q.aprobada and length(coalesce(trim(p_motivo), '')) < 5 then raise exception 'La proforma ya está aprobada: escribe el motivo de la corrección'; end if;
  if (p->>'moneda') is distinct from q.moneda and exists (select 1 from public.payments x where x.estado <> 'ANULADO' and (x.cotizacion_id = p_id or x.orden_id = o.id)) then
    raise exception 'Ya hay pagos registrados: no se puede cambiar la moneda de la proforma';
  end if;
  select id into v_ck from public.vehicle_checkins where cotizacion_id = p_id or orden_id = o.id order by fecha desc limit 1;
  v_antes := public._foto_registro('quotations', p_id);

  v_avisos := public._corregir_cliente_vehiculo(v_ck, p_id, o.id, p->'cliente', p->'vehiculo');
  v_r := public._guardar_proforma(p, p_id);
  update public.quotations set editado_at = clock_timestamp(), editado_por = (select auth.uid())::text where id = p_id returning fecha_entrega_estimada into v_nueva;
  -- La entrega de la orden sigue a la proforma, salvo que en la orden ya se haya puesto otra fecha
  if o.id is not null and v_nueva is distinct from q.fecha_entrega_estimada then
    if o."fechaEstimadaEntrega"::date is not distinct from q.fecha_entrega_estimada then update public.orders set "fechaEstimadaEntrega" = v_nueva, "updatedAt" = now() where id = o.id;
    else v_avisos := v_avisos || 'La fecha de entrega de la orden no se cambió: revísala'::text; end if;
  end if;
  update public.vehicle_checkins set tipo_cliente = nullif(p->>'tipo_cliente', ''), aseguradora = nullif(p->>'aseguradora', '')
  where id = v_ck and coalesce(aseguradora, '') = coalesce(q.aseguradora, '');

  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values ('quotations', p_id, 'CORRECCION', v_antes, public._foto_registro('quotations', p_id) || jsonb_build_object('motivo', nullif(trim(p_motivo), '')), (select auth.uid())::text);
  return (v_r::jsonb || jsonb_build_object('avisos', v_avisos))::json;
end $$;

-- ---------- Orden (los trabajos y precios se corrigen en su proforma) ----------
create or replace function public.editar_orden(p_id text, p jsonb, p_motivo text default null)
returns json language plpgsql volatile security definer set search_path = public as $$
declare o public.orders%rowtype; q public.quotations%rowtype; v_ck text; v_antes jsonb; v_avisos text[];
begin
  if not public.tiene_rol('RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para corregir órdenes'; end if;
  select * into o from public.orders where id = p_id for update;
  if not found then raise exception 'Orden no encontrada'; end if;
  perform public._revisar_edicion(o.editado_at, p->>'editado_at', p_id);
  select * into q from public.quotations where id = o."cotizacionId" for update;
  select id into v_ck from public.vehicle_checkins where orden_id = p_id or cotizacion_id = q.id order by fecha desc limit 1;
  v_antes := public._foto_registro('orders', p_id);

  v_avisos := public._corregir_cliente_vehiculo(v_ck, q.id, p_id, p->'cliente', p->'vehiculo');
  update public.orders set notas = nullif(p->>'notas', ''), "fechaEstimadaEntrega" = nullif(p->>'fecha_entrega', '')::date, "updatedAt" = now(),
    editado_at = clock_timestamp(), editado_por = (select auth.uid())::text where id = p_id;
  update public.quotations set "numeroSiniestro" = nullif(p->>'numeroSiniestro', ''), "updatedAt" = now()
  where id = q.id and coalesce("numeroSiniestro", '') <> coalesce(p->>'numeroSiniestro', '');

  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values ('orders', p_id, 'CORRECCION', v_antes, public._foto_registro('orders', p_id) || jsonb_build_object('motivo', nullif(trim(p_motivo), '')), (select auth.uid())::text);
  return json_build_object('id', p_id, 'avisos', v_avisos);
end $$;

revoke execute on function public.editar_checkin(text, jsonb, text), public.editar_proforma(text, jsonb, text), public.editar_orden(text, jsonb, text) from public, anon;
grant execute on function public.editar_checkin(text, jsonb, text), public.editar_proforma(text, jsonb, text), public.editar_orden(text, jsonb, text) to authenticated;

-- ---------- O.T. que le tocará al ingreso que se está llenando (solo se mira; se asigna al registrar) ----------
create or replace function public.proxima_ot()
returns int language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  return coalesce((select ultimo from public.contadores where clave = 'OT'), 0) + 1;
end $$;
revoke execute on function public.proxima_ot() from public, anon;
grant execute on function public.proxima_ot() to authenticated;

-- ---------- El paquete sin internet lleva los daños marcados en recepción ----------
CREATE OR REPLACE FUNCTION public.paquete_sin_internet()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_comercial boolean := public.tiene_rol('RECEPCIONISTA', 'VENTAS'); v_plant jsonb := '[]'; v_veh jsonb := '[]'; v_ing jsonb := '[]'; v_etapas jsonb; x record;
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  if v_comercial then
    for x in select q.id nueva, null::text anterior from (select id from public.quotations qm where tipo_servicio = 'MANTENIMIENTO'
        and exists (select 1 from public.quotation_items i where i."cotizacionId" = qm.id) order by "createdAt" desc limit 40) q
      union all select null, a.numero from (select pa.numero from public.presupuestos_anteriores pa where pa.tipo_servicio ilike '%MANTENIMIENTO%' and pa.total > 0
        and exists (select 1 from public.presupuestos_anteriores_items i where i.numero = pa.numero) order by pa.numero desc limit 60) a
    loop v_plant := v_plant || public.plantilla_mantenimiento(x.nueva, x.anterior); end loop;
    -- Solo vehículos con movimiento reciente, no todo el directorio de clientes
    select coalesce(jsonb_agg(jsonb_build_object('placa', v.placa, 'marca', v.marca, 'modelo', v.modelo, 'anio', v.anio, 'color', v.color, 'kilometraje', v.kilometraje, 'tipo', v.tipo,
             'cliente', case when c.id is not null then jsonb_build_object('nombre', c.nombre, 'dni_ruc', c.dni_ruc, 'telefono', c.telefono, 'email', c.email) end)), '[]') into v_veh
    from (select ve.* from public.vehicles ve where exists (select 1 from public.vehicle_checkins k where k.vehiculo_id = ve.id and k.fecha > now() - interval '90 days')
            or exists (select 1 from public.orders o where o."vehiculoId" = ve.id and o.status::text not in ('ENTREGADO', 'ANULADO', 'PERDIDA_TOTAL')) limit 300) v
    left join public.customers c on c.id = v."customerId";
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numero_ot', k.numero_ot, 'fecha', k.fecha, 'tipo_cliente', k.tipo_cliente, 'aseguradora', k.aseguradora,
             'empresa_flota', k.empresa_flota, 'severidad', k.severidad, 'contacto', k.contacto, 'kilometraje', k.kilometraje, 'danios', k.danios,
             'cliente', jsonb_build_object('nombre', c.nombre, 'dni_ruc', c.dni_ruc, 'telefono', c.telefono, 'email', c.email),
             'vehiculo', jsonb_build_object('placa', ve.placa, 'marca', ve.marca, 'modelo', ve.modelo, 'anio', ve.anio, 'color', ve.color, 'tipo', ve.tipo)) order by k.fecha desc), '[]') into v_ing
    from (select * from public.vehicle_checkins where cotizacion_id is null and indicador <> 'ANULADO' order by fecha desc limit 60) k
    left join public.customers c on c.id = k.cliente_id left join public.vehicles ve on ve.id = k.vehiculo_id;
  end if;
  select coalesce(jsonb_object_agg(z.orden_id, z.l), '{}') into v_etapas from (
    select s.orden_id, jsonb_agg(to_jsonb(s) order by s.created_at) l from public.order_stages s join public.orders o on o.id = s.orden_id
    where o.status::text not in ('ENTREGADO', 'ANULADO', 'PERDIDA_TOTAL') group by s.orden_id) z;
  return jsonb_build_object('plantillas', v_plant, 'vehiculos', v_veh, 'ingresos', v_ing, 'etapas', v_etapas,
    'ajustes', (select coalesce(jsonb_object_agg(s.key, s.value), '{}') from public.settings s where s.key in ('tarifario', 'severidades', 'tiempos', 'baremo_hh', 'empresa')),
    'pagadores', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'nombre', g.nombre, 'tipo', g.tipo, 'moneda', g.moneda, 'tarifa_pano', g.tarifa_pano, 'tarifa_hora', g.tarifa_hora) order by g.nombre), '[]') from public.pagadores g where g.activo),
    'tecnicos', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.tecnicos_planta() t));
end $function$;

revoke execute on function public.paquete_sin_internet() from public, anon;
grant execute on function public.paquete_sin_internet() to authenticated;
notify pgrst, 'reload schema';

-- =====================================================================
-- Autobody ERP · F19: trabajar sin internet (primera etapa)
-- Ingresos, proformas y etapas se guardan en el equipo y se envían con un identificador propio. sincronizar()
-- hace la operación una sola vez aunque se reintente, respeta la hora en que se hizo y rechaza con CONFLICTO
-- lo que otra persona ya cambió. Todo corre con los permisos del usuario (security invoker).
-- =====================================================================
create table if not exists public.sincronizaciones (
  id uuid primary key,                       -- lo genera el equipo; es el mismo en cada reintento
  usuario text not null default (auth.uid())::text,
  tipo text not null check (tipo in ('INGRESO', 'PROFORMA', 'ETAPA')),
  provisional text,
  resultado jsonb not null,
  creado_en timestamptz not null,            -- cuándo se hizo en el equipo
  sincronizado_en timestamptz not null default now()
);
create index if not exists sincronizaciones_usuario_idx on public.sincronizaciones (usuario, sincronizado_en desc);
alter table public.sincronizaciones enable row level security;
drop policy if exists sinc_lee on public.sincronizaciones;
drop policy if exists sinc_crea on public.sincronizaciones;
create policy sinc_lee on public.sincronizaciones for select to authenticated using (usuario = (select auth.uid())::text or (select public.es_admin()));
create policy sinc_crea on public.sincronizaciones for insert to authenticated with check (usuario = (select auth.uid())::text and (select public.es_personal()));
revoke all on public.sincronizaciones from anon, authenticated;
grant select, insert on public.sincronizaciones to authenticated;

-- El número provisional queda guardado para encontrar un papel impreso sin internet
alter table public.vehicle_checkins add column if not exists numero_provisional text;
alter table public.quotations add column if not exists numero_provisional text;

create or replace function public.sincronizar(p_id uuid, p_tipo text, p jsonb, p_creado timestamptz default null, p_provisional text default null)
returns jsonb language plpgsql volatile security invoker set search_path = public as $$
declare
  v_uid text := (select auth.uid())::text;
  v_prev public.sincronizaciones%rowtype;
  v_cuando timestamptz := least(coalesce(p_creado, now()), now());
  v_r jsonb; v_ck record; v_actual text; v_orden record;
  v_forzar boolean := coalesce((p->>'forzar')::boolean, false);
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;

  -- Dos intentos a la vez del mismo registro: el segundo espera y recibe el mismo resultado
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into v_prev from public.sincronizaciones where id = p_id;
  if found then return v_prev.resultado || '{"repetido": true}'::jsonb; end if;
  if v_cuando < now() - interval '30 days' then
    if not v_forzar then raise exception 'CONFLICTO: el registro tiene fecha de hace más de 30 días. Revisa la fecha del equipo'; end if;
    v_cuando := now();
  end if;

  if p_tipo = 'INGRESO' then
    -- Mientras no había internet, otra persona pudo registrar el mismo vehículo desde otro equipo
    if p_creado is not null and not v_forzar then
      select k.numero_ot into v_ck from public.vehicle_checkins k join public.vehicles ve on ve.id = k.vehiculo_id
      where replace(replace(upper(ve.placa), '-', ''), ' ', '') = replace(replace(upper(coalesce(p->'vehiculo'->>'placa', '')), '-', ''), ' ', '')
        and k.indicador in ('INGRESO', 'INGRESO_GARANTIA') and k.fecha > v_cuando - interval '1 day' limit 1;
      if found then raise exception 'CONFLICTO: esta placa ya tiene un ingreso reciente (O.T. %) registrado desde otro equipo', v_ck.numero_ot; end if;
    end if;
    v_r := public.registrar_checkin(p || jsonb_build_object('fecha', v_cuando))::jsonb;
    if p_provisional is not null then
      update public.vehicle_checkins set numero_provisional = p_provisional where id = v_r->>'id';
    end if;

  elsif p_tipo = 'PROFORMA' then
    -- Proforma hecha sobre un ingreso que también se registró sin internet
    if nullif(p->>'checkin_op', '') is not null and not v_forzar then
      select * into v_prev from public.sincronizaciones where id = (p->>'checkin_op')::uuid and tipo = 'INGRESO';
      if not found then raise exception 'CONFLICTO: el ingreso de esta proforma todavía no se ha enviado'; end if;
      p := p || jsonb_build_object('checkin_id', v_prev.resultado->>'id', 'numero_ot', v_prev.resultado->>'numero_ot');
    end if;
    if nullif(p->>'checkin_id', '') is not null then
      select c.cotizacion_id, c.numero_ot into v_ck from public.vehicle_checkins c where c.id = p->>'checkin_id' for update;
      if v_forzar then p := p - 'checkin_id' - 'numero_ot';
      elsif v_ck.cotizacion_id is not null then
        raise exception 'CONFLICTO: el ingreso O.T. % ya tiene una proforma hecha por otra persona', v_ck.numero_ot;
      end if;
    end if;
    v_r := public.crear_proforma(p)::jsonb;
    if p_provisional is not null then update public.quotations set numero_provisional = p_provisional where id = v_r->>'id'; end if;
    if p_creado is not null then
      update public.quotations q set "createdAt" = v_cuando,
        fecha_entrega_estimada = q.fecha_entrega_estimada - ((now() at time zone 'America/Lima')::date - (v_cuando at time zone 'America/Lima')::date)
      where q.id = v_r->>'id';
    end if;

  elsif p_tipo = 'ETAPA' then
    select o.id, o.status::text status into v_orden from public.orders o where o.id = p->>'orden_id' for update;
    if not found then raise exception 'Orden no encontrada'; end if;
    if v_orden.status in ('ENTREGADO', 'ANULADO', 'PERDIDA_TOTAL') then
      raise exception 'La orden ya está cerrada (%): no se puede mover su producción', lower(replace(v_orden.status, '_', ' '));
    end if;
    select s.etapa into v_actual from public.order_stages s where s.orden_id = v_orden.id and s.estado = 'EN_CURSO' order by s.created_at desc limit 1;
    if p ? 'esperado' and not v_forzar and coalesce(v_actual, '') <> coalesce(p->>'esperado', '') then
      raise exception 'CONFLICTO: otra persona movió esta orden. Ahora está en %', coalesce(lower(replace(v_actual, '_', ' ')), 'ninguna etapa');
    end if;
    -- Al forzar un cierre, se cierra la etapa que está en curso ahora
    v_r := public.mover_etapa(v_orden.id, p->>'etapa', p->>'accion', p->>'responsable_id', p->>'nota')::jsonb;
    if p_creado is not null then
      update public.order_stages s set inicio = v_cuando where s.id = v_r->>'id' and p->>'accion' = 'INICIAR';
      update public.order_stages s set fin = greatest(s.inicio, v_cuando) where s.orden_id = v_orden.id and s.fin = now();
    end if;
  else
    raise exception 'Tipo de registro no válido';
  end if;

  insert into public.sincronizaciones (id, usuario, tipo, provisional, resultado, creado_en) values (p_id, v_uid, p_tipo, p_provisional, v_r, v_cuando);
  return v_r;
end $$;
revoke execute on function public.sincronizar(uuid, text, jsonb, timestamptz, text) from public, anon;
grant execute on function public.sincronizar(uuid, text, jsonb, timestamptz, text) to authenticated;

-- ---------- Lo mínimo que cada rol necesita tener en el equipo ----------
create or replace function public.paquete_sin_internet()
returns jsonb language plpgsql stable security invoker set search_path = public as $$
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
             'empresa_flota', k.empresa_flota, 'severidad', k.severidad, 'contacto', k.contacto, 'kilometraje', k.kilometraje,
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
end $$;
revoke execute on function public.paquete_sin_internet() from public, anon;
grant execute on function public.paquete_sin_internet() to authenticated;
notify pgrst, 'reload schema';

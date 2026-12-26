-- =====================================================================
-- Autobody ERP · F18: jalar una proforma de mantenimiento a otra placa
-- La proforma nueva copia las líneas de la original (nueva o del sistema anterior). De esas líneas solo
-- se puede cambiar el precio y el kilometraje escrito en el detalle ("… 35,000 KM"); lo que se sume va como adicional. La regla se cumple en la base:
-- crear_proforma arma las líneas desde la original y de lo enviado toma solo los precios y el kilometraje.
-- =====================================================================
alter table public.quotations add column if not exists tipo_servicio text;
alter table public.quotations add column if not exists origen_proforma_id text references public.quotations(id) on delete set null;
alter table public.quotations add column if not exists origen_anterior text references public.presupuestos_anteriores(numero);
do $$ begin
  alter table public.quotations add constraint quotations_tipo_servicio_chk check (tipo_servicio in ('MANTENIMIENTO'));
exception when duplicate_object then null; end $$;
create index if not exists quotations_origen_proforma_idx on public.quotations (origen_proforma_id) where origen_proforma_id is not null;
create index if not exists quotations_origen_anterior_idx on public.quotations (origen_anterior) where origen_anterior is not null;
alter table public.quotation_items add column if not exists adicional boolean not null default false;

-- ---------- Líneas de una proforma de mantenimiento, listas para jalar ----------
create or replace function public.plantilla_mantenimiento(p_proforma text default null, p_anterior text default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v jsonb; v_lineas jsonb;
begin
  if not public.es_personal() then raise exception 'Sin permiso para ver proformas'; end if;
  if (nullif(p_proforma, '') is null) = (nullif(p_anterior, '') is null) then
    raise exception 'Indica una sola proforma de origen';
  end if;

  if nullif(p_proforma, '') is not null then
    select jsonb_build_object('origen_proforma_id', q.id, 'numero', coalesce(lpad(q.numero_ot::text, 6, '0'), q.numero), 'moneda', q.moneda,
             'placa', ve.placa, 'vehiculo', concat_ws(' ', ve.marca, ve.modelo), 'mantenimiento', q.tipo_servicio is not distinct from 'MANTENIMIENTO')
      into v
    from public.quotations q left join public.vehicles ve on ve.id = q."vehiculoId" where q.id = p_proforma;
    select jsonb_agg(jsonb_build_object('ref', i.id, 'seccion', coalesce(i.seccion, 'MECANICA'), 'descripcion', coalesce(nullif(trim(i.descripcion), ''), '(sin detalle)'),
             'cantidad', i.cantidad, 'medida', i.medida, 'costo_unitario', i.costo_unitario, 'costo_alternativo', i.costo_alternativo,
             'usa_alternativo', i.usa_alternativo, 'horasHombre', i."horasHombre", 'panos', i.panos,
             'costoManoObra', case when i.seccion is null then i.subtotal else i."costoManoObra" end,
             'zonaId', i."zonaId", 'zonaLabel', i."zonaLabel", 'subcomponenteId', i."subcomponenteId", 'subcomponenteLabel', i."subcomponenteLabel",
             'tipoIntervencion', i."tipoIntervencion", 'nivelDanio', i."nivelDanio") order by i.orden, i."createdAt", i.id)
      into v_lineas
    from public.quotation_items i where i."cotizacionId" = p_proforma;
  else
    select jsonb_build_object('origen_anterior', a.numero, 'numero', a.numero, 'moneda', case when a.moneda = 'USD' then 'USD' else 'PEN' end,
             'placa', a.placa, 'vehiculo', concat_ws(' ', a.marca, a.modelo), 'mantenimiento', coalesce(a.tipo_servicio, '') ilike '%MANTENIMIENTO%')
      into v
    from public.presupuestos_anteriores a where a.numero = p_anterior;
    -- El sistema anterior separaba electricidad y varios: aquí van en mano de obra mecánica y eléctrica.
    -- Pintura guardaba los paños en cantidad; el resto de la mano de obra es monto fijo.
    select jsonb_agg(jsonb_build_object('ref', i.id::text, 'seccion', s.sec, 'descripcion', coalesce(nullif(trim(i.descripcion), ''), '(sin detalle)'),
             'cantidad', case when s.sec = 'REPUESTO' then coalesce(nullif(i.cantidad, 0), 1) end,
             'medida', case when s.sec = 'REPUESTO' then i.unidad end,
             'costo_unitario', case when s.sec in ('REPUESTO', 'PINTURA') then coalesce(i.precio, 0) end,
             'usa_alternativo', false, 'horasHombre', 0,
             'panos', case when s.sec = 'PINTURA' then coalesce(i.cantidad, 0) end,
             'costoManoObra', case when s.sec in ('PLANCHADO', 'MECANICA') then coalesce(i.monto, 0) else 0 end) order by i.item, i.id)
      into v_lineas
    from public.presupuestos_anteriores_items i
    cross join lateral (select case when i.seccion = 'REPUESTOS' then 'REPUESTO' when i.seccion = 'PLANCHADO' then 'PLANCHADO'
                                    when i.seccion = 'PINTURA' and i.cantidad > 0 then 'PINTURA' else 'MECANICA' end sec) s
    where i.numero = p_anterior;
  end if;

  if v is null then raise exception 'No se encontró la proforma de origen'; end if;
  if not (v->>'mantenimiento')::boolean then raise exception 'Solo se pueden jalar proformas de mantenimiento'; end if;
  if v_lineas is null then raise exception 'La proforma % no tiene líneas para jalar', v->>'numero'; end if;
  -- Kilometraje escrito en el detalle ("35,000 KM", "100 000 KM", "20,000 K,M"): kmTexto es como está escrito y km el número
  select jsonb_agg(case when m.t is null then l else l || jsonb_build_object('kmTexto', m.t, 'km', regexp_replace(m.t, '\D', '', 'g')) end order by ord)
    into v_lineas
  from jsonb_array_elements(v_lineas) with ordinality x(l, ord)
  left join lateral (select (regexp_match(l->>'descripcion', '([0-9](?:[0-9., ]*[0-9])?)\s*k[.,]?\s?m', 'i'))[1] t) m on true;
  return (v - 'mantenimiento') || jsonb_build_object('lineas', v_lineas);
end $$;
revoke execute on function public.plantilla_mantenimiento(text, text) from public, anon;
grant execute on function public.plantilla_mantenimiento(text, text) to authenticated;

-- ---------- Arma la proforma jalada: líneas de la original + precios enviados + adicionales ----------
create or replace function public._proforma_mantenimiento(p jsonb)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare t jsonb; v_base jsonb; v_adic jsonb; v_enviadas int;
begin
  if nullif(p->>'origen_proforma_id', '') is null and nullif(p->>'origen_anterior', '') is null then
    -- Proforma común: sin líneas jaladas ni adicionales
    return p || jsonb_build_object('items', (select jsonb_agg(i - 'ref' - 'km' - 'adicional' order by ord)
      from jsonb_array_elements(p->'items') with ordinality x(i, ord)));
  end if;

  t := public.plantilla_mantenimiento(p->>'origen_proforma_id', p->>'origen_anterior');

  select count(*) into v_enviadas from jsonb_array_elements(p->'items') i where nullif(i->>'ref', '') is not null;
  if v_enviadas <> jsonb_array_length(t->'lineas')
     or exists (select 1 from jsonb_array_elements(t->'lineas') l
                where (select count(*) from jsonb_array_elements(p->'items') i where i->>'ref' = l->>'ref') <> 1) then
    raise exception 'Las líneas de la proforma % no se pueden quitar ni repetir: solo cambia el precio o el kilometraje y agrega adicionales', t->>'numero';
  end if;
  if exists (select 1 from jsonb_array_elements(p->'items') i
             where least(coalesce((i->>'costo_unitario')::numeric, 0), coalesce((i->>'costo_alternativo')::numeric, 0), coalesce((i->>'costoManoObra')::numeric, 0)) < 0) then
    raise exception 'El precio no puede ser negativo';
  end if;

  if exists (select 1 from jsonb_array_elements(p->'items') i where nullif(i->>'ref', '') is not null and coalesce(i->>'km', '') !~ '^[0-9]{0,7}$') then
    raise exception 'El kilometraje debe ser un número';
  end if;

  select jsonb_agg((l - 'ref' - 'km' - 'kmTexto') || jsonb_build_object(
           'descripcion', case when l ? 'km' and coalesce(i->>'km', '') <> '' and i->>'km' <> l->>'km'
             then overlay(l->>'descripcion' placing to_char((i->>'km')::int, 'FM9,999,990') from position(l->>'kmTexto' in l->>'descripcion') for length(l->>'kmTexto'))
             else l->>'descripcion' end,
           'costo_unitario', i->'costo_unitario', 'costo_alternativo', i->'costo_alternativo',
           'costoManoObra', i->'costoManoObra') order by ord)
    into v_base
  from jsonb_array_elements(t->'lineas') with ordinality x(l, ord)
  join jsonb_array_elements(p->'items') i on i->>'ref' = l->>'ref';
  select jsonb_agg((i - 'ref' - 'km') || '{"adicional": true}'::jsonb order by ord) into v_adic
  from jsonb_array_elements(p->'items') with ordinality x(i, ord) where nullif(i->>'ref', '') is null;

  return p || jsonb_build_object('items', v_base || coalesce(v_adic, '[]'::jsonb), 'moneda', t->>'moneda', 'tipo_servicio', 'MANTENIMIENTO');
end $$;
revoke execute on function public._proforma_mantenimiento(jsonb) from public, anon;
grant execute on function public._proforma_mantenimiento(jsonb) to authenticated;

-- ---------- crear_proforma: guarda el servicio, el origen y los adicionales ----------
do $$
declare d text := pg_get_functiondef('public.crear_proforma(jsonb)'::regprocedure);
begin
  if position('_proforma_mantenimiento' in d) > 0 then return; end if;
  d := replace(d, E'  select * into cv from public._cliente_vehiculo(', E'  p := public._proforma_mantenimiento(p);\n\n  select * into cv from public._cliente_vehiculo(');
  d := replace(d, 'tipo_pintura, descuento_pct, descuento)', 'tipo_pintura, descuento_pct, descuento, tipo_servicio, origen_proforma_id, origen_anterior)');
  d := replace(d, 'v_desc_pct, v_desc);', 'v_desc_pct, v_desc,
    case when p->>''tipo_servicio'' = ''MANTENIMIENTO'' then ''MANTENIMIENTO'' end, nullif(p->>''origen_proforma_id'', ''''), nullif(p->>''origen_anterior'', ''''));');
  d := replace(d, 'usa_alternativo, panos, orden)', 'usa_alternativo, panos, orden, adicional)');
  d := replace(d, '(l->>''n'')::int
  from', '(l->>''n'')::int, coalesce((l->''i''->>''adicional'')::boolean, false)
  from');
  if position('_proforma_mantenimiento(p)' in d) = 0 or position('origen_proforma_id, origen_anterior)' in d) = 0 or position('then ''MANTENIMIENTO'' end' in d) = 0
     or position('orden, adicional)' in d) = 0 or position('''adicional'')::boolean' in d) = 0 then
    raise exception 'crear_proforma cambió: no se pudo agregar el mantenimiento';
  end if;
  execute d;
end $$;
notify pgrst, 'reload schema';

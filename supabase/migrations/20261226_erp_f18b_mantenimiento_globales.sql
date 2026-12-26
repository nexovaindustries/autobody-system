-- =====================================================================
-- Autobody ERP · F18b: montos globales del sistema anterior al jalar un mantenimiento
-- El sistema anterior cobraba la mano de obra como un monto por sección, con las líneas en cero. Sin esto
-- la proforma jalada salía sin esa mano de obra. También devuelve la base original para compararla.
-- =====================================================================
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
             'placa', ve.placa, 'vehiculo', concat_ws(' ', ve.marca, ve.modelo), 'base', q.subtotal + q.descuento, 'mantenimiento', q.tipo_servicio is not distinct from 'MANTENIMIENTO')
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
             'placa', a.placa, 'vehiculo', concat_ws(' ', a.marca, a.modelo), 'base', a.base, 'mantenimiento', coalesce(a.tipo_servicio, '') ilike '%MANTENIMIENTO%')
      into v
    from public.presupuestos_anteriores a where a.numero = p_anterior;
    -- El sistema anterior separaba electricidad y varios: aquí van en mano de obra mecánica y eléctrica.
    -- Pintura guardaba los paños en cantidad; el resto de la mano de obra es monto fijo.
    -- La mano de obra solía ir como un monto global de la sección (tota2, 4, 5 y 6) con las líneas en cero:
    -- lo que falte para llegar a ese monto se suma a la primera línea de la sección.
    with _globales as (
      select g.seccion, g.total from public.presupuestos_anteriores a
      cross join lateral (values ('PLANCHADO', nullif(a.datos->>'tota2', '')::numeric), ('MECANICA', nullif(a.datos->>'tota4', '')::numeric),
        ('ELECTRICIDAD', nullif(a.datos->>'tota5', '')::numeric), ('VARIOS', nullif(a.datos->>'tota6', '')::numeric)) g(seccion, total)
      where a.numero = p_anterior and g.total > 0
    )
    select jsonb_agg(jsonb_build_object('ref', i.id::text, 'seccion', s.sec, 'descripcion', coalesce(nullif(trim(i.descripcion), ''), '(sin detalle)'),
             'cantidad', case when s.sec = 'REPUESTO' then coalesce(nullif(i.cantidad, 0), 1) end,
             'medida', case when s.sec = 'REPUESTO' then i.unidad end,
             'costo_unitario', case when s.sec in ('REPUESTO', 'PINTURA') then coalesce(i.precio, 0) end,
             'usa_alternativo', false, 'horasHombre', 0,
             'panos', case when s.sec = 'PINTURA' then coalesce(i.cantidad, 0) end,
             'costoManoObra', case when s.sec in ('PLANCHADO', 'MECANICA') then coalesce(i.monto, 0) + i.resto else 0 end) order by i.item, i.id)
      into v_lineas
    from (
      select x.*, case when x.seccion in ('PLANCHADO', 'MECANICA', 'ELECTRICIDAD', 'VARIOS')
                        and row_number() over (partition by x.seccion order by x.item, x.id) = 1
                       then greatest(coalesce(g.total, 0) - sum(coalesce(x.monto, 0)) over (partition by x.seccion), 0) else 0 end resto
      from public.presupuestos_anteriores_items x
      left join _globales g on g.seccion = x.seccion
      where x.numero = p_anterior
    ) i
    cross join lateral (select case when i.seccion = 'REPUESTOS' then 'REPUESTO' when i.seccion = 'PLANCHADO' then 'PLANCHADO'
                                    when i.seccion = 'PINTURA' and i.cantidad > 0 then 'PINTURA' else 'MECANICA' end sec) s
    ;
    -- Sección cobrada sin ninguna línea de detalle
    if v_lineas is not null then
      select v_lineas || coalesce(jsonb_agg(jsonb_build_object('ref', 'global-' || g.seccion, 'seccion', case when g.seccion = 'PLANCHADO' then 'PLANCHADO' else 'MECANICA' end,
               'descripcion', g.titulo, 'usa_alternativo', false, 'horasHombre', 0, 'costoManoObra', g.total) order by g.orden), '[]'::jsonb)
        into v_lineas
      from public.presupuestos_anteriores a
      cross join lateral (values (1, 'PLANCHADO', 'Mano de obra de planchado', nullif(a.datos->>'tota2', '')::numeric), (2, 'MECANICA', 'Mano de obra de mecánica', nullif(a.datos->>'tota4', '')::numeric),
        (3, 'ELECTRICIDAD', 'Mano de obra de electricidad', nullif(a.datos->>'tota5', '')::numeric), (4, 'VARIOS', 'Trabajos varios', nullif(a.datos->>'tota6', '')::numeric)) g(orden, seccion, titulo, total)
      where a.numero = p_anterior and g.total > 0
        and not exists (select 1 from public.presupuestos_anteriores_items i where i.numero = p_anterior and i.seccion = g.seccion);
    end if;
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
notify pgrst, 'reload schema';

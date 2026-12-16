-- ERP Autobody · Fase 2 · complementos (aplicados 15-dic-2026)

-- erp_f2_estados_orden
alter type "OrderStatus" add value if not exists 'PENDIENTE_ASEGURADORA' after 'EN_EVALUACION';
alter type "OrderStatus" add value if not exists 'APROBACION_CLIENTE' after 'PENDIENTE_ASEGURADORA';
alter type "OrderStatus" add value if not exists 'EN_PRODUCCION' after 'ESPERANDO_REPUESTOS';
alter type "OrderStatus" add value if not exists 'PERDIDA_TOTAL';
alter type "OrderStatus" add value if not exists 'ANULADO';

-- erp_f2_firmas: bucket privado de firmas del check-in
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('firmas', 'firmas', false, 204800, array['image/png']) on conflict (id) do nothing;
create policy "firmas_personal_lee" on storage.objects for select to authenticated
  using (bucket_id = 'firmas' and (select public.es_personal()));
create policy "firmas_recepcion_sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'firmas' and (select public.tiene_rol('RECEPCIONISTA','VENTAS')));

-- erp_f2_personal_inicial: employees.area + 33 trabajadores del archivo PERSONAL.xlsx (M&T AUTOBODY SAC)
--   y función tecnicos_planta() (responsables de producción, sin sueldos)

-- erp_f2_grant_cliente_vehiculo
grant execute on function public._cliente_vehiculo(jsonb, jsonb) to authenticated;
grant execute on function public.rol_actual() to authenticated;
grant execute on function public.es_personal() to authenticated;

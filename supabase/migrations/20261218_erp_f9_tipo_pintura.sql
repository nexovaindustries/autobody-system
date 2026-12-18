-- =====================================================================
-- Autobody ERP · F9: tipo de pintura en la proforma
-- Sólido, metálico o tricapa. El tricapa cuesta 25% más por paño (la tarifa que se guarda en cada
-- línea ya viene recargada desde la proforma). Aquí solo se registra el tipo para imprimirlo y consultarlo.
-- =====================================================================
alter table public.quotations add column if not exists tipo_pintura text not null default 'SOLIDO';
do $$ begin
  alter table public.quotations add constraint quotations_tipo_pintura_chk check (tipo_pintura in ('SOLIDO', 'METALICO', 'TRICAPA'));
exception when duplicate_object then null; end $$;

-- crear_proforma guarda el tipo de pintura que manda la proforma
do $$
declare d text := pg_get_functiondef('public.crear_proforma(jsonb)'::regprocedure);
begin
  if position('tipo_pintura' in d) > 0 then return; end if;
  d := replace(d, 'fecha_entrega_estimada, tarifa_pano, tarifa_hora, formato)', 'fecha_entrega_estimada, tarifa_pano, tarifa_hora, formato, tipo_pintura)');
  d := replace(d, 'then 3 else 2 end);',
    'then 3 else 2 end, case when p->>''tipo_pintura'' in (''METALICO'', ''TRICAPA'') then p->>''tipo_pintura'' else ''SOLIDO'' end);');
  if position('tipo_pintura)' in d) = 0 or position('''TRICAPA'') then' in d) = 0 then
    raise exception 'crear_proforma cambió: no se pudo agregar tipo_pintura';
  end if;
  execute d;
end $$;

-- ERP · Fase 4: facturación electrónica SUNAT (envío directo, UBL 2.1 firmado RSA-SHA256).
-- El envío lo hace la Edge Function "sunat"; aquí: detalle de comprobantes, datos de envío, cola y almacenamiento.

-- 1) Datos que exige el XML y estado del envío
alter table public.invoices add column if not exists hora_emision text;
alter table public.invoices add column if not exists receptor_tipo_doc text;
alter table public.invoices add column if not exists receptor_direccion text;
alter table public.invoices add column if not exists forma_pago text not null default 'CONTADO';
alter table public.invoices add column if not exists cuotas jsonb;
alter table public.invoices add column if not exists fecha_vencimiento date;
alter table public.invoices add column if not exists detraccion_codigo text;
alter table public.invoices add column if not exists detraccion_porcentaje numeric(5,2);
alter table public.invoices add column if not exists detraccion_monto numeric(14,2);
alter table public.invoices add column if not exists orden_compra text;
alter table public.invoices add column if not exists placa text;
alter table public.invoices add column if not exists nc_codigo text;
alter table public.invoices add column if not exists sunat_codigo text;
alter table public.invoices add column if not exists sunat_descripcion text;
alter table public.invoices add column if not exists sunat_notas text[];
alter table public.invoices add column if not exists sunat_enviado_at timestamptz;
alter table public.invoices add column if not exists sunat_aceptado_at timestamptz;

do $$ begin
  alter table public.invoices add constraint invoices_forma_pago_check check (forma_pago in ('CONTADO', 'CREDITO'));
exception when duplicate_object then null; end $$;

create index if not exists invoices_sunat_cola_idx on public.invoices (sunat_estado, sunat_enviado_at) where sunat_estado in ('PENDIENTE', 'ENVIADO');

-- 2) Detalle (líneas) del comprobante
create table if not exists public.invoice_items (
  id bigint generated always as identity primary key,
  invoice_id text not null references public.invoices(id),
  item int not null,
  codigo text,
  descripcion text not null,
  unidad text not null default 'ZZ',
  cantidad numeric(14,4) not null check (cantidad > 0),
  valor_unitario numeric(16,6) not null,
  base numeric(14,2) not null,
  igv numeric(14,2) not null,
  total numeric(14,2) not null,
  unique (invoice_id, item)
);
alter table public.invoice_items enable row level security;
create policy cpe_items_lee on public.invoice_items for select to authenticated using ((select public.es_personal()));
create policy cpe_items_crea on public.invoice_items for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD', 'VENTAS')));
grant select, insert on public.invoice_items to authenticated;
create trigger invoice_items_no_borrar before delete on public.invoice_items for each row execute function public.prohibir_borrado();

-- 3) XML firmados y CDR: almacenamiento privado (solo los escribe la función de envío)
insert into storage.buckets (id, name, public) values ('cpe', 'cpe', false) on conflict (id) do nothing;
create policy "cpe_lee" on storage.objects for select to authenticated
  using (bucket_id = 'cpe' and (select public.tiene_rol('CONTABILIDAD', 'VENTAS', 'GERENCIA')));

-- 4) Configuración del envío (la clave del .pfx y la SOL van como secretos de la función, nunca aquí)
insert into public.settings (key, value) values ('sunat', jsonb_build_object(
  'detraccion', jsonb_build_object('codigo', '020', 'porcentaje', 12, 'minimo', 700, 'cuenta_bn', ''),
  'credito_dias', 30))
on conflict (key) do nothing;
update public.settings set value = value || jsonb_build_object('ubigeo', '040104', 'departamento', 'AREQUIPA', 'provincia', 'AREQUIPA', 'distrito', 'CERRO COLORADO',
  'direccion_fiscal', 'AV. AVIACION KM. 6')
where key = 'empresa' and not (value ? 'ubigeo');

-- 5) Emisión: numeración segura + detalle + asiento; el envío a SUNAT va en cola y no bloquea
create or replace function public.emitir_comprobante(p jsonb) returns json
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_tipo text := p->>'tipo';
  v_serie text;
  v_num int;
  v_id text := gen_random_uuid()::text;
  v_journal bigint;
  v_doc text := regexp_replace(coalesce(p->>'receptor_doc', ''), '\s', '', 'g');
  v_tdoc text;
  v_ref public.invoices%rowtype;
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  v_tc numeric := nullif(p->>'tipo_cambio', '')::numeric;
  v_fecha date := coalesce(nullif(p->>'fecha_emision', '')::date, (now() at time zone 'America/Lima')::date);
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  it jsonb;
  v_i int := 0;
  v_cant numeric; v_tot numeric(14,2); v_base numeric(14,2); v_igv numeric(14,2);
  s_base numeric(14,2) := 0; s_igv numeric(14,2) := 0; s_tot numeric(14,2) := 0;
  v_lineas jsonb := '[]'::jsonb;
  v_cfg jsonb := coalesce((select value from public.settings where key = 'sunat'), '{}'::jsonb);
  v_forma text := upper(coalesce(nullif(p->>'forma_pago', ''), 'CONTADO'));
  v_venc date;
  v_detr numeric(14,2);
  v_detr_pct numeric;
  v_cuotas jsonb;
  v_total_pen numeric;
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS') then raise exception 'Sin permiso para emitir comprobantes'; end if;
  if v_tipo not in ('01', '03', '07') then raise exception 'Tipo de comprobante % no soportado', v_tipo; end if;
  if v_moneda = 'USD' and coalesce(v_tc, 0) <= 0 then raise exception 'Falta el tipo de cambio'; end if;

  if v_tipo = '07' then
    select * into v_ref from public.invoices where id = p->>'referencia_id';
    if not found or v_ref.tipo not in ('01', '03') then raise exception 'La nota de crédito debe referir a una factura o boleta emitida'; end if;
    if coalesce(nullif(p->>'motivo', ''), '') = '' then raise exception 'Indique el motivo de la nota de crédito'; end if;
    if v_ref.moneda <> v_moneda then raise exception 'La nota de crédito va en la misma moneda que el comprobante (%)', v_ref.moneda; end if;
    -- El receptor es el del comprobante que se modifica
    v_doc := v_ref.receptor_doc;
  end if;

  -- Tipo de documento del receptor (catálogo 06)
  v_tdoc := case when v_doc ~ '^(10|15|17|20)[0-9]{9}$' then '6' when v_doc ~ '^[0-9]{8}$' then '1' when v_doc = '' then '0' else '4' end;
  if (v_tipo = '01' or (v_tipo = '07' and v_ref.tipo = '01')) and v_tdoc <> '6' then raise exception 'La factura requiere un RUC válido del cliente'; end if;

  -- Líneas: precio con IGV por línea; base e IGV salen de cada línea (los totales son la suma)
  if jsonb_array_length(v_items) = 0 then
    v_items := jsonb_build_array(jsonb_build_object('descripcion', coalesce(nullif(p->>'descripcion', ''), 'SERVICIO DE PLANCHADO Y PINTURA'),
      'cantidad', 1, 'precio', (p->>'total')::numeric, 'unidad', 'ZZ'));
  end if;
  for it in select * from jsonb_array_elements(v_items) loop
    v_i := v_i + 1;
    v_cant := coalesce(nullif(it->>'cantidad', '')::numeric, 1);
    if v_cant <= 0 then raise exception 'La cantidad de la línea % debe ser mayor a cero', v_i; end if;
    if coalesce(trim(it->>'descripcion'), '') = '' then raise exception 'La línea % no tiene descripción', v_i; end if;
    v_tot := round(v_cant * (it->>'precio')::numeric, 2);
    if v_tot <= 0 then raise exception 'El importe de la línea % debe ser mayor a cero', v_i; end if;
    v_base := round(v_tot / 1.18, 2);
    v_igv := v_tot - v_base;
    s_base := s_base + v_base; s_igv := s_igv + v_igv; s_tot := s_tot + v_tot;
    v_lineas := v_lineas || jsonb_build_object('item', v_i, 'codigo', nullif(it->>'codigo', ''), 'descripcion', upper(trim(it->>'descripcion')),
      'unidad', coalesce(nullif(it->>'unidad', ''), 'ZZ'), 'cantidad', v_cant, 'valor_unitario', round(v_base / v_cant, 6),
      'base', v_base, 'igv', v_igv, 'total', v_tot);
  end loop;

  v_total_pen := s_tot * case when v_moneda = 'USD' then v_tc else 1 end;
  if v_tipo = '03' and v_tdoc = '0' and v_total_pen >= 700 then raise exception 'Una boleta de S/ 700 o más requiere DNI o RUC del cliente'; end if;
  if v_tipo = '07' and s_tot > v_ref.total then raise exception 'La nota de crédito (%) no puede superar el comprobante (%)', s_tot, v_ref.total; end if;

  -- Detracción (solo facturas): importe en soles, redondeado a entero
  if v_tipo = '01' and coalesce((p->>'detraccion')::boolean, false) then
    v_detr_pct := coalesce(nullif(p->>'detraccion_porcentaje', '')::numeric, (v_cfg->'detraccion'->>'porcentaje')::numeric, 12);
    v_detr := round(v_total_pen * v_detr_pct / 100, 0);
  end if;

  -- Forma de pago (obligatoria en facturas). Crédito: cuotas por el neto (sin la detracción)
  if v_forma not in ('CONTADO', 'CREDITO') then raise exception 'Forma de pago no válida'; end if;
  if v_tipo = '01' and v_forma = 'CREDITO' then
    v_venc := coalesce(nullif(p->>'fecha_vencimiento', '')::date, v_fecha + coalesce((v_cfg->>'credito_dias')::int, 30));
    if v_venc <= v_fecha then raise exception 'El vencimiento debe ser posterior a la emisión'; end if;
    v_cuotas := jsonb_build_array(jsonb_build_object('monto',
      round(s_tot - coalesce(v_detr, 0) / case when v_moneda = 'USD' then v_tc else 1 end, 2), 'vence', v_venc));
  elsif v_tipo <> '01' then
    v_forma := 'CONTADO';
  end if;

  v_serie := coalesce(nullif(p->>'serie', ''), case v_tipo when '01' then 'F001' when '03' then 'B001'
                                                 else case when v_ref.tipo = '01' then 'FC01' else 'BC01' end end);
  v_num := public.siguiente_correlativo('CPE-' || v_tipo || '-' || v_serie)::int;

  v_journal := public.registrar_operacion(case when v_tipo = '07' then 'nota_credito_venta' else 'venta' end,
    jsonb_build_object('fecha', v_fecha,
      'glosa', case when v_tipo = '07' then 'NC ' else 'Venta ' end || v_serie || '-' || v_num || ' ' || coalesce(p->>'receptor_nombre', v_ref.receptor_nombre),
      'moneda', v_moneda, 'tipo_cambio', v_tc,
      'tercero', jsonb_build_object('doc', v_doc, 'nombre', coalesce(p->>'receptor_nombre', v_ref.receptor_nombre)),
      'documento', jsonb_build_object('tipo', v_tipo, 'serie', v_serie, 'numero', v_num::text),
      'importes', jsonb_build_object('base', s_base, 'igv', s_igv, 'total', s_tot),
      'origen', jsonb_build_object('tipo', 'invoice', 'id', v_id)));

  insert into public.invoices (id, tipo, serie, numero, fecha_emision, hora_emision, cliente_id, receptor_doc, receptor_tipo_doc, receptor_nombre,
    receptor_direccion, moneda, tipo_cambio, base, igv, total, cotizacion_id, orden_id, referencia_id, motivo, nc_codigo, journal_id,
    forma_pago, cuotas, fecha_vencimiento, detraccion_codigo, detraccion_porcentaje, detraccion_monto, orden_compra, placa, created_by)
  values (v_id, v_tipo, v_serie, v_num, v_fecha, to_char(now() at time zone 'America/Lima', 'HH24:MI:SS'),
    coalesce(nullif(p->>'cliente_id', ''), v_ref.cliente_id), v_doc, v_tdoc, coalesce(nullif(trim(p->>'receptor_nombre'), ''), v_ref.receptor_nombre, 'CLIENTES VARIOS'),
    coalesce(nullif(p->>'receptor_direccion', ''), v_ref.receptor_direccion), v_moneda, v_tc,
    s_base, s_igv, s_tot, nullif(p->>'cotizacion_id', ''), coalesce(nullif(p->>'orden_id', ''), v_ref.orden_id),
    nullif(p->>'referencia_id', ''), nullif(p->>'motivo', ''), case when v_tipo = '07' then coalesce(nullif(p->>'nc_codigo', ''), '01') end, v_journal,
    v_forma, v_cuotas, v_venc, case when v_detr is not null then coalesce(v_cfg->'detraccion'->>'codigo', '020') end, v_detr_pct, v_detr,
    nullif(p->>'orden_compra', ''), nullif(upper(p->>'placa'), ''), (select auth.uid())::text);

  insert into public.invoice_items (invoice_id, item, codigo, descripcion, unidad, cantidad, valor_unitario, base, igv, total)
  select v_id, (l->>'item')::int, l->>'codigo', l->>'descripcion', l->>'unidad', (l->>'cantidad')::numeric, (l->>'valor_unitario')::numeric,
         (l->>'base')::numeric, (l->>'igv')::numeric, (l->>'total')::numeric
  from jsonb_array_elements(v_lineas) l;

  return json_build_object('id', v_id, 'serie', v_serie, 'numero', v_num, 'journal_id', v_journal, 'total', s_tot);
end $$;

-- 6) Cola: la Edge Function valida la llamada programada con este secreto (guardado en Vault)
create or replace function public.sunat_cron_ok(p_clave text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'sunat_cron_secret' and decrypted_secret = p_clave);
$$;
revoke all on function public.sunat_cron_ok(text) from public, anon, authenticated;
grant execute on function public.sunat_cron_ok(text) to service_role;

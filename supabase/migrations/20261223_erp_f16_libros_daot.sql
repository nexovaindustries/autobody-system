-- =====================================================================
-- Autobody ERP · F16: libro caja y bancos, asientos diarios, diario simplificado y DAOT
--  * Libro caja y bancos: ingresos, egresos y detracciones, con su asiento (libro CB) y aplicados a los documentos.
--  * Asientos diarios (libro DI) con líneas libres; se corrigen revirtiendo y volviendo a registrar.
--  * PLE: Libro Diario de Formato Simplificado (050200) y su plan de cuentas (050400).
--  * DAOT: operaciones con terceros por proveedor y por cliente.
-- =====================================================================
create table if not exists public.caja_bancos (
  id text primary key default gen_random_uuid()::text,
  tipo text not null check (tipo in ('INGRESO', 'EGRESO', 'DETRACCION')),
  fecha date not null,
  cuenta text not null,
  moneda text not null default 'PEN' check (moneda in ('PEN', 'USD')),
  tipo_cambio numeric(10,4),
  tercero_doc text, tercero_nombre text,
  glosa text not null,
  medio text, operacion_numero text,
  total numeric(14,2) not null check (total > 0),
  origen_compra text references public.purchases(id),
  origen_caja text check (origen_caja in ('CHICA', 'RENDICION')),   -- nació en Caja chica: se corrige allá
  journal_id bigint references public.journal(id),
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO', 'ANULADO')),
  motivo_anulacion text,
  created_by text, created_at timestamptz not null default now()
);
create index if not exists caja_bancos_fecha on public.caja_bancos (fecha);
create table if not exists public.caja_bancos_docs (
  id bigint generated always as identity primary key,
  movimiento_id text not null references public.caja_bancos(id),
  purchase_id text references public.purchases(id),
  invoice_id text references public.invoices(id),
  cuenta text not null,
  descripcion text,
  monto numeric(14,2) not null check (monto > 0),          -- en la moneda del movimiento
  monto_doc numeric(14,2),                                  -- en la moneda del documento
  check (purchase_id is null or invoice_id is null)
);
alter table public.caja_movimientos add constraint caja_movimientos_caja_bancos_fkey foreign key (caja_bancos_id) references public.caja_bancos(id);
alter table public.caja_rendicion_gastos add constraint caja_rendicion_caja_bancos_fkey foreign key (caja_bancos_id) references public.caja_bancos(id);
-- Cuentas de caja chica y de lo entregado por rendir (se cambian aquí si Contabilidad usa otras)
update public.settings set value = '{"caja_chica": "10.2.1.001", "por_rendir": "16.8.1.002"}'::jsonb || value where key = 'cuentas_contables';
create index if not exists caja_bancos_docs_mov on public.caja_bancos_docs (movimiento_id);
create index if not exists caja_bancos_docs_compra on public.caja_bancos_docs (purchase_id);
create index if not exists caja_bancos_docs_venta on public.caja_bancos_docs (invoice_id);

alter table public.caja_bancos enable row level security;
alter table public.caja_bancos_docs enable row level security;
create policy conta_lee on public.caja_bancos for select to authenticated using ((select public.tiene_rol('CONTABILIDAD', 'GERENCIA')));
create policy conta_lee on public.caja_bancos_docs for select to authenticated using ((select public.tiene_rol('CONTABILIDAD', 'GERENCIA')));
revoke insert, update, delete, truncate on public.caja_bancos, public.caja_bancos_docs from anon, authenticated;
grant select on public.caja_bancos, public.caja_bancos_docs to authenticated;
create trigger auditoria_caja_bancos after insert or update on public.caja_bancos for each row execute function public.auditar();
create trigger caja_bancos_no_borrar before delete on public.caja_bancos for each row execute function public.prohibir_borrado();

-- Saldos por documento. saldo: en la moneda del documento (notas de crédito en negativo).
-- detraccion y detraccion_pendiente: siempre en soles.
create or replace function public._documentos_saldo(p_lado text, p_id text default null, p_doc text default null)
returns table (id text, tercero_doc text, tercero_nombre text, doc_tipo text, serie text, numero text, fecha date, vence date, moneda text, tipo_cambio numeric,
  total numeric, detraccion numeric, retencion numeric, pagado numeric, saldo numeric, detraccion_pendiente numeric, es_nc boolean)
language sql stable security definer set search_path = public as $$
  with d as (
    select p.id, s.ruc td, s.razon_social tn, p.doc_tipo, p.serie, p.numero, p.fecha_emision f, p.fecha_vencimiento v, p.moneda, p.tipo_cambio,
           p.total + coalesce(p.percepcion, 0) tot, coalesce(p.detraccion, 0) detr, coalesce(p.retencion, 0) ret, t.clase = 'NOTA_CREDITO' nc
    from public.purchases p join public.suppliers s on s.id = p.supplier_id join public.tipos_comprobante t on t.codigo = p.doc_tipo
    where p_lado = 'COMPRA' and p.estado <> 'ANULADA' and (p_id is null or p.id = p_id) and (p_doc is null or s.ruc = p_doc)
    union all
    select i.id, i.receptor_doc, i.receptor_nombre, i.tipo, i.serie, i.numero::text, i.fecha_emision, i.fecha_vencimiento, i.moneda, i.tipo_cambio,
           i.total, coalesce(i.detraccion_monto, 0), 0, i.tipo = '07'
    from public.invoices i
    where p_lado = 'VENTA' and i.estado = 'REGISTRADO' and i.sunat_estado <> 'RECHAZADO' and (p_id is null or i.id = p_id) and (p_doc is null or i.receptor_doc = p_doc)
  )
  select d.id, d.td, d.tn, d.doc_tipo, d.serie, d.numero, d.f, d.v, d.moneda, d.tipo_cambio,
         case when d.nc then -d.tot else d.tot end, d.detr, d.ret, coalesce(a.pag, 0),
         case when d.nc then -(d.tot - coalesce(a.pag, 0)) else d.tot - coalesce(a.pag, 0) end,
         greatest(d.detr - coalesce(a.detr, 0), 0), d.nc
  from d left join lateral (
    select sum(x.monto_doc) pag, sum(x.monto) filter (where b.tipo = 'DETRACCION' or b.cuenta = coalesce((select value->>'detracciones' from public.settings where key = 'cuentas_contables'), '10.4.2.001')) detr
    from public.caja_bancos_docs x join public.caja_bancos b on b.id = x.movimiento_id
    where b.estado = 'REGISTRADO' and (case when p_lado = 'COMPRA' then x.purchase_id else x.invoice_id end) = d.id) a on true;
$$;

create or replace function public.documentos_pendientes(p_lado text, p_doc text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.fecha, x.serie, x.numero), '[]'::jsonb)
          from public._documentos_saldo(p_lado, null, nullif(trim(p_doc), '')) x where x.saldo <> 0 or x.detraccion_pendiente > 0);
end $$;

-- p: { tipo, fecha, cuenta, moneda, tipo_cambio, tercero_doc, tercero_nombre, glosa, medio, operacion_numero, voucher, origen_compra,
--      docs: [{ purchase_id | invoice_id, monto } | { cuenta, descripcion, monto, lado? }] }
create or replace function public._registrar_caja_bancos(p jsonb) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v_id text := gen_random_uuid()::text; v_tipo text := p->>'tipo'; v_fecha date := nullif(p->>'fecha', '')::date;
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN'); v_tc numeric(10,4) := nullif(p->>'tipo_cambio', '')::numeric;
  v_cuenta text := nullif(p->>'cuenta', '');
  v_cfg jsonb := coalesce((select value from public.settings where key = 'cuentas_contables'), '{}'::jsonb);
  x jsonb; d record; v_monto numeric(14,2); v_md numeric(14,2); v_lado text; v_normal text; v_total numeric(14,2) := 0; v_lineas jsonb := '[]'::jsonb;
  v_docs jsonb := '[]'::jsonb; v_cta text; v_journal bigint; v_rate numeric;
  v_caja text := nullif(p->>'origen_caja', ''); v_chica text := coalesce(v_cfg->>'caja_chica', '10.2.1.001');
begin
  -- Así el saldo contable de caja chica y el de su libro no se separan
  if v_caja is null and v_chica <> coalesce(v_cfg->>'caja_efectivo', '10.1.1.001')
     and (v_cuenta = v_chica or exists (select 1 from jsonb_array_elements(coalesce(p->'docs', '[]'::jsonb)) y where y->>'cuenta' = v_chica)) then
    raise exception 'Los movimientos de caja chica se registran en Caja → Caja chica';
  end if;
  if v_tipo is null or v_tipo not in ('INGRESO', 'EGRESO', 'DETRACCION') then raise exception 'Tipo de movimiento no válido'; end if;
  if v_fecha is null then raise exception 'Falta la fecha'; end if;
  if v_cuenta is null or (v_cuenta !~ '^10' and v_caja is distinct from 'RENDICION') then raise exception 'Elija la cuenta de caja o banco (10)'; end if;
  if v_tipo = 'DETRACCION' and v_moneda <> 'PEN' then raise exception 'La detracción se paga en soles'; end if;
  if v_moneda = 'USD' and coalesce(v_tc, 0) <= 0 then raise exception 'Falta el tipo de cambio'; end if;
  if jsonb_array_length(coalesce(p->'docs', '[]'::jsonb)) = 0 then raise exception 'Agregue al menos un documento o una cuenta'; end if;
  v_normal := case when v_tipo = 'INGRESO' then 'H' else 'D' end;

  for x in select * from jsonb_array_elements(p->'docs') loop
    v_monto := round(nullif(x->>'monto', '')::numeric, 2);
    if coalesce(v_monto, 0) <= 0 then raise exception 'Hay una línea sin importe'; end if;
    v_lado := v_normal; v_md := null;
    if nullif(x->>'purchase_id', '') is not null or nullif(x->>'invoice_id', '') is not null then
      if nullif(x->>'purchase_id', '') is not null then
        if v_tipo = 'INGRESO' then raise exception 'Un ingreso se aplica a comprobantes de venta'; end if;
        perform 1 from public.purchases where id = x->>'purchase_id' for update;
        select * into d from public._documentos_saldo('COMPRA', x->>'purchase_id');
        v_cta := coalesce(v_cfg->>'por_pagar', '42.1.2.001');
      else
        if v_tipo <> 'INGRESO' then raise exception 'Un egreso se aplica a compras'; end if;
        perform 1 from public.invoices where id = x->>'invoice_id' for update;
        select * into d from public._documentos_saldo('VENTA', x->>'invoice_id');
        v_cta := coalesce(v_cfg->>'por_cobrar', '12.1.2.001');
      end if;
      if d.id is null then raise exception 'Un documento ya no está vigente'; end if;
      -- Importe en la moneda del documento
      v_rate := case when v_moneda = d.moneda then 1 when v_moneda = 'PEN' then 1 / coalesce(v_tc, d.tipo_cambio) else v_tc end;
      v_md := round(v_monto * v_rate, 2);
      -- Al convertir de moneda sobra o falta un céntimo: se cierra el saldo
      if v_moneda <> d.moneda and abs(v_md - abs(d.saldo)) <= 0.01 then v_md := abs(d.saldo); end if;
      if v_tipo = 'DETRACCION' and (d.es_nc or v_monto > d.detraccion_pendiente) then
        raise exception 'La detracción pendiente de %-% es S/ %', d.serie, d.numero, d.detraccion_pendiente;
      end if;
      if v_md > abs(d.saldo) then raise exception 'El saldo de %-% es % %', d.serie, d.numero, d.moneda, abs(d.saldo); end if;
      if d.es_nc then v_lado := case when v_lado = 'D' then 'H' else 'D' end; end if;
      v_lineas := v_lineas || jsonb_build_object('cuenta', v_cta, 'lado', v_lado, 'importe', v_monto, 'tercero_doc', d.tercero_doc, 'tercero_nombre', d.tercero_nombre,
        'doc_tipo', d.doc_tipo, 'doc_serie', d.serie, 'doc_numero', d.numero, 'glosa', x->>'descripcion');
    else
      if v_tipo = 'DETRACCION' then raise exception 'La detracción se aplica a una factura'; end if;
      v_cta := nullif(x->>'cuenta', '');
      if v_cta is null then raise exception 'Hay una línea sin cuenta'; end if;
      if x->>'lado' in ('D', 'H') then v_lado := x->>'lado'; end if;
      v_lineas := v_lineas || jsonb_build_object('cuenta', v_cta, 'lado', v_lado, 'importe', v_monto, 'tercero_doc', p->>'tercero_doc', 'tercero_nombre', coalesce(nullif(x->>'tercero_nombre', ''), p->>'tercero_nombre'), 'glosa', x->>'descripcion');
    end if;
    v_total := v_total + case when v_lado = v_normal then v_monto else -v_monto end;
    v_docs := v_docs || jsonb_build_object('purchase_id', x->>'purchase_id', 'invoice_id', x->>'invoice_id', 'cuenta', v_cta, 'descripcion', x->>'descripcion', 'monto', v_monto, 'monto_doc', v_md);
  end loop;
  if v_total <= 0 then raise exception 'El total del movimiento debe ser mayor a cero'; end if;
  if (select count(*) <> count(distinct coalesce(y->>'purchase_id', y->>'invoice_id')) from jsonb_array_elements(v_docs) y where coalesce(y->>'purchase_id', y->>'invoice_id', '') <> '') then
    raise exception 'Hay un documento repetido';
  end if;

  v_lineas := v_lineas || jsonb_build_object('cuenta', v_cuenta, 'lado', case when v_tipo = 'INGRESO' then 'D' else 'H' end, 'importe', v_total,
    'tercero_doc', p->>'tercero_doc', 'tercero_nombre', p->>'tercero_nombre');
  v_journal := public._crear_asiento(jsonb_build_object('libro', case when v_caja = 'RENDICION' then 'DI' else 'CB' end, 'fecha', v_fecha, 'numero', p->>'voucher', 'moneda', v_moneda, 'tipo_cambio', v_tc,
    'glosa', coalesce(nullif(trim(p->>'glosa'), ''), initcap(v_tipo) || ' ' || coalesce(p->>'tercero_nombre', '')), 'operacion', lower(v_tipo) || '_caja_bancos',
    'origen', jsonb_build_object('tipo', 'caja_bancos', 'id', v_id), 'lineas', v_lineas));
  insert into public.caja_bancos (id, tipo, fecha, cuenta, moneda, tipo_cambio, tercero_doc, tercero_nombre, glosa, medio, operacion_numero, total, origen_compra, origen_caja, journal_id, created_by)
  values (v_id, v_tipo, v_fecha, v_cuenta, v_moneda, v_tc, nullif(trim(p->>'tercero_doc'), ''), nullif(trim(p->>'tercero_nombre'), ''),
    coalesce(nullif(trim(p->>'glosa'), ''), initcap(v_tipo) || ' ' || coalesce(p->>'tercero_nombre', '')), nullif(p->>'medio', ''), nullif(trim(p->>'operacion_numero'), ''),
    v_total, nullif(p->>'origen_compra', ''), v_caja, v_journal, (select auth.uid())::text);
  insert into public.caja_bancos_docs (movimiento_id, purchase_id, invoice_id, cuenta, descripcion, monto, monto_doc)
  select v_id, nullif(y->>'purchase_id', ''), nullif(y->>'invoice_id', ''), y->>'cuenta', nullif(y->>'descripcion', ''), (y->>'monto')::numeric, (y->>'monto_doc')::numeric
  from jsonb_array_elements(v_docs) y;
  return v_id;
end $$;

create or replace function public._anular_caja_bancos(p_id text, p_motivo text, p_mismo_periodo boolean default false) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a public.caja_bancos%rowtype;
begin
  select * into a from public.caja_bancos where id = p_id for update;
  if not found or a.estado = 'ANULADO' then raise exception 'Movimiento no encontrado o ya anulado'; end if;
  perform public._revertir_asiento(a.journal_id, p_motivo, p_mismo_periodo);
  update public.caja_bancos set estado = 'ANULADO', motivo_anulacion = p_motivo where id = p_id;
end $$;

-- Asiento de un movimiento de caja chica, según lo que sea
create or replace function public._caja_chica_asiento(p_id bigint) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  m public.caja_movimientos%rowtype; v_cb text;
  v_cfg jsonb := coalesce((select value from public.settings where key = 'cuentas_contables'), '{}'::jsonb);
  v_chica text := coalesce(v_cfg->>'caja_chica', '10.2.1.001'); v_contra text;
begin
  select * into m from public.caja_movimientos where id = p_id;
  v_contra := case m.clase when 'TRANSFERENCIA' then coalesce(v_cfg->>'caja_efectivo', '10.1.1.001')
                           when 'MOVIMIENTO' then m.cuenta
                           else coalesce(v_cfg->>'por_rendir', '16.8.1.002') end;
  if m.clase = 'TRANSFERENCIA' and v_contra = v_chica then return; end if;
  if v_contra = v_chica then raise exception 'La cuenta contable no puede ser la misma caja chica'; end if;
  v_cb := public._registrar_caja_bancos(jsonb_build_object('origen_caja', 'CHICA', 'tipo', case when m.ingreso > 0 then 'INGRESO' else 'EGRESO' end, 'fecha', m.fecha,
    'cuenta', v_chica, 'tercero_nombre', m.persona, 'medio', 'EFECTIVO', 'glosa', 'Caja chica: ' || m.descripcion || coalesce(' · ' || m.persona, '') || coalesce(' · ' || m.placa, ''),
    'docs', jsonb_build_array(jsonb_build_object('purchase_id', m.purchase_id, 'cuenta', v_contra, 'monto', m.ingreso + m.egreso,
      'descripcion', m.descripcion || coalesce(' ' || nullif(concat_ws('-', m.serie, m.numero), ''), '')))));
  update public.caja_movimientos set caja_bancos_id = v_cb where id = p_id;
end $$;

-- Asiento de los gastos rendidos: cargan a su cuenta (o a la compra que pagan) y descargan lo entregado por rendir
create or replace function public._caja_chica_rendicion(p_fecha date, p_persona text, p_concepto text, p_gastos jsonb) returns text
language sql volatile security definer set search_path = public as $$
  select public._registrar_caja_bancos(jsonb_build_object('origen_caja', 'RENDICION', 'tipo', 'EGRESO', 'fecha', p_fecha,
    'cuenta', coalesce((select value->>'por_rendir' from public.settings where key = 'cuentas_contables'), '16.8.1.002'),
    'tercero_nombre', p_persona, 'glosa', 'Rendición de ' || p_persona || ': ' || p_concepto,
    'docs', (select jsonb_agg(jsonb_build_object('purchase_id', nullif(x->>'purchase_id', ''), 'cuenta', trim(x->>'cuenta'), 'monto', x->>'importe', 'tercero_nombre', trim(x->>'proveedor'),
      'descripcion', coalesce(nullif(trim(x->>'descripcion'), ''), 'Gasto') || coalesce(' ' || nullif(concat_ws('-', nullif(trim(x->>'serie'), ''), nullif(trim(x->>'numero'), '')), ''), '')
        || coalesce(' · ' || nullif(upper(trim(x->>'placa')), ''), ''))) from jsonb_array_elements(p_gastos) x)));
$$;
revoke execute on function public._caja_chica_asiento(bigint), public._caja_chica_rendicion(date, text, text, jsonb) from public, anon, authenticated;

-- Con p.id corrige un movimiento: anula el anterior y registra el nuevo
create or replace function public.registrar_caja_bancos(p jsonb) returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_viejo text := nullif(p->>'id', '');
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para el Libro caja y bancos'; end if;
  if v_viejo is not null then
    if exists (select 1 from public.caja_bancos where id = v_viejo and origen_caja is not null) then raise exception 'Este movimiento nació en Caja chica: corríjalo allá'; end if;
    if exists (select 1 from public.caja_bancos where id = v_viejo and origen_compra is not null) then raise exception 'Este pago nació con una compra: corríjalo desde Compras'; end if;
    perform public._anular_caja_bancos(v_viejo, 'Corrección del movimiento', true);
  end if;
  return public._registrar_caja_bancos(p - 'origen_compra' - 'origen_caja');
end $$;

create or replace function public.anular_caja_bancos(p_id text, p_motivo text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_compra text;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  if exists (select 1 from public.caja_bancos where id = p_id and origen_caja is not null) then raise exception 'Este movimiento nació en Caja chica: anúlelo allá'; end if;
  select origen_compra into v_compra from public.caja_bancos where id = p_id;
  perform public._anular_caja_bancos(p_id, p_motivo);
  if v_compra is not null then update public.purchases set afecta_caja = false, cuenta_caja = null where id = v_compra; end if;
end $$;

-- ---------- Asientos diarios ----------
create or replace function public.guardar_asiento(p jsonb) returns json
language plpgsql volatile security definer set search_path = public as $$
declare v_viejo bigint := nullif(p->>'id', '')::bigint; a public.journal%rowtype; v_id bigint; v_num int := nullif(p->>'numero', '')::int;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para registrar asientos'; end if;
  if v_viejo is not null then
    select * into a from public.journal where id = v_viejo for update;
    if not found or a.estado = 'ANULADO' or a.revierte_a is not null then raise exception 'El asiento no se puede modificar'; end if;
    if a.operacion is distinct from 'asiento_diario' then raise exception 'Solo se editan los asientos escritos a mano: los demás se corrigen desde su documento'; end if;
    if v_num = a.numero and (p->>'anio')::int = a.anio and (p->>'mes')::int = a.mes then v_num := null; end if;
  end if;
  v_id := public._crear_asiento((p - 'id') || jsonb_build_object('libro', 'DI', 'numero', v_num, 'operacion', 'asiento_diario', 'origen', null));
  if v_viejo is not null then perform public._revertir_asiento(v_viejo, 'Corrección del asiento', true); end if;
  return json_build_object('id', v_id, 'voucher', (select numero from public.journal where id = v_id));
end $$;

-- Documentos con movimiento en 12 / 42 / 46 de un tercero (o por número), con su saldo; incluye el sistema anterior
create or replace function public.buscar_documentos(p_doc text, p_texto text default '', p_solo_saldo boolean default true, p_limite int default 40)
returns table (cuenta text, tercero_doc text, tercero_nombre text, doc_tipo text, serie text, numero text, fecha date, saldo numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_doc text := nullif(trim(p_doc), ''); v_t text := upper(replace(replace(trim(coalesce(p_texto, '')), '%', ''), '_', ''));
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if v_doc is null and length(v_t) < 3 then return; end if;
  return query
  with ofi as (select distinct j.anio, j.mes from public.journal j),
  m as (
    select l.cuenta c, l.tercero_doc td, l.tercero_nombre tn, l.doc_tipo dt, upper(l.doc_serie) s, l.doc_numero n, j.fecha f, l.debe - l.haber v
    from public.journal_lines l join public.journal j on j.id = l.journal_id
    where l.cuenta ~ '^(12|42|46)' and l.doc_numero is not null and (v_doc is null or l.tercero_doc = v_doc)
      and (v_t = '' or upper(coalesce(l.doc_serie, '') || '-' || l.doc_numero) like '%' || v_t || '%')
    union all
    select x.cuen, x.ruc, null, x.tdoc, upper(x.seri), x.docu, coalesce(x.fdoc, x.fech), x.sdeb - x.shab
    from legado.contable x
    where x.cuen ~ '^(12|42|46)' and x.docu is not null and (v_doc is null or x.ruc = v_doc)
      and (v_t = '' or upper(coalesce(x.seri, '') || '-' || x.docu) like '%' || v_t || '%')
      and x.mes ~ '^\d+$' and x.tipo <> 'II' and not exists (select 1 from ofi o where o.anio::text = x.peri and o.mes = x.mes::int)
  )
  select m.c, m.td, max(m.tn), m.dt, m.s, m.n, min(m.f), sum(m.v) from m
  group by m.c, m.td, m.dt, m.s, m.n having not p_solo_saldo or sum(m.v) <> 0
  order by min(m.f) desc limit least(greatest(p_limite, 1), 200);
end $$;

-- Diario simplificado: cada asiento con el neto por cuenta de dos dígitos (la pantalla los pone en columnas)
create or replace function public.diario_simplificado(p_anio int, p_mes int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.fecha, x.libro, x.numero), '[]'::jsonb) from (
    select j.id, j.libro, j.numero, j.fecha, j.glosa, j.estado, j.operacion, sum(s.d) as debe, sum(s.h) as haber, jsonb_object_agg(s.c, s.d - s.h) as cuentas
    from public.journal j join (select l.journal_id, left(l.cuenta, 2) c, sum(l.debe) d, sum(l.haber) h from public.journal_lines l group by 1, 2) s on s.journal_id = j.id
    where j.anio = p_anio and (j.mes = p_mes or (p_mes = 1 and j.mes = 0)) group by j.id) x);
end $$;

-- PLE: el formato simplificado (5.2) y su plan (5.4) salen con la misma estructura del 5.1 y el 5.3
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ple_libro(int, int, text)'::regprocedure);
  n := replace(d, $q$if p_libro = '050300' then$q$, $q$if p_libro in ('050300', '050400') then$q$);
  n := replace(n, $q$not in ('050100', '060100')$q$, $q$not in ('050100', '050200', '060100')$q$);
  if n not like '%050400%' or n not like '%050200%' then raise exception 'ple_libro cambió: no se pudo ajustar'; end if;
  execute n;
end $$;

-- ---------- DAOT ----------
-- Un renglón por comprobante, sin IGV: lo cargado a 42/46 (compras) o 12 (ventas) menos la 40.1.1. Notas de crédito restan.
create or replace function public._daot_docs(p_anio int, p_tipo text)
returns table (doc text, nombre text, fecha date, comprobante text, voucher text, base numeric, igv numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with l as (select x.*, replace(x.cuenta, '.', '') c from public._conta_lineas(p_anio) x where x.tipo = case when p_tipo = 'COMPRAS' then 'RC' else 'RV' end),
  v as (
    select l.mes, l.voucher, l.fuente,
      max(l.ruc) filter (where l.c ~ case when p_tipo = 'COMPRAS' then '^4[2-6]' else '^1[2-6]' end) r,
      min(l.fecha) f,
      max(concat_ws(' ', l.tdoc, concat_ws('-', l.serie, l.documento))) filter (where l.c ~ case when p_tipo = 'COMPRAS' then '^4[2-6]' else '^1[2-6]' end) dd,
      sum(case when p_tipo = 'COMPRAS' then l.haber - l.debe else l.debe - l.haber end) filter (where l.c ~ case when p_tipo = 'COMPRAS' then '^4[2-6]' else '^1[2-6]' end) t,
      sum(case when p_tipo = 'COMPRAS' then l.debe - l.haber else l.haber - l.debe end) filter (where l.c like '4011%') i
    from l group by 1, 2, 3),
  -- Un comprobante corregido o anulado tiene varios asientos: se juntan y quedan en su neto
  n as (select v.r, coalesce(nullif(v.dd, ''), v.mes || '-' || v.voucher) dd, min(v.f) f, max(v.mes || '-' || v.voucher) vo, sum(coalesce(v.t, 0)) t, sum(coalesce(v.i, 0)) i
        from v group by 1, 2 having sum(coalesce(v.t, 0)) <> 0)
  select n.r, coalesce((select s.razon_social from public.suppliers s where s.ruc = n.r), (select t.razon from legado.terceros t where t.ruc = n.r limit 1),
           (select c.nombre from public.customers c where c.dni_ruc = n.r limit 1)),
         n.f, n.dd, n.vo, n.t - n.i, n.i, n.t
  from n;
$$;

create or replace function public.daot_resumen(p_anio int, p_tipo text, p_minimo numeric default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.base desc), '[]'::jsonb) from (
    select d.doc, max(d.nombre) as nombre, count(*) as comprobantes, sum(d.base) as base, sum(d.igv) as igv, sum(d.total) as total
    from public._daot_docs(p_anio, p_tipo) d group by d.doc having sum(d.base) > coalesce(p_minimo, 0)) x);
end $$;

create or replace function public.daot_detalle(p_anio int, p_tipo text, p_minimo numeric default 0, p_doc text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (with d as (select * from public._daot_docs(p_anio, p_tipo)),
    g as (select d.doc from d group by d.doc having sum(d.base) > coalesce(p_minimo, 0))
    select coalesce(jsonb_agg(to_jsonb(d) order by d.nombre, d.doc, d.fecha, d.voucher), '[]'::jsonb)
    from d where exists (select 1 from g where g.doc is not distinct from d.doc) and (nullif(p_doc, '') is null or d.doc = p_doc));
end $$;

revoke execute on function public._registrar_caja_bancos(jsonb), public._anular_caja_bancos(text, text, boolean), public._documentos_saldo(text, text, text),
  public._daot_docs(int, text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['documentos_pendientes(text,text)', 'registrar_caja_bancos(jsonb)', 'anular_caja_bancos(text,text)', 'guardar_asiento(jsonb)',
    'buscar_documentos(text,text,boolean,int)', 'diario_simplificado(int,int)', 'daot_resumen(int,text,numeric)', 'daot_detalle(int,text,numeric,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';

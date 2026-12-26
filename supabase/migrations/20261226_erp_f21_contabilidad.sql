-- =====================================================================
-- Autobody ERP · F21: cambios acordados con Contabilidad (reunión del 26-dic-2026)
--  1) Tipo de cambio diario con historial            2) Cuenta de amarre de clientes y proveedores
--  3) Voucher siempre automático                     4) Caja y bancos: anticipos, documentos anteriores e importación del banco
--  5) Compras desde SIRE                             6) Arqueos que se cuadran y resumen de todas las cajas
--  7) Reportes por nivel, analíticos, por documento, detracciones, registros y kardex
--  8) Límite diario y memoria de las consultas de RUC
-- =====================================================================

-- ---------- 1) Tipo de cambio ----------
create table if not exists public.tipos_cambio (
  fecha date primary key,
  compra numeric(8,4) not null check (compra > 0),
  venta numeric(8,4) not null check (venta >= compra),
  fuente text not null default 'MANUAL',
  created_by text,
  updated_at timestamptz not null default now()
);
alter table public.tipos_cambio enable row level security;
drop policy if exists personal_lee on public.tipos_cambio;
create policy personal_lee on public.tipos_cambio for select to authenticated using ((select public.es_personal()));
revoke all on public.tipos_cambio from anon, authenticated;
grant select on public.tipos_cambio to authenticated;
drop trigger if exists auditoria_tipos_cambio on public.tipos_cambio;
create trigger auditoria_tipos_cambio after update on public.tipos_cambio for each row execute function public.auditar();

insert into public.tipos_cambio (fecha, compra, venta, fuente)
select distinct on ((f.datos->>'fech')::date) (f.datos->>'fech')::date, (f.datos->>'comp')::numeric, (f.datos->>'vent')::numeric, 'SISTEMA ANTERIOR'
from legado.filas f
where f.tabla = 'tcambio' and f.datos->>'fech' ~ '^\d{4}-\d{2}-\d{2}' and (f.datos->>'comp')::numeric > 0 and (f.datos->>'vent')::numeric >= (f.datos->>'comp')::numeric
order by (f.datos->>'fech')::date, f.n desc
on conflict (fecha) do nothing;

/** Uno o muchos días. Lo que ya estaba igual no se toca. */
create or replace function public.tc_guardar(p_filas jsonb) returns json
language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; v_f date; v_c numeric; v_v numeric; a public.tipos_cambio%rowtype; n_new int := 0; n_upd int := 0; n_ig int := 0;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad registra el tipo de cambio'; end if;
  if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'No hay días que guardar'; end if;
  if jsonb_array_length(p_filas) > 5000 then raise exception 'Cargue hasta 5000 días por vez'; end if;
  for x in select * from jsonb_array_elements(p_filas) loop
    v_f := nullif(x->>'fecha', '')::date; v_c := round(nullif(x->>'compra', '')::numeric, 4); v_v := round(nullif(x->>'venta', '')::numeric, 4);
    if v_f is null then raise exception 'Hay un día sin fecha'; end if;
    if v_f > (now() at time zone 'America/Lima')::date + 1 then raise exception 'El % todavía no tiene tipo de cambio publicado', to_char(v_f, 'DD/MM/YYYY'); end if;
    if coalesce(v_c, 0) not between 1 and 20 or coalesce(v_v, 0) not between 1 and 20 then raise exception 'Revise el tipo de cambio del %', to_char(v_f, 'DD/MM/YYYY'); end if;
    if v_v < v_c then raise exception 'El % la venta (%) es menor que la compra (%)', to_char(v_f, 'DD/MM/YYYY'), v_v, v_c; end if;
    select * into a from public.tipos_cambio where fecha = v_f;
    if not found then
      insert into public.tipos_cambio (fecha, compra, venta, fuente, created_by) values (v_f, v_c, v_v, coalesce(nullif(x->>'fuente', ''), 'MANUAL'), (select auth.uid())::text);
      n_new := n_new + 1;
    elsif (a.compra, a.venta) is distinct from (v_c, v_v) then
      update public.tipos_cambio set compra = v_c, venta = v_v, fuente = coalesce(nullif(x->>'fuente', ''), 'MANUAL'), created_by = (select auth.uid())::text, updated_at = now() where fecha = v_f;
      n_upd := n_upd + 1;
    else n_ig := n_ig + 1; end if;
  end loop;
  return json_build_object('nuevos', n_new, 'cambiados', n_upd, 'iguales', n_ig);
end $$;

/** T.C. de una fecha: el de ese día o, si no hubo publicación, el último anterior (hasta 5 días). */
create or replace function public.tipo_cambio_fecha(p_fecha date) returns json
language sql stable security definer set search_path to 'public' as $$
  select case when public.es_personal() then (
    select json_build_object('fecha', t.fecha, 'compra', t.compra, 'venta', t.venta, 'exacto', t.fecha = p_fecha, 'vigente', p_fecha - t.fecha <= 5)
    from public.tipos_cambio t where t.fecha <= p_fecha order by t.fecha desc limit 1) end;
$$;

-- ---------- 2) Cuenta de amarre ----------
alter table public.suppliers add column if not exists cuenta_contable text;
alter table public.customers add column if not exists cuenta_contable text;
alter table public.suppliers drop constraint if exists suppliers_cuenta_contable_check;
alter table public.suppliers add constraint suppliers_cuenta_contable_check check (cuenta_contable ~ '^4[2-6]\.');
alter table public.customers drop constraint if exists customers_cuenta_contable_check;
alter table public.customers add constraint customers_cuenta_contable_check check (cuenta_contable ~ '^1[2-7]\.');

create or replace function public.validar_cuenta_amarre() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.cuenta_contable := nullif(trim(new.cuenta_contable), '');
  if new.cuenta_contable is not null and (tg_op = 'INSERT' or new.cuenta_contable is distinct from old.cuenta_contable) then
    -- Se consulta también desde recepción, que no elige cuentas: solo Contabilidad la cambia
    if (select auth.uid()) is not null and not public.tiene_rol('CONTABILIDAD') then raise exception 'La cuenta contable la asigna Contabilidad'; end if;
    if not exists (select 1 from public.accounts a where a.codigo = new.cuenta_contable and a.activa and a.acepta_movimiento) then
      raise exception 'La cuenta % no está en el plan o no recibe movimientos', new.cuenta_contable;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists suppliers_cuenta_amarre on public.suppliers;
create trigger suppliers_cuenta_amarre before insert or update of cuenta_contable on public.suppliers for each row execute function public.validar_cuenta_amarre();
drop trigger if exists customers_cuenta_amarre on public.customers;
create trigger customers_cuenta_amarre before insert or update of cuenta_contable on public.customers for each row execute function public.validar_cuenta_amarre();

/** Cuenta por cobrar o por pagar con la que quedó registrado un comprobante. */
create or replace function public._cuenta_documento(p_lado text, p_id text) returns text
language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    (select l.cuenta from public.journal_lines l
     where l.journal_id = case when p_lado = 'COMPRA' then (select p.journal_id from public.purchases p where p.id = p_id) else (select i.journal_id from public.invoices i where i.id = p_id) end
       and l.cuenta ~ case when p_lado = 'COMPRA' then '^4[2-6]' else '^1[2-7]' end and l.tercero_doc is not null
     order by l.debe + l.haber desc, l.item limit 1),
    (select value->>case when p_lado = 'COMPRA' then 'por_pagar' else 'por_cobrar' end from public.settings where key = 'cuentas_contables'),
    case when p_lado = 'COMPRA' then '42.1.2.001' else '12.1.2.001' end);
$$;

-- ---------- Plan de cuentas: las que trae el plan de la contadora y faltaban ----------
insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono)
select y.anio, v.c, v.n, v.t, v.nat, v.mov, true, array_length(string_to_array(v.c, '.'), 1), v.dc, case when v.dc is not null then '79.1.0.001' end
from (values
  ('13.1.3', 'FACTURAS POR COBRAR EN COBRANZA RELACIONADAS', 'ACTIVO', 'D', false, null),
  ('16.5.3.001', 'VENTA DE INMUEBLES, MAQUINARIA Y EQUIPO', 'ACTIVO', 'D', true, null),
  ('24.1.1.001', 'MATERIAS PRIMAS PARA PRODUCTOS MANUFACTURADOS', 'ACTIVO', 'D', true, null),
  ('33.6.2', 'EQUIPO DE COMUNICACIÓN', 'ACTIVO', 'D', false, null),
  ('58.2.0.001', 'RESERVA LEGAL', 'PATRIMONIO', 'A', true, null),
  ('70.1.5.200', 'MERCADERÍAS – OTRAS RELACIONADAS', 'INGRESO', 'A', true, null),
  ('79.2.1', 'GASTOS FINANCIEROS IMPUTABLES A CUENTAS DE COSTOS Y GASTOS', 'INGRESO', 'A', false, null),
  ('87.2.1', 'PARTICIPACIÓN DE LOS TRABAJADORES – DIFERIDA', 'RESULTADO', 'D', false, null),
  ('89.2.1', 'DETERMINACIÓN DEL RESULTADO DEL EJERCICIO - PÉRDIDA', 'RESULTADO', 'D', false, null),
  ('94.5.1.017', 'ADM OTRAS SUMINISTROS DIRECTOS', 'GASTO', 'D', true, '65.6.0.001')) v(c, n, t, nat, mov, dc)
cross join (select distinct anio from public.accounts where anio >= 2026) y
where v.dc is null or exists (select 1 from public.accounts d where d.anio = y.anio and d.codigo = v.dc)
on conflict do nothing;

-- Letras dañadas al traer el plan del sistema anterior (código de página 850)
update public.accounts set nombre = translate(nombre, 'µ¥Ö' || chr(144), 'ÁÑÍÉ') where anio >= 2026 and (nombre like '%µ%' or nombre like '%¥%' or nombre like '%Ö%' or nombre like '%' || chr(144) || '%');

-- ---------- 4) Caja y bancos ----------
-- Sin llave foránea a propósito: con dos relaciones entre las mismas tablas la web no podría leer el detalle. La cuida aplicar_anticipo().
alter table public.caja_bancos add column if not exists anticipo_doc_id bigint, add column if not exists lote text;
create index if not exists caja_bancos_anticipo on public.caja_bancos (anticipo_doc_id) where anticipo_doc_id is not null;
create index if not exists caja_bancos_lote on public.caja_bancos (lote) where lote is not null;
alter table public.caja_bancos drop constraint if exists caja_bancos_origen_caja_check;
alter table public.caja_bancos add constraint caja_bancos_origen_caja_check check (origen_caja = any (array['CHICA', 'RENDICION', 'ANTICIPO']));
alter table public.caja_bancos_docs add column if not exists lado text check (lado in ('D', 'H')), add column if not exists doc_tipo text, add column if not exists doc_serie text, add column if not exists doc_numero text;

/** Anticipos registrados en caja y bancos (12.2 / 42.2 y relacionadas) con lo que falta aplicar. */
create or replace function public._anticipos(p_lado text, p_id bigint default null)
returns table (id bigint, movimiento_id text, fecha date, cuenta text, tercero_doc text, tercero_nombre text, glosa text, operacion_numero text, moneda text, tipo_cambio numeric, monto numeric, aplicado numeric, saldo numeric, voucher text)
language sql stable security definer set search_path to 'public' as $$
  select x.id, b.id, b.fecha, x.cuenta, b.tercero_doc, b.tercero_nombre, b.glosa, b.operacion_numero, b.moneda, b.tipo_cambio, x.monto, coalesce(a.t, 0), x.monto - coalesce(a.t, 0),
         j.libro || '-' || lpad(j.numero::text, 4, '0')
  from public.caja_bancos_docs x join public.caja_bancos b on b.id = x.movimiento_id left join public.journal j on j.id = b.journal_id
  left join lateral (select sum(c.total) t from public.caja_bancos c where c.anticipo_doc_id = x.id and c.estado = 'REGISTRADO') a on true
  where b.estado = 'REGISTRADO' and b.origen_caja is distinct from 'ANTICIPO' and x.purchase_id is null and x.invoice_id is null and x.doc_numero is null
    and case when p_lado = 'COMPRA' then b.tipo = 'EGRESO' and x.cuenta ~ '^4[23]\.2' and coalesce(x.lado, 'D') = 'D'
             else b.tipo = 'INGRESO' and x.cuenta ~ '^1[23]\.2' and coalesce(x.lado, 'H') = 'H' end
    and (p_id is null or x.id = p_id);
$$;

create or replace function public.anticipos_pendientes(p_lado text, p_doc text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(a) order by a.fecha, a.id), '[]'::jsonb) from public._anticipos(p_lado) a
          where a.saldo > 0 and (nullif(trim(p_doc), '') is null or a.tercero_doc = trim(p_doc)));
end $$;

/** Cancela comprobantes con un anticipo ya registrado. Asiento de diario: el anticipo contra la cuenta del comprobante. */
create or replace function public.aplicar_anticipo(p jsonb) returns text
language plpgsql security definer set search_path to 'public' as $$
declare a record; v_lado text := p->>'lado'; v_fecha date := nullif(p->>'fecha', '')::date; v_id text; v_total numeric;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para aplicar anticipos'; end if;
  if v_lado not in ('COMPRA', 'VENTA') then raise exception 'Lado no válido'; end if;
  perform 1 from public.caja_bancos_docs where id = (p->>'anticipo_id')::bigint for update;
  select * into a from public._anticipos(v_lado, (p->>'anticipo_id')::bigint);
  if a.id is null then raise exception 'El anticipo ya no está vigente'; end if;
  if v_fecha is null then raise exception 'Falta la fecha'; end if;
  if v_fecha < a.fecha then raise exception 'El anticipo es del %: no se aplica en una fecha anterior', to_char(a.fecha, 'DD/MM/YYYY'); end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'docs', '[]'::jsonb)) x where coalesce(x->>'purchase_id', x->>'invoice_id', '') = '') then raise exception 'Un anticipo se aplica a comprobantes'; end if;
  v_id := public._registrar_caja_bancos(jsonb_build_object('origen_caja', 'ANTICIPO', 'anticipo_doc_id', a.id, 'tipo', case when v_lado = 'COMPRA' then 'EGRESO' else 'INGRESO' end,
    'fecha', v_fecha, 'cuenta', a.cuenta, 'moneda', a.moneda, 'tipo_cambio', coalesce(nullif(p->>'tipo_cambio', ''), a.tipo_cambio::text),
    'tercero_doc', a.tercero_doc, 'tercero_nombre', a.tercero_nombre, 'glosa', coalesce(nullif(trim(p->>'glosa'), ''), 'Aplicación de anticipo ' || a.voucher || coalesce(' ' || a.tercero_nombre, '')), 'docs', p->'docs'));
  select total into v_total from public.caja_bancos where id = v_id;
  if v_total > a.saldo then raise exception 'El anticipo tiene % % por aplicar', a.moneda, a.saldo; end if;
  return v_id;
end $$;

/** Documentos del sistema anterior con saldo a la última fecha traída, menos lo ya pagado aquí. */
create or replace function public.pendientes_anteriores(p_lado text, p_doc text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_doc text := nullif(trim(p_doc), ''); v_re text := case when p_lado = 'COMPRA' then '^4[2-6]' else '^1[23]' end; v_peri text; v_sg int := case when p_lado = 'COMPRA' then -1 else 1 end;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if v_doc is null then return '[]'::jsonb; end if;
  -- Hecho el corte, esos documentos ya están en los asientos del año
  select max(peri) into v_peri from legado.contable where peri ~ '^\d{4}$';
  return (
    with m as (
      select c.cuen cta, c.tdoc dt, upper(coalesce(c.seri, '')) s, ltrim(c.docu, '0') n, coalesce(c.fdoc, c.fech) f, c.mone like 'US%' us, c.sdeb - c.shab v, c.ddeb - c.dhab me, true ant, c.docu nom
      from legado.contable c where c.peri = v_peri and c.ruc = v_doc and c.cuen ~ v_re and coalesce(c.docu, '') <> '' and c.mes ~ '^\d+$'
        and not exists (select 1 from public.journal j where j.anio::text = c.peri and j.mes = c.mes::int and j.origen_tipo = 'LEGADO')
      union all
      select l.cuenta, l.doc_tipo, upper(coalesce(l.doc_serie, '')), ltrim(l.doc_numero, '0'), null, null, l.debe - l.haber, l.debe_me - l.haber_me, j.origen_tipo = 'LEGADO', l.doc_numero
      from public.journal_lines l join public.journal j on j.id = l.journal_id
      where l.tercero_doc = v_doc and l.cuenta ~ v_re and coalesce(l.doc_numero, '') <> ''
        and j.origen_tipo is distinct from 'purchase' and j.origen_tipo is distinct from 'invoice')
    select coalesce(jsonb_agg(jsonb_build_object('cuenta', z.cta, 'doc_tipo', z.dt, 'serie', z.s, 'numero', z.nom, 'fecha', z.f, 'moneda', case when z.us then 'USD' else 'PEN' end,
      'saldo', case when z.us then z.me * v_sg else z.v * v_sg end, 'saldo_pen', z.v * v_sg) order by z.f, z.s, z.n), '[]'::jsonb)
    from (select m.cta, m.dt, m.s, m.n, min(m.nom) filter (where m.ant) nom, min(m.f) f, bool_or(coalesce(m.us, false)) us, sum(m.v) v, sum(m.me) me from m
          group by 1, 2, 3, 4 having bool_or(m.ant) and sum(m.v) <> 0) z
    where case when z.us then z.me <> 0 else true end
      and not exists (select 1 from public.purchases p join public.suppliers s on s.id = p.supplier_id where p_lado = 'COMPRA' and p.estado <> 'ANULADA' and s.ruc = v_doc and p.doc_tipo = z.dt and p.serie = z.s and ltrim(p.numero, '0') = z.n));
end $$;

/** Movimientos del Excel del banco. Con p.simular solo dice qué haría. Lo repetido no se vuelve a registrar. */
create or replace function public.importar_banco(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  v_cuenta text := nullif(p->>'cuenta', ''); v_mon text := coalesce(nullif(p->>'moneda', ''), 'PEN'); v_sim boolean := coalesce((p->>'simular')::boolean, false);
  v_lote text := gen_random_uuid()::text; r record; v_out jsonb := '[]'::jsonb; v_est text; v_msg text; v_id text; v_contra text; v_tc numeric; v_rep int; v_pos int;
  v_me text := case when coalesce(nullif(p->>'moneda', ''), 'PEN') = 'USD' then '002' else '001' end; n_ok int := 0;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para importar movimientos del banco'; end if;
  if v_cuenta is null or v_cuenta !~ '^10' then raise exception 'Elija la cuenta del banco (10)'; end if;
  if jsonb_array_length(coalesce(p->'filas', '[]'::jsonb)) = 0 then raise exception 'El archivo no trae movimientos'; end if;
  if jsonb_array_length(p->'filas') > 2000 then raise exception 'Importe hasta 2000 movimientos por vez'; end if;
  perform pg_advisory_xact_lock(hashtext('importar_banco' || v_cuenta));
  -- Lo que ya estaba antes de empezar: dos movimientos iguales dentro del mismo archivo son dos movimientos
  create temp table if not exists t_banco (fecha date, tipo text, total numeric, op text) on commit drop;
  truncate t_banco;
  insert into t_banco select b.fecha, b.tipo, b.total, ltrim(coalesce(trim(b.operacion_numero), ''), '0') from public.caja_bancos b
  where b.cuenta = v_cuenta and b.moneda = v_mon and b.estado = 'REGISTRADO' and b.origen_caja is distinct from 'ANTICIPO';
  for r in
    select o.*, row_number() over (partition by o.f, o.t, o.m, o.op order by o.i) k, row_number() over (partition by o.f, o.t, o.m order by o.i) k2
    from (select z.o::int i, z.x, nullif(z.x->>'fecha', '')::date f, z.x->>'tipo' t, round(nullif(z.x->>'monto', '')::numeric, 2) m, ltrim(coalesce(trim(z.x->>'operacion'), ''), '0') op
          from jsonb_array_elements(p->'filas') with ordinality z(x, o)) o order by o.i
  loop
    v_est := 'NUEVO'; v_msg := null; v_id := null; v_tc := null;
    v_contra := coalesce(nullif(r.x->>'contra', ''), case when r.t = 'INGRESO' then '12.2.1.' else '42.2.1.' end || v_me);
    if v_mon = 'USD' then
      v_tc := coalesce(nullif(r.x->>'tipo_cambio', '')::numeric, (select t.venta from public.tipos_cambio t where t.fecha <= r.f and r.f - t.fecha <= 5 order by t.fecha desc limit 1));
    end if;
    select count(*) filter (where b.op = r.op and r.op <> ''), count(*) filter (where b.op = '' or r.op = '') into v_rep, v_pos from t_banco b where b.fecha = r.f and b.tipo = r.t and b.total = r.m;
    if r.k <= v_rep then v_est := 'REPETIDO'; v_msg := 'Ya está registrado con el mismo número de operación';
    elsif r.k2 <= v_pos and not coalesce((r.x->>'forzar')::boolean, false) then v_est := 'POSIBLE'; v_msg := 'Hay un movimiento del mismo día e importe sin número de operación';
    elsif r.f is null or coalesce(r.m, 0) <= 0 or r.t is null or r.t not in ('INGRESO', 'EGRESO') then v_est := 'ERROR'; v_msg := 'Falta la fecha o el importe';
    elsif v_mon = 'USD' and coalesce(v_tc, 0) <= 0 then v_est := 'ERROR'; v_msg := 'Falta el tipo de cambio del ' || to_char(r.f, 'DD/MM/YYYY');
    elsif not exists (select 1 from public.accounts a where a.codigo = v_contra and a.acepta_movimiento) then v_est := 'ERROR'; v_msg := 'La cuenta ' || v_contra || ' no está en el plan';
    elsif exists (select 1 from public.periodos q where q.anio = extract(year from r.f) and q.mes = extract(month from r.f) and q.estado = 'CERRADO') then v_est := 'ERROR'; v_msg := 'El período está cerrado';
    elsif not v_sim then
      begin
        v_id := public._registrar_caja_bancos(jsonb_build_object('tipo', r.t, 'fecha', r.f, 'cuenta', v_cuenta, 'moneda', v_mon, 'tipo_cambio', v_tc, 'medio', 'TRANSFERENCIA', 'lote', v_lote,
          'operacion_numero', trim(r.x->>'operacion'), 'glosa', coalesce(nullif(trim(r.x->>'concepto'), ''), 'Movimiento del banco'), 'tercero_doc', r.x->>'tercero_doc', 'tercero_nombre', r.x->>'tercero_nombre',
          'docs', jsonb_build_array(jsonb_build_object('cuenta', v_contra, 'monto', r.m, 'descripcion', left(trim(r.x->>'concepto'), 200)))));
        v_est := 'REGISTRADO'; n_ok := n_ok + 1;
      exception when others then v_est := 'ERROR'; v_msg := sqlerrm; end;
    end if;
    v_out := v_out || jsonb_build_object('i', r.i, 'estado', v_est, 'mensaje', v_msg, 'contra', v_contra, 'tipo_cambio', v_tc, 'id', v_id);
  end loop;
  return jsonb_build_object('lote', case when n_ok > 0 then v_lote end, 'registrados', n_ok, 'filas', v_out);
end $$;

/** Deshace una importación completa. Si un anticipo ya se aplicó, no deja. */
create or replace function public.anular_lote_banco(p_lote text, p_motivo text) returns int
language plpgsql security definer set search_path to 'public' as $$
declare m record; n int := 0;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  for m in select id from public.caja_bancos where lote = p_lote and estado = 'REGISTRADO' loop perform public._anular_caja_bancos(m.id, p_motivo); n := n + 1; end loop;
  if n = 0 then raise exception 'Esa importación ya no tiene movimientos vigentes'; end if;
  return n;
end $$;

-- ---------- 5) Compras desde SIRE ----------
/** Qué filas ya existen (aquí o en el sistema anterior) y qué cuenta de gasto usa siempre cada proveedor. */
create or replace function public.compras_revisar(p_filas jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para importar compras'; end if;
  return (
    with f as (select z.o::int i, z.x->>'ruc' ruc, z.x->>'doc_tipo' dt, upper(trim(z.x->>'serie')) s, ltrim(trim(z.x->>'numero'), '0') n from jsonb_array_elements(p_filas) with ordinality z(x, o)),
    r as (select distinct ruc from f),
    cta as (
      select r.ruc, coalesce(
        (select p.cuenta_gasto from public.purchases p join public.suppliers s on s.id = p.supplier_id where s.ruc = r.ruc and p.estado <> 'ANULADA' and p.cuenta_gasto is not null order by p.created_at desc limit 1),
        (select l.datos->>'cu26' from legado.filas l where l.tabla = 'sirecompras' and l.datos->>'ruc' = r.ruc and coalesce(l.datos->>'cu26', '') <> '' group by 1 order by count(*) desc, max(l.datos->>'peri') desc limit 1)) c
      from r)
    select coalesce(jsonb_agg(jsonb_build_object('i', f.i,
      'estado', case when exists (select 1 from public.purchases p join public.suppliers s on s.id = p.supplier_id where s.ruc = f.ruc and p.doc_tipo = f.dt and upper(p.serie) = f.s and ltrim(p.numero, '0') = f.n and p.estado <> 'ANULADA') then 'REGISTRADA'
                     when exists (select 1 from legado.contable c where c.tipo = 'RC' and c.ruc = f.ruc and c.tdoc = f.dt and upper(coalesce(c.seri, '')) = f.s and ltrim(c.docu, '0') = f.n) then 'ANTERIOR'
                     when (select count(*) from f g where (g.ruc, g.dt, g.s, g.n) = (f.ruc, f.dt, f.s, f.n) and g.i < f.i) > 0 then 'REPETIDA' else 'NUEVA' end,
      'cuenta', case when exists (select 1 from public.accounts a where a.codigo = cta.c and a.acepta_movimiento and a.activa) then cta.c end) order by f.i), '[]'::jsonb)
    from f left join cta on cta.ruc = f.ruc);
end $$;

/** Registra las compras una por una con guardar_compra: la que falla no detiene a las demás. */
create or replace function public.importar_compras(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare r record; v jsonb; v_out jsonb := '[]'::jsonb;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para importar compras'; end if;
  if jsonb_array_length(coalesce(p_filas, '[]'::jsonb)) not between 1 and 200 then raise exception 'Envíe entre 1 y 200 compras por vez'; end if;
  for r in select z.o::int i, z.x from jsonb_array_elements(p_filas) with ordinality z(x, o) loop
    begin
      v := public.guardar_compra(r.x - 'id')::jsonb;
      v_out := v_out || jsonb_build_object('i', r.i, 'ok', true, 'voucher', v->>'voucher');
    exception when others then v_out := v_out || jsonb_build_object('i', r.i, 'ok', false, 'mensaje', sqlerrm); end;
  end loop;
  return v_out;
end $$;

-- ---------- 6) Cajas ----------
alter table public.caja_arqueos add column if not exists cuadre text check (cuadre in ('AJUSTE', 'CORREGIDO')), add column if not exists cuadre_nota text,
  add column if not exists cuadre_mov bigint references public.caja_movimientos(id), add column if not exists cuadrado_por text, add column if not exists cuadrado_en timestamptz;
drop trigger if exists auditoria_caja_arqueos on public.caja_arqueos;
create trigger auditoria_caja_arqueos after update on public.caja_arqueos for each row execute function public.auditar();

/** Lleva a cero la diferencia de un arqueo: con un ajuste a la vista en el libro, o porque ya se registró lo que faltaba. */
create or replace function public.caja_cuadrar_arqueo(p_id bigint, p_modo text, p_nota text, p_cuenta text default null) returns numeric
language plpgsql security definer set search_path to 'public' as $$
declare a public.caja_arqueos%rowtype; v_mov bigint; v_dif numeric;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad cuadra una diferencia de caja'; end if;
  select * into a from public.caja_arqueos where id = p_id for update;
  if not found then raise exception 'Arqueo no encontrado'; end if;
  if a.diferencia = 0 then raise exception 'Este arqueo ya cuadró'; end if;
  if a.cuadre is not null and (a.cuadre_mov is null or exists (select 1 from public.caja_movimientos where id = a.cuadre_mov and estado = 'REGISTRADO')) then raise exception 'La diferencia de este arqueo ya se cuadró'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Explique la diferencia'; end if;
  if p_modo = 'AJUSTE' then
    v_mov := public.caja_guardar_movimiento(jsonb_build_object('caja', a.caja, 'fecha', a.fecha, 'cuenta', p_cuenta,
      'descripcion', case when a.diferencia > 0 then 'Sobrante' else 'Faltante' end || ' de arqueo del ' || to_char(a.fecha, 'DD/MM/YYYY') || ': ' || trim(p_nota),
      'ingreso', greatest(a.diferencia, 0), 'egreso', greatest(-a.diferencia, 0)));
  elsif p_modo = 'CORREGIDO' then
    -- Lo que se registró o anuló después del conteo tiene que explicar toda la diferencia
    v_dif := a.contado - public.caja_saldo(a.caja, a.fecha);
    if v_dif <> 0 then raise exception 'Con lo registrado hasta ahora todavía hay una diferencia de %', v_dif; end if;
  else raise exception 'Forma de cuadre no válida'; end if;
  update public.caja_arqueos set cuadre = p_modo, cuadre_nota = trim(p_nota), cuadre_mov = v_mov, cuadrado_por = (select auth.uid())::text, cuadrado_en = now() where id = p_id;
  return 0;
end $$;

/** Todas las cajas que la persona puede ver: resumen, movimientos, rendiciones y último arqueo. */
create or replace function public.caja_resumen(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (public._puede_caja('COBRANZAS_PEN', false) or public._puede_caja('CHICA', false)) then raise exception 'Sin permiso para ver las cajas'; end if;
  if p_hasta < p_desde then raise exception 'La fecha final es anterior a la inicial'; end if;
  return (
    with c as (select * from (values ('COBRANZAS_PEN', 1), ('COBRANZAS_USD', 2), ('CHICA', 3)) v(caja, o) where public._puede_caja(v.caja, false)),
    m as (
      select m.id, m.caja, m.clase, m.fecha, m.serie, m.numero, m.persona, m.placa, m.descripcion, m.ingreso, m.egreso, u.name usuario,
        m.caja <> 'CHICA' and m.ingreso > 0 and case when m.clase = 'COBRO' then p.invoice_id is null and not exists (select 1 from public.invoices i where i.orden_id = p.orden_id and i.estado = 'REGISTRADO')
                               when m.clase = 'MOVIMIENTO' then m.numero is null and not exists (select 1 from public.caja_arqueos q where q.cuadre_mov = m.id) else false end sin_comprobante
      from public.caja_movimientos m join c on c.caja = m.caja left join public.payments p on p.id = m.payment_id left join public.users u on u.id = m.created_by
      where m.estado = 'REGISTRADO' and m.clase <> 'SALDO_INICIAL' and m.fecha between p_desde and p_hasta)
    select jsonb_build_object(
      'cajas', (select jsonb_agg(jsonb_build_object('caja', c.caja,
          'inicial', (select coalesce(sum(x.ingreso - x.egreso), 0) from public.caja_movimientos x where x.caja = c.caja and x.estado = 'REGISTRADO' and (x.fecha < p_desde or (x.clase = 'SALDO_INICIAL' and x.fecha <= p_hasta))),
          'cobranzas', (select coalesce(sum(ingreso), 0) from m where m.caja = c.caja and clase = 'COBRO'),
          'otros_ingresos', (select coalesce(sum(ingreso), 0) from m where m.caja = c.caja and clase in ('MOVIMIENTO', 'DEVOLUCION')),
          'gastos', (select coalesce(sum(egreso), 0) from m where m.caja = c.caja and clase in ('MOVIMIENTO', 'REEMBOLSO')),
          'entregas', (select coalesce(sum(egreso), 0) from m where m.caja = c.caja and clase = 'ENTREGA'),
          'transferencias', (select coalesce(sum(ingreso - egreso), 0) from m where m.caja = c.caja and clase = 'TRANSFERENCIA'),
          'sin_comprobante', (select coalesce(sum(ingreso), 0) from m where m.caja = c.caja and sin_comprobante),
          'por_rendir', case when c.caja = 'CHICA' then (select coalesce(sum((e->>'pendiente')::numeric), 0) from jsonb_array_elements(public.caja_entregas(true)) e) else 0 end,
          'arqueo', (select to_jsonb(q) from (select a.id, a.fecha, a.contado, a.saldo_sistema, a.diferencia,
                       a.diferencia = 0 or (a.cuadre is not null and (a.cuadre_mov is null or exists (select 1 from public.caja_movimientos z where z.id = a.cuadre_mov and z.estado = 'REGISTRADO'))) cuadrado
                     from public.caja_arqueos a where a.caja = c.caja and a.fecha <= p_hasta order by a.fecha desc, a.id desc limit 1) q)) order by c.o) from c),
      'movimientos', (select coalesce(jsonb_agg(to_jsonb(z) order by z.fecha, z.id), '[]'::jsonb) from (
          select id, caja, clase, fecha, serie, numero, persona, placa, descripcion, ingreso, egreso, usuario, sin_comprobante, 0::numeric rendido from m
          union all
          select g.id, 'CHICA', 'RENDICION', g.fecha, g.serie, g.numero, coalesce(g.proveedor, e.persona), g.placa, g.descripcion || ' (rinde ' || e.persona || ')', 0, 0, null, false, g.importe
          from public.caja_rendicion_gastos g join public.caja_movimientos e on e.id = g.entrega_id
          where public._puede_caja('CHICA', false) and g.estado = 'REGISTRADO' and g.fecha between p_desde and p_hasta) z)));
end $$;

-- ---------- 7) Reportes ----------
/** Meses del año que todavía se leen del sistema anterior: con el primer asiento nuevo dejan de mostrarse. */
create or replace function public.meses_sistema_anterior(p_anio int) returns int[]
language sql stable security definer set search_path to 'public' as $$
  select case when public.tiene_rol('CONTABILIDAD', 'GERENCIA') then coalesce(array_agg(distinct c.mes::int order by c.mes::int), '{}') end from legado.contable c
  where c.peri = p_anio::text and c.mes ~ '^\d+$' and c.mes::int between 1 and 12 and not exists (select 1 from public.journal j where j.anio = p_anio and j.mes = c.mes::int);
$$;

/** Balance de comprobación al nivel pedido (1 = 2 dígitos … 4 = cuenta completa), desde el saldo de apertura. */
create or replace function public.conta_balance(p_anio int, p_desde int, p_hasta int, p_nivel int default 4) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_desde not between 1 and 12 or p_hasta not between p_desde and 12 then raise exception 'Rango de meses no válido'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('cuenta', g.c, 'nombre', public._conta_nombre(p_anio, g.c), 'inicial', g.i, 'debe', g.d, 'haber', g.h) order by g.c), '[]'::jsonb)
    from (select public._conta_nivel(l.cuenta, p_nivel) c, coalesce(sum(l.debe - l.haber) filter (where l.mes < p_desde), 0) i,
                 coalesce(sum(l.debe) filter (where l.mes >= p_desde), 0) d, coalesce(sum(l.haber) filter (where l.mes >= p_desde), 0) h
          from public._conta_lineas(p_anio) l where l.cuenta is not null and l.mes <= p_hasta group by 1) g
    where g.i <> 0 or g.d <> 0 or g.h <> 0);
end $$;

/** Explorador agrupado por nivel de cuenta. */
create or replace function public.conta_explorador_nivel(p_desde date, p_hasta date, p_nivel int, p_tipo text default null, p_cuenta text default null, p_buscar text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_b text := nullif(upper(trim(coalesce(p_buscar, ''))), '');
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_hasta < p_desde then raise exception 'La fecha final es anterior a la inicial'; end if;
  if p_hasta - p_desde > 800 then raise exception 'Elija un rango de hasta dos años'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('cuenta', g.c, 'nombre', public._conta_nombre(extract(year from p_hasta)::int, g.c), 'lineas', g.n, 'debe', g.d, 'haber', g.h, 'debe_me', g.dm, 'haber_me', g.hm) order by g.c), '[]'::jsonb)
    from (select public._conta_nivel(l.cuenta, p_nivel) c, count(*) n, sum(l.debe) d, sum(l.haber) h, sum(l.debe_me) dm, sum(l.haber_me) hm
          from generate_series(extract(year from p_desde)::int, extract(year from p_hasta)::int) a, lateral public._conta_lineas(a) l
          left join lateral (select s.razon_social r from public.suppliers s where s.ruc = l.ruc) s on true
          left join lateral (select c.nombre r from public.customers c where c.dni_ruc = l.ruc limit 1) cu on true
          left join lateral (select t.razon r from legado.terceros t where t.ruc = l.ruc limit 1) t on true
          where l.fecha between p_desde and p_hasta and (p_tipo is null or l.tipo = p_tipo) and (p_cuenta is null or l.cuenta like p_cuenta || '%')
            and (v_b is null or upper(concat_ws(' ', l.glosa, l.ruc, l.documento, l.serie, l.placa, l.voucher, coalesce(s.r, cu.r, t.r))) like '%' || v_b || '%')
          group by 1) g);
end $$;

/** Analítico (mayor) de cuentas, con o sin separar por RUC. Con p_detalle trae cada movimiento. */
create or replace function public.conta_analitico(p_anio int, p_desde int, p_hasta int, p_cuenta text, p_por_ruc boolean default true, p_ruc text default null, p_detalle boolean default false) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_c text := nullif(replace(trim(coalesce(p_cuenta, '')), '%', ''), ''); v_r text := nullif(upper(replace(trim(coalesce(p_ruc, '')), '%', '')), ''); v_n bigint;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_desde not between 1 and 12 or p_hasta not between p_desde and 12 then raise exception 'Rango de meses no válido'; end if;
  return (
    with b as (
      select l.*, case when p_por_ruc then coalesce(nullif(l.ruc, ''), '') else '' end rr from public._conta_lineas(p_anio) l
      where l.mes <= p_hasta and l.cuenta is not null and (v_c is null or l.cuenta like v_c || '%')),
    n as (select r.ruc, coalesce((select s.razon_social from public.suppliers s where s.ruc = r.ruc), (select c.nombre from public.customers c where c.dni_ruc = r.ruc limit 1), (select t.razon from legado.terceros t where t.ruc = r.ruc limit 1)) razon
          from (select distinct b.ruc from b where coalesce(b.ruc, '') <> '') r),
    f as (select b.*, n.razon from b left join n on n.ruc = b.ruc where v_r is null or b.ruc like v_r || '%' or upper(n.razon) like '%' || v_r || '%'),
    g as (select f.cuenta, f.rr, max(f.razon) filter (where p_por_ruc) razon, coalesce(sum(f.debe - f.haber) filter (where f.mes < p_desde), 0) ini, coalesce(sum(f.debe) filter (where f.mes >= p_desde), 0) d,
                 coalesce(sum(f.haber) filter (where f.mes >= p_desde), 0) h, sum(f.debe_me - f.haber_me) me, count(*) filter (where f.mes >= p_desde) n
          from f group by 1, 2)
    select jsonb_build_object(
      'resumen', (select coalesce(jsonb_agg(jsonb_build_object('cuenta', g.cuenta, 'nombre', public._conta_nombre(p_anio, g.cuenta), 'ruc', g.rr, 'razon', g.razon, 'inicial', g.ini, 'debe', g.d, 'haber', g.h, 'saldo', g.ini + g.d - g.h, 'saldo_me', g.me) order by g.cuenta, g.razon nulls first, g.rr), '[]'::jsonb)
                  from g where g.ini <> 0 or g.d <> 0 or g.h <> 0),
      'lineas', (select coalesce(sum(g.n), 0) from g),
      'detalle', case when p_detalle then (select coalesce(jsonb_agg(to_jsonb(z) order by z.cuenta, z.rr, z.o), '[]'::jsonb) from (
          select f.cuenta, f.rr, f.fecha, f.mes, f.tipo || '-' || f.voucher voucher, f.ruc, f.razon, nullif(concat_ws(' ', f.tdoc, nullif(concat_ws('-', nullif(f.serie, ''), nullif(f.documento, '')), '')), '') documento, f.glosa, f.debe, f.haber,
                 row_number() over w o, g.ini + sum(f.debe - f.haber) over w saldo
          from f join g on g.cuenta = f.cuenta and g.rr = f.rr where f.mes >= p_desde
          window w as (partition by f.cuenta, f.rr order by f.mes, f.fecha, f.tipo, f.voucher, f.debe desc, f.haber, f.documento, f.glosa rows unbounded preceding)
          order by f.cuenta, f.rr, o limit 20000) z) end));
end $$;

/** Cuentas por cobrar (12 y 13) o por pagar (42 a 46) por documento, con su saldo a una fecha. */
create or replace function public.conta_documentos(p_lado text, p_fecha date, p_buscar text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_b text := nullif(upper(replace(trim(coalesce(p_buscar, '')), '%', '')), ''); v_re text := case when p_lado = 'PAGAR' then '^4[2-6]' else '^1[23]' end; v_s int := case when p_lado = 'PAGAR' then -1 else 1 end;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (
    with g as (
      select l.cuenta, coalesce(l.ruc, '') ruc, coalesce(l.tdoc, '') tdoc, upper(coalesce(l.serie, '')) serie, ltrim(coalesce(l.documento, ''), '0') n, max(l.documento) documento,
             min(l.fecha) fecha, bool_or(l.moneda like 'US%') us, sum(l.debe - l.haber) * v_s saldo, sum(l.debe_me - l.haber_me) * v_s me
      from public._conta_lineas(extract(year from p_fecha)::int) l
      where l.cuenta ~ v_re and (l.mes = 0 or (l.fecha <= p_fecha and l.mes <= extract(month from p_fecha)))
      group by 1, 2, 3, 4, 5 having sum(l.debe - l.haber) <> 0),
    n as (select g.*, coalesce(case when p_lado <> 'PAGAR' then (select c.nombre from public.customers c where c.dni_ruc = g.ruc limit 1) end, (select s.razon_social from public.suppliers s where s.ruc = g.ruc), (select c.nombre from public.customers c where c.dni_ruc = g.ruc limit 1), (select t.razon from legado.terceros t where t.ruc = g.ruc limit 1), '') razon,
             (select p.fecha_vencimiento from public.purchases p join public.suppliers s on s.id = p.supplier_id where p_lado = 'PAGAR' and s.ruc = g.ruc and p.doc_tipo = g.tdoc and p.serie = g.serie and ltrim(p.numero, '0') = g.n and p.estado <> 'ANULADA' limit 1) vc,
             (select i.fecha_vencimiento from public.invoices i where p_lado <> 'PAGAR' and i.receptor_doc = g.ruc and i.tipo = g.tdoc and i.serie = g.serie and i.numero::text = g.n limit 1) vv from g)
    select coalesce(jsonb_agg(jsonb_build_object('cuenta', n.cuenta, 'ruc', n.ruc, 'razon', n.razon, 'tdoc', n.tdoc, 'serie', n.serie, 'documento', n.documento, 'fecha', n.fecha, 'vence', coalesce(n.vc, n.vv),
      'moneda', case when n.us then 'USD' else 'PEN' end, 'saldo', n.saldo, 'saldo_me', case when n.us then n.me end) order by n.razon, n.fecha, n.serie, n.n), '[]'::jsonb)
    from n where v_b is null or n.ruc like v_b || '%' or upper(n.razon) like '%' || v_b || '%' or n.serie || '-' || n.n like '%' || v_b || '%');
end $$;

/** Registro de ventas o de compras (en soles) entre dos períodos AAAAMM, por RUC, razón social o número. */
create or replace function public.conta_registro(p_lado text, p_desde int, p_hasta int, p_buscar text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_b text := nullif(upper(replace(trim(coalesce(p_buscar, '')), '%', '')), ''); v_c boolean := p_lado = 'COMPRA'; v_re text := case when p_lado = 'COMPRA' then '^4[2-6]' else '^1[2-6]' end;
begin
  if not (public.tiene_rol('CONTABILIDAD', 'GERENCIA') or (not v_c and public.tiene_rol('VENTAS'))) then raise exception 'Sin permiso'; end if;
  if p_hasta < p_desde or p_hasta / 100 - p_desde / 100 > 5 then raise exception 'Rango de períodos no válido'; end if;
  return (
    with l as (
      select y.a * 100 + x.mes per, x.*, replace(x.cuenta, '.', '') c from generate_series(p_desde / 100, p_hasta / 100) y(a), lateral public._conta_lineas(y.a) x
      where x.tipo = case when v_c then 'RC' else 'RV' end and y.a * 100 + x.mes between p_desde and p_hasta),
    v as (
      select l.per, l.voucher, max(l.ruc) filter (where l.c ~ v_re) ruc, max(l.tdoc) filter (where l.c ~ v_re) tdoc, max(l.serie) filter (where l.c ~ v_re) serie, max(l.documento) filter (where l.c ~ v_re) doc,
             min(l.fecha) f, coalesce(sum(case when v_c then l.haber - l.debe else l.debe - l.haber end) filter (where l.c ~ v_re), 0) t,
             coalesce(sum(case when v_c then l.debe - l.haber else l.haber - l.debe end) filter (where l.c like '40111%' or l.c like '4011%' and l.c not like '40113%'), 0) i,
             coalesce(sum(case when v_c then l.haber_me - l.debe_me else l.debe_me - l.haber_me end) filter (where l.c ~ v_re), 0) me, bool_or(l.moneda like 'US%') us, max(l.tc) tc
      from l group by 1, 2),
    -- Lo corregido o anulado se junta por comprobante y queda en su neto
    n as (select v.per, coalesce(v.ruc, '') ruc, v.tdoc, v.serie, coalesce(v.doc, v.voucher) doc, min(v.f) f, max(v.voucher) vo, sum(v.t) t, sum(v.i) i, sum(v.me) me, bool_or(v.us) us, max(v.tc) tc from v group by 1, 2, 3, 4, 5 having sum(v.t) <> 0),
    r as (select n.*, coalesce(case when not v_c then (select c.nombre from public.customers c where c.dni_ruc = n.ruc limit 1) end, (select s.razon_social from public.suppliers s where s.ruc = n.ruc), (select c.nombre from public.customers c where c.dni_ruc = n.ruc limit 1), (select t.razon from legado.terceros t where t.ruc = n.ruc limit 1), '') razon from n)
    select coalesce(jsonb_agg(jsonb_build_object('periodo', r.per, 'fecha', r.f, 'voucher', r.vo, 'tdoc', r.tdoc, 'serie', r.serie, 'documento', r.doc, 'ruc', r.ruc, 'razon', r.razon, 'base', r.t - r.i, 'igv', r.i, 'total', r.t,
      'moneda', case when r.us then 'USD' else 'PEN' end, 'tc', case when r.us then r.tc end, 'total_me', case when r.us then r.me end) order by r.per, r.f, r.serie, r.doc), '[]'::jsonb)
    from r where v_b is null or r.ruc like v_b || '%' or upper(r.razon) like '%' || v_b || '%' or upper(coalesce(r.serie, '') || '-' || r.doc) like '%' || v_b || '%');
end $$;

/** Detracciones de compras sin pagar: las de aquí y las que el sistema anterior dejó pendientes. */
create or replace function public.detracciones_por_pagar() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(z) order by z.fecha, z.razon), '[]'::jsonb) from (
    select 'NUEVO' origen, d.tercero_doc ruc, d.tercero_nombre razon, d.doc_tipo tdoc, d.serie, d.numero documento, d.fecha, d.moneda, d.total, d.detraccion, d.detraccion_pendiente pendiente
    from public._documentos_saldo('COMPRA') d where d.detraccion_pendiente > 0
    union all
    select 'ANTERIOR', c.ruc, (select t.razon from legado.terceros t where t.ruc = c.ruc limit 1), c.tdoc, c.seri, c.docu, max(coalesce(c.fdoc, c.fech)), case when bool_or(c.mone like 'US%') then 'USD' else 'PEN' end,
           case when bool_or(c.mone like 'US%') then sum(c.dhab - c.ddeb) else sum(c.shab - c.sdeb) end, max(c.detm), max(c.detm)
    from legado.contable c where c.tipo = 'RC' and c.detr = 'SI' and c.edet = 'P' and c.detm > 0 and c.cuen ~ '^4[2-6]' group by c.peri, c.mes, c.codi, c.ruc, c.tdoc, c.seri, c.docu) z);
end $$;

/** Existencias (cuentas 20 a 29) al cierre de cada mes; el mes 0 es la apertura, o sea el inventario de diciembre anterior. */
create or replace function public.pyg_existencias(p_anio int) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  return (with l as (select x.mes, x.cuenta, x.debe - x.haber v from public._conta_lineas(p_anio) x),
    u as (select coalesce(max(mes), 0) m from l)
    select jsonb_agg(jsonb_build_object('mes', g, 'saldo', case when g <= u.m then (select coalesce(sum(l.v), 0) from l where l.cuenta like '2%' and l.mes <= g) end) order by g) from generate_series(0, 12) g, u);
end $$;

/** Kardex valorizado a costo promedio móvil. Sin producto da el resumen de todos; con producto, cada movimiento. */
create or replace function public.kardex_valorizado(p_desde date, p_hasta date, p_part text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare m record; v_part text := ''; q numeric := 0; val numeric := 0; cu numeric := 0; c numeric; dq numeric; dv numeric; fd date; res jsonb := '[]'::jsonb; det jsonb := '[]'::jsonb;
  qi numeric := 0; vi numeric := 0; qe numeric := 0; ve numeric := 0; qs numeric := 0; vs numeric := 0; nom record;
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  for m in
    select * from (
      select i.part_id, (i.fecha at time zone 'America/Lima')::date f, i.fecha ts, i.id, i.tipo, i.cantidad, i.costo_unitario, i.documento, i.placa, i.nota, 0 z from public.inventory_movements i
      where (p_part is null or i.part_id = p_part) and (i.fecha at time zone 'America/Lima')::date <= p_hasta
      union all select '~', null, null, null, null, null, null, null, null, null, 1) x
    order by x.z, x.part_id, x.ts, x.id
  loop
    if m.part_id <> v_part then
      if v_part <> '' then
        select codigo, descripcion, unidad, grupo into nom from public.parts where id = v_part;
        if q <> 0 or qi <> 0 or qe <> 0 or qs <> 0 then
          res := res || jsonb_build_object('id', v_part, 'codigo', nom.codigo, 'descripcion', nom.descripcion, 'unidad', nom.unidad, 'grupo', nom.grupo, 'q_ini', qi, 'v_ini', round(vi, 2), 'q_ent', qe, 'v_ent', round(ve, 2), 'q_sal', qs, 'v_sal', round(vs, 2), 'q_fin', q, 'v_fin', round(val, 2), 'costo', round(cu, 4));
        end if;
      end if;
      v_part := m.part_id; q := 0; val := 0; cu := 0; qi := 0; vi := 0; qe := 0; ve := 0; qs := 0; vs := 0;
      exit when m.z = 1;
    end if;
    dq := case when m.tipo = 'SALIDA' then -m.cantidad else m.cantidad end;
    -- Las salidas van al costo promedio; una entrada sin costo toma el promedio vigente
    c := case when dq > 0 and coalesce(m.costo_unitario, 0) > 0 then m.costo_unitario when cu > 0 then cu else coalesce(m.costo_unitario, 0) end;
    dv := dq * c; q := q + dq; val := case when q = 0 then 0 else val + dv end;
    if q > 0 and val > 0 then cu := val / q; elsif c > 0 then cu := c; end if;
    fd := m.f;
    if fd < p_desde then qi := q; vi := val;
    else
      if dq >= 0 then qe := qe + dq; ve := ve + dv; else qs := qs - dq; vs := vs - dv; end if;
      if p_part is not null then
        det := det || jsonb_build_object('fecha', fd, 'tipo', m.tipo, 'documento', m.documento, 'placa', m.placa, 'nota', m.nota, 'cantidad', dq, 'costo', round(c, 4), 'valor', round(dv, 2), 'q', q, 'v', round(val, 2), 'cu', round(cu, 4));
      end if;
    end if;
  end loop;
  return jsonb_build_object('resumen', res, 'detalle', det);
end $$;

-- ---------- 8) Consulta de RUC ----------
create table if not exists public.ruc_consultas (ruc text primary key check (ruc ~ '^\d{11}$'), datos jsonb not null, consultado_en timestamptz not null default now());
create table if not exists public.ruc_uso (dia date primary key, consultas int not null default 0);
alter table public.ruc_consultas enable row level security;
alter table public.ruc_uso enable row level security;
revoke all on public.ruc_consultas, public.ruc_uso from anon, authenticated;
/** Aparta una consulta del cupo del día. Falso = se llegó al límite. Solo la llama la Edge Function "ruc". */
create or replace function public._ruc_reservar(p_limite int) returns boolean
language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  insert into public.ruc_uso as u (dia, consultas) values ((now() at time zone 'America/Lima')::date, 1)
  on conflict (dia) do update set consultas = u.consultas + 1 where u.consultas < p_limite returning consultas into n;
  return n is not null and n <= p_limite;
end $$;

-- ---------- Funciones que ya existían, con estos cambios ----------
CREATE OR REPLACE FUNCTION public._registrar_caja_bancos(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if v_cuenta is null or (v_cuenta !~ '^10' and coalesce(v_caja, '') not in ('RENDICION', 'ANTICIPO')) then raise exception 'Elija la cuenta de caja o banco (10)'; end if;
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
        v_cta := public._cuenta_documento('COMPRA', x->>'purchase_id');
      else
        if v_tipo <> 'INGRESO' then raise exception 'Un egreso se aplica a compras'; end if;
        perform 1 from public.invoices where id = x->>'invoice_id' for update;
        select * into d from public._documentos_saldo('VENTA', x->>'invoice_id');
        v_cta := public._cuenta_documento('VENTA', x->>'invoice_id');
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
      v_lineas := v_lineas || jsonb_build_object('cuenta', v_cta, 'lado', v_lado, 'importe', v_monto, 'tercero_doc', p->>'tercero_doc', 'tercero_nombre', coalesce(nullif(x->>'tercero_nombre', ''), p->>'tercero_nombre'), 'glosa', x->>'descripcion',
        -- Documento del sistema anterior que se está pagando o cobrando
        'doc_tipo', (select t.codigo from public.tipos_comprobante t where t.codigo = x->>'doc_tipo'), 'doc_serie', x->>'doc_serie', 'doc_numero', x->>'doc_numero');
    end if;
    v_total := v_total + case when v_lado = v_normal then v_monto else -v_monto end;
    v_docs := v_docs || jsonb_build_object('purchase_id', x->>'purchase_id', 'invoice_id', x->>'invoice_id', 'cuenta', v_cta, 'descripcion', x->>'descripcion', 'monto', v_monto, 'monto_doc', v_md,
      'lado', v_lado, 'doc_tipo', x->>'doc_tipo', 'doc_serie', x->>'doc_serie', 'doc_numero', x->>'doc_numero');
  end loop;
  if v_total <= 0 then raise exception 'El total del movimiento debe ser mayor a cero'; end if;
  if (select count(*) <> count(distinct coalesce(y->>'purchase_id', y->>'invoice_id')) from jsonb_array_elements(v_docs) y where coalesce(y->>'purchase_id', y->>'invoice_id', '') <> '') then
    raise exception 'Hay un documento repetido';
  end if;

  v_lineas := v_lineas || jsonb_build_object('cuenta', v_cuenta, 'lado', case when v_tipo = 'INGRESO' then 'D' else 'H' end, 'importe', v_total,
    'tercero_doc', p->>'tercero_doc', 'tercero_nombre', p->>'tercero_nombre');
  v_journal := public._crear_asiento(jsonb_build_object('libro', case when v_caja in ('RENDICION', 'ANTICIPO') then 'DI' else 'CB' end, 'fecha', v_fecha, 'moneda', v_moneda, 'tipo_cambio', v_tc,
    'glosa', coalesce(nullif(trim(p->>'glosa'), ''), initcap(v_tipo) || ' ' || coalesce(p->>'tercero_nombre', '')), 'operacion', lower(v_tipo) || '_caja_bancos',
    'origen', jsonb_build_object('tipo', 'caja_bancos', 'id', v_id), 'lineas', v_lineas));
  insert into public.caja_bancos (id, tipo, fecha, cuenta, moneda, tipo_cambio, tercero_doc, tercero_nombre, glosa, medio, operacion_numero, total, origen_compra, origen_caja, anticipo_doc_id, lote, journal_id, created_by)
  values (v_id, v_tipo, v_fecha, v_cuenta, v_moneda, v_tc, nullif(trim(p->>'tercero_doc'), ''), nullif(trim(p->>'tercero_nombre'), ''),
    coalesce(nullif(trim(p->>'glosa'), ''), initcap(v_tipo) || ' ' || coalesce(p->>'tercero_nombre', '')), nullif(p->>'medio', ''), nullif(trim(p->>'operacion_numero'), ''),
    v_total, nullif(p->>'origen_compra', ''), v_caja, nullif(p->>'anticipo_doc_id', '')::bigint, nullif(p->>'lote', ''), v_journal, (select auth.uid())::text);
  insert into public.caja_bancos_docs (movimiento_id, purchase_id, invoice_id, cuenta, descripcion, monto, monto_doc, lado, doc_tipo, doc_serie, doc_numero)
  select v_id, nullif(y->>'purchase_id', ''), nullif(y->>'invoice_id', ''), y->>'cuenta', nullif(y->>'descripcion', ''), (y->>'monto')::numeric, (y->>'monto_doc')::numeric,
         y->>'lado', nullif(y->>'doc_tipo', ''), nullif(y->>'doc_serie', ''), nullif(y->>'doc_numero', '')
  from jsonb_array_elements(v_docs) y;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public._anular_caja_bancos(p_id text, p_motivo text, p_mismo_periodo boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.caja_bancos%rowtype;
begin
  select * into a from public.caja_bancos where id = p_id for update;
  if not found or a.estado = 'ANULADO' then raise exception 'Movimiento no encontrado o ya anulado'; end if;
  if exists (select 1 from public.caja_bancos c join public.caja_bancos_docs x on x.id = c.anticipo_doc_id where x.movimiento_id = p_id and c.estado = 'REGISTRADO') then
    raise exception 'Este anticipo ya se aplicó a comprobantes: anule primero la aplicación';
  end if;
  perform public._revertir_asiento(a.journal_id, p_motivo, p_mismo_periodo);
  update public.caja_bancos set estado = 'ANULADO', motivo_anulacion = p_motivo where id = p_id;
end $function$;

CREATE OR REPLACE FUNCTION public.registrar_caja_bancos(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_viejo text := nullif(p->>'id', '');
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para el Libro caja y bancos'; end if;
  if v_viejo is not null then
    if exists (select 1 from public.caja_bancos where id = v_viejo and origen_caja = 'ANTICIPO') then raise exception 'La aplicación de un anticipo no se edita: anúlela y aplíquelo de nuevo'; end if;
    if exists (select 1 from public.caja_bancos where id = v_viejo and origen_caja is not null) then raise exception 'Este movimiento nació en Caja chica: corríjalo allá'; end if;
    if exists (select 1 from public.caja_bancos where id = v_viejo and origen_compra is not null) then raise exception 'Este pago nació con una compra: corríjalo desde Compras'; end if;
    perform public._anular_caja_bancos(v_viejo, 'Corrección del movimiento', true);
  end if;
  return public._registrar_caja_bancos(p - 'origen_compra' - 'origen_caja' - 'anticipo_doc_id' - 'lote' || jsonb_build_object('lote', (select lote from public.caja_bancos where id = v_viejo)));
end $function$;

CREATE OR REPLACE FUNCTION public.anular_caja_bancos(p_id text, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_compra text;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  if exists (select 1 from public.caja_bancos where id = p_id and origen_caja in ('CHICA', 'RENDICION')) then raise exception 'Este movimiento nació en Caja chica: anúlelo allá'; end if;
  select origen_compra into v_compra from public.caja_bancos where id = p_id;
  perform public._anular_caja_bancos(p_id, p_motivo);
  if v_compra is not null then update public.purchases set afecta_caja = false, cuenta_caja = null where id = v_compra; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.caja_anular_movimiento(p_id bigint, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.caja_movimientos%rowtype;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  select * into a from public.caja_movimientos where id = p_id for update;
  if not found or a.estado = 'ANULADO' then raise exception 'Movimiento no encontrado o ya anulado'; end if;
  if not public._puede_caja(a.caja, true) then raise exception 'Sin permiso'; end if;
  if a.clase = 'SALDO_INICIAL' then raise exception 'El saldo inicial se corrige, no se anula'; end if;
  if a.payment_id is not null then raise exception 'Viene de un cobro: anúlelo en Cobranzas'; end if;
  if a.transferencia is not null then
    -- Las dos puntas van juntas; quien envió puede deshacer el envío
    if exists (select 1 from public.caja_movimientos where transferencia = a.transferencia and egreso > 0 and not public._puede_caja(caja, true)) then raise exception 'Sin permiso sobre la caja de origen'; end if;
    perform public._anular_caja_bancos(m.caja_bancos_id, p_motivo) from public.caja_movimientos m where m.transferencia = a.transferencia and m.caja_bancos_id is not null;
    update public.caja_movimientos set estado = 'ANULADO', motivo_anulacion = p_motivo where transferencia = a.transferencia;
    return;
  end if;
  if a.clase = 'ENTREGA' then
    if exists (select 1 from public.caja_movimientos where entrega_id = p_id and estado = 'REGISTRADO')
       or exists (select 1 from public.caja_rendicion_gastos where entrega_id = p_id and estado = 'REGISTRADO') then
      raise exception 'La entrega ya tiene rendición: anule primero la rendición';
    end if;
  end if;
  if a.entrega_id is not null then raise exception 'Es parte de una rendición: anule la rendición'; end if;
  if a.caja_bancos_id is not null then perform public._anular_caja_bancos(a.caja_bancos_id, p_motivo); end if;
  update public.caja_movimientos set estado = 'ANULADO', motivo_anulacion = p_motivo where id = p_id;
end $function$;

CREATE OR REPLACE FUNCTION public.guardar_asiento(p jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_viejo bigint := nullif(p->>'id', '')::bigint; a public.journal%rowtype; v_id bigint;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Sin permiso para registrar asientos'; end if;
  if v_viejo is not null then
    select * into a from public.journal where id = v_viejo for update;
    if not found or a.estado = 'ANULADO' or a.revierte_a is not null then raise exception 'El asiento no se puede modificar'; end if;
    if a.operacion is distinct from 'asiento_diario' then raise exception 'Solo se editan los asientos escritos a mano: los demás se corrigen desde su documento'; end if;
  end if;
  v_id := public._crear_asiento((p - 'id' - 'numero') || jsonb_build_object('libro', 'DI', 'operacion', 'asiento_diario', 'origen', null));
  if v_viejo is not null then perform public._revertir_asiento(v_viejo, 'Corrección del asiento', true); end if;
  return json_build_object('id', v_id, 'voucher', (select numero from public.journal where id = v_id));
end $function$;

CREATE OR REPLACE FUNCTION public.guardar_compra(p jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_glosa text; v_journal bigint; v_firma text; v_caja boolean := coalesce((p->>'afecta_caja')::boolean, false);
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
    v_lineas := v_lineas || jsonb_build_object('cuenta', coalesce((select s.cuenta_contable from public.suppliers s where s.id = v_sup), v_cfg->>'por_pagar', '42.1.2.001'), 'lado', v_hh, 'importe', v_total + coalesce(v_perc, 0));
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
  end if;
  v_journal := public._crear_asiento(jsonb_build_object('anio', v_anio, 'mes', v_mes, 'libro', 'RC', 'fecha', v_fecha,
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
end $function$;

CREATE OR REPLACE FUNCTION public.registrar_operacion(p_operacion text, p jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_fecha date := coalesce((p->>'fecha')::date, (now() at time zone 'America/Lima')::date);
  v_anio int := extract(year from v_fecha)::int;
  v_mes int := extract(month from v_fecha)::int;
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  v_tc numeric(10,4) := case when coalesce(nullif(p->>'moneda', ''), 'PEN') = 'USD' then (p->>'tipo_cambio')::numeric else 1 end;
  v_libro text;
  v_doc_tipo text := p->'documento'->>'tipo';
  v_clase text;
  v_base numeric(14,2) := coalesce((p->'importes'->>'base')::numeric, 0);
  v_igv numeric(14,2) := coalesce((p->'importes'->>'igv')::numeric, 0);
  v_total numeric(14,2) := coalesce((p->'importes'->>'total')::numeric, 0);
  v_monto numeric(14,2) := coalesce((p->'importes'->>'monto')::numeric, 0);
  v_cfg jsonb := coalesce((select value from public.settings where key = 'cuentas_contables'), '{}'::jsonb);
  v_id bigint;
  v_item int := 0;
  t record;
  v_imp numeric(14,2);
  v_cuenta text;
  v_dest text;
  v_abono text;
  v_elegida text;
  v_total_pen numeric(14,2);
  v_igv_pen numeric(14,2);
  v_base_pen numeric(14,2);
  v_monto_pen numeric(14,2);
  v_pen numeric(14,2);
  v_ultimo int;
begin
  if p_operacion in ('cobro') then
    if not public.tiene_rol('CONTABILIDAD', 'RECEPCIONISTA', 'VENTAS') then raise exception 'Sin permiso para registrar cobros'; end if;
  elsif not public.tiene_rol('CONTABILIDAD') then
    raise exception 'Sin permiso para registrar operaciones contables';
  end if;

  if not exists (select 1 from public.plantillas_asiento where operacion = p_operacion) then
    raise exception 'Operación contable desconocida: %', p_operacion;
  end if;
  if v_moneda = 'USD' and coalesce(v_tc, 0) <= 0 then
    raise exception 'Falta el tipo de cambio para una operación en dólares';
  end if;

  v_libro := case
    when p_operacion in ('venta', 'nota_credito_venta') then 'RV'
    when p_operacion in ('compra', 'nota_credito_compra') then 'RC'
    else 'CB' end;

  if v_libro in ('RV', 'RC') then
    select clase into v_clase from public.tipos_comprobante where codigo = v_doc_tipo;
    if v_clase is null then
      raise exception 'Tipo de comprobante % no válido', coalesce(v_doc_tipo, '(vacío)');
    end if;
    if p_operacion like 'nota_credito_%' and v_clase <> 'NOTA_CREDITO' then
      raise exception 'El comprobante % no es una nota de crédito', v_doc_tipo;
    end if;
    if p_operacion in ('venta', 'compra') and v_clase = 'NOTA_CREDITO' then
      raise exception 'Una nota de crédito (%) no se registra como %', v_doc_tipo, p_operacion;
    end if;
    if v_base + v_igv <> v_total then
      raise exception 'Base (%) + IGV (%) no es igual al total (%)', v_base, v_igv, v_total;
    end if;
  elsif v_monto <= 0 then
    raise exception 'El monto debe ser mayor a cero';
  end if;

  if not exists (select 1 from public.accounts where anio = v_anio) then
    select max(anio) into v_ultimo from public.accounts where anio < v_anio;
    if v_ultimo is null then raise exception 'No hay plan de cuentas para %', v_anio; end if;
    insert into public.accounts (anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono)
    select v_anio, codigo, nombre, tipo, naturaleza, acepta_movimiento, activa, nivel, destino_cargo, destino_abono
    from public.accounts where anio = v_ultimo and activa;
  end if;

  v_total_pen := round(v_total * v_tc, 2);
  v_igv_pen := round(v_igv * v_tc, 2);
  v_base_pen := v_total_pen - v_igv_pen;
  v_monto_pen := round(v_monto * v_tc, 2);

  insert into public.periodos (anio, mes) values (v_anio, v_mes) on conflict do nothing;

  insert into public.journal (anio, mes, libro, numero, fecha, glosa, moneda, tipo_cambio, operacion, origen_tipo, origen_id, created_by)
  values (v_anio, v_mes, v_libro,
          public.siguiente_correlativo(format('ASI-%s-%s-%s', v_anio, lpad(v_mes::text, 2, '0'), v_libro))::int,
          v_fecha, coalesce(nullif(p->>'glosa', ''), p_operacion), v_moneda, v_tc, p_operacion,
          p->'origen'->>'tipo', p->'origen'->>'id', (select auth.uid())::text)
  returning id into v_id;

  for t in select * from public.plantillas_asiento where operacion = p_operacion order by item loop
    v_imp := case t.importe when 'base' then v_base when 'igv' then v_igv when 'total' then v_total else v_monto end;
    continue when coalesce(v_imp, 0) = 0;
    v_pen := case t.importe when 'base' then v_base_pen when 'igv' then v_igv_pen when 'total' then v_total_pen else v_monto_pen end;
    v_dest := null; v_abono := null;

    if t.cuenta = '{caja}' then
      v_cuenta := coalesce(nullif(p->>'cuenta_caja', ''), public.cuenta_caja('BANCO', v_moneda, null));
    elsif t.cuenta = '{ingreso}' then
      v_cuenta := coalesce(nullif(p->>'cuenta_ingreso', ''), v_cfg->>'ingreso_servicio', '70.4.1.001');
    elsif t.cuenta = '{gasto}' then
      v_elegida := coalesce(nullif(p->>'cuenta_gasto', ''), v_cfg->>'gasto_compra', '90.5.1.023');
      select destino_cargo, destino_abono into v_cuenta, v_abono
      from public.accounts where anio = v_anio and codigo = v_elegida;
      if v_cuenta is not null then
        v_dest := v_elegida;
      else
        v_cuenta := v_elegida;
      end if;
    elsif t.cuenta ~ '^12\.1' and nullif(p->>'cuenta_tercero', '') is not null then
      v_cuenta := p->>'cuenta_tercero';
    else
      v_cuenta := t.cuenta;
    end if;

    if left(v_cuenta, 1) = '6' and v_dest is null then
      select codigo, destino_abono into v_dest, v_abono from public.accounts
      where anio = v_anio and destino_cargo = v_cuenta and acepta_movimiento
      order by (codigo like '90%') desc, codigo limit 1;
    end if;

    v_item := v_item + 1;
    insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me,
      tercero_doc, tercero_nombre, doc_tipo, doc_serie, doc_numero, glosa)
    values (v_id, v_item, v_anio, v_cuenta,
      case when t.lado = 'D' then v_pen else 0 end,
      case when t.lado = 'H' then v_pen else 0 end,
      case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end,
      case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end,
      p->'tercero'->>'doc', p->'tercero'->>'nombre', nullif(v_doc_tipo, ''),
      p->'documento'->>'serie', p->'documento'->>'numero', t.glosa);

    if v_dest is not null then
      v_abono := coalesce(v_abono, '79.1.0.001');
      v_item := v_item + 1;
      insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, glosa)
      values (v_id, v_item, v_anio, v_dest,
        case when t.lado = 'D' then v_pen else 0 end, case when t.lado = 'H' then v_pen else 0 end,
        case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end, case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end,
        'Destino');
      v_item := v_item + 1;
      insert into public.journal_lines (journal_id, item, anio, cuenta, debe, haber, debe_me, haber_me, glosa)
      values (v_id, v_item, v_anio, v_abono,
        case when t.lado = 'H' then v_pen else 0 end, case when t.lado = 'D' then v_pen else 0 end,
        case when t.lado = 'H' and v_moneda = 'USD' then v_imp else 0 end, case when t.lado = 'D' and v_moneda = 'USD' then v_imp else 0 end,
        'Destino');
    end if;
  end loop;

  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.emitir_comprobante(p jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
    v_doc := v_ref.receptor_doc;
  end if;

  v_tdoc := case when v_doc ~ '^(10|15|17|20)[0-9]{9}$' then '6' when v_doc ~ '^[0-9]{8}$' then '1' when v_doc = '' then '0' else '4' end;
  if (v_tipo = '01' or (v_tipo = '07' and v_ref.tipo = '01')) and v_tdoc <> '6' then raise exception 'La factura requiere un RUC válido del cliente'; end if;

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

  if v_tipo = '01' and coalesce((p->>'detraccion')::boolean, false) then
    v_detr_pct := coalesce(nullif(p->>'detraccion_porcentaje', '')::numeric, (v_cfg->'detraccion'->>'porcentaje')::numeric, 12);
    v_detr := round(v_total_pen * v_detr_pct / 100, 0);
  end if;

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
      -- Cuenta de amarre del cliente; una nota de crédito usa la de su comprobante
      'cuenta_tercero', case when v_tipo = '07' then public._cuenta_documento('VENTA', v_ref.id)
        else (select c.cuenta_contable from public.customers c where c.dni_ruc = v_doc and v_doc <> '' and c.cuenta_contable is not null limit 1) end,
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
end $function$;

CREATE OR REPLACE FUNCTION public.dashboard_finanzas(p_anio integer)
 RETURNS TABLE(mes integer, ventas numeric, costo_variable numeric, costo_fijo numeric, ebitda numeric, depreciacion numeric, financiero numeric, otros_ingresos numeric, resultado numeric, compras numeric, facturas bigint, fuente text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.tiene_rol('GERENCIA', 'CONTABILIDAD') then raise exception 'Sin permiso'; end if;
  return query
  with m as (select * from public._dash_movimientos(p_anio)),
  r as (
    select m.mes,
      sum(case when public._dash_rubro(m.cuenta) = 'VENTAS' then -m.neto else 0 end) v,
      sum(case when public._dash_rubro(m.cuenta) = 'VARIABLE' then m.neto else 0 end) cv,
      sum(case when public._dash_rubro(m.cuenta) = 'FIJO' then m.neto else 0 end) cf,
      sum(case when public._dash_rubro(m.cuenta) = 'DEPRECIACION' then m.neto else 0 end) dep,
      sum(case when public._dash_rubro(m.cuenta) = 'FINANCIERO' then m.neto else 0 end) fin,
      sum(case when public._dash_rubro(m.cuenta) = 'OTROS_INGRESOS' then -m.neto else 0 end) oi,
      sum(case when m.libro = 'RC' and m.cuenta ~ '^4[23]' then -m.neto else 0 end) comp,
      count(distinct case when m.libro = 'RV' and m.cuenta ~ '^1[23]' then m.asiento end) fact
    from m group by m.mes
  ),
  meses as (select g::int mes from generate_series(1, 12) g)
  select ms.mes, round(coalesce(r.v, 0), 2), round(coalesce(r.cv, 0), 2), round(coalesce(r.cf, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0), 2),
         round(coalesce(r.dep, 0), 2), round(coalesce(r.fin, 0), 2), round(coalesce(r.oi, 0), 2),
         round(coalesce(r.v, 0) - coalesce(r.cv, 0) - coalesce(r.cf, 0) - coalesce(r.dep, 0) - coalesce(r.fin, 0) + coalesce(r.oi, 0), 2),
         round(coalesce(r.comp, 0), 2), coalesce(r.fact, 0),
         case when exists (select 1 from public.journal j where j.anio = p_anio and j.mes = ms.mes and j.libro <> 'AP') then 'OFICIAL'
              when r.mes is not null then 'ANTERIOR' end
  from meses ms left join r on r.mes = ms.mes
  order by ms.mes;
end $function$;

CREATE OR REPLACE FUNCTION public.buscar_documentos(p_doc text, p_texto text DEFAULT ''::text, p_solo_saldo boolean DEFAULT true, p_limite integer DEFAULT 40)
 RETURNS TABLE(cuenta text, tercero_doc text, tercero_nombre text, doc_tipo text, serie text, numero text, fecha date, saldo numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_doc text := nullif(trim(p_doc), ''); v_t text := upper(replace(replace(trim(coalesce(p_texto, '')), '%', ''), '_', ''));
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if v_doc is null and length(v_t) < 3 then return; end if;
  return query
  with ofi as (select distinct j.anio, j.mes from public.journal j),
  m as (
    select l.cuenta c, l.tercero_doc td, l.tercero_nombre tn, l.doc_tipo dt, upper(l.doc_serie) s, l.doc_numero n, j.fecha f, l.debe - l.haber v
    from public.journal_lines l join public.journal j on j.id = l.journal_id
    where l.cuenta ~ '^(12|13|42|43|46)' and l.doc_numero is not null and (v_doc is null or l.tercero_doc = v_doc)
      and (v_t = '' or upper(coalesce(l.doc_serie, '') || '-' || l.doc_numero) like '%' || v_t || '%')
    union all
    select x.cuen, x.ruc, null, x.tdoc, upper(x.seri), x.docu, coalesce(x.fdoc, x.fech), x.sdeb - x.shab
    from legado.contable x
    where x.cuen ~ '^(12|13|42|43|46)' and x.docu is not null and (v_doc is null or x.ruc = v_doc)
      and (v_t = '' or upper(coalesce(x.seri, '') || '-' || x.docu) like '%' || v_t || '%')
      and x.mes ~ '^\d+$' and x.tipo <> 'II' and not exists (select 1 from ofi o where o.anio::text = x.peri and o.mes = x.mes::int)
  )
  select m.c, m.td, max(m.tn), m.dt, m.s, m.n, min(m.f), sum(m.v) from m
  group by m.c, m.td, m.dt, m.s, m.n having not p_solo_saldo or sum(m.v) <> 0
  order by min(m.f) desc limit least(greatest(p_limite, 1), 200);
end $function$;

CREATE OR REPLACE FUNCTION public.conta_explorador(p_desde date, p_hasta date, p_tipo text DEFAULT NULL::text, p_cuenta text DEFAULT NULL::text, p_buscar text DEFAULT NULL::text, p_limite integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(tipo text, area text, mes integer, voucher text, placa text, cuenta text, ruc text, razon_social text, tdoc text, serie text, documento text, fecha date, debe numeric, haber numeric, debe_me numeric, haber_me numeric, glosa text, moneda text, tc numeric, usuario text, cuenta_nombre text, fuente text, total bigint, total_debe numeric, total_haber numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_b text := nullif(upper(trim(coalesce(p_buscar, ''))), '');
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_hasta < p_desde then raise exception 'La fecha final es anterior a la inicial'; end if;
  if p_hasta - p_desde > 800 then raise exception 'Elija un rango de hasta dos años'; end if;
  return query
  with l as (
    select x.* from generate_series(extract(year from p_desde)::int, extract(year from p_hasta)::int) a, lateral public._conta_lineas(a) x
  ),
  f as (
    select l.*, coalesce(s.razon_social, cu.nombre, t.razon) as razon
    from l
    left join public.suppliers s on s.ruc = l.ruc
    left join lateral (select c.nombre from public.customers c where c.dni_ruc = l.ruc limit 1) cu on true
    left join legado.terceros t on t.ruc = l.ruc
    where l.fecha between p_desde and p_hasta
      and (p_tipo is null or l.tipo = p_tipo)
      and (p_cuenta is null or l.cuenta like p_cuenta || '%')
      and (v_b is null or upper(concat_ws(' ', l.glosa, l.ruc, l.documento, l.serie, l.placa, l.voucher)) like '%' || v_b || '%'
           or upper(coalesce(s.razon_social, cu.nombre, t.razon, '')) like '%' || v_b || '%')
  )
  select f.tipo, f.area, f.mes, f.voucher, f.placa, f.cuenta, f.ruc, f.razon, f.tdoc, f.serie, f.documento, f.fecha,
         f.debe, f.haber, f.debe_me, f.haber_me, f.glosa, f.moneda, f.tc, f.usuario, public._conta_nombre(extract(year from f.fecha)::int, f.cuenta), f.fuente,
         count(*) over (), sum(f.debe) over (), sum(f.haber) over ()
  from f
  order by f.fecha, f.mes, f.tipo, f.voucher, f.debe desc, f.cuenta, f.haber, f.documento, f.glosa
  limit least(greatest(coalesce(p_limite, 200), 1), 5000) offset greatest(coalesce(p_offset, 0), 0);
end $function$;

-- ---------- Permisos ----------
do $$ declare r record; begin
  for r in select p.oid::regprocedure f, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['_cuenta_documento', '_anticipos', '_ruc_reservar', 'validar_cuenta_amarre', 'tc_guardar', 'tipo_cambio_fecha', 'anticipos_pendientes', 'aplicar_anticipo', 'pendientes_anteriores', 'importar_banco', 'anular_lote_banco', 'compras_revisar', 'importar_compras', 'caja_cuadrar_arqueo', 'caja_resumen', 'meses_sistema_anterior', 'conta_balance', 'conta_explorador_nivel', 'conta_analitico', 'conta_documentos', 'conta_registro', 'detracciones_por_pagar', 'pyg_existencias', 'kardex_valorizado']) loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.f);
    if r.n = any (array['tc_guardar', 'tipo_cambio_fecha', 'anticipos_pendientes', 'aplicar_anticipo', 'pendientes_anteriores', 'importar_banco', 'anular_lote_banco', 'compras_revisar', 'importar_compras', 'caja_cuadrar_arqueo', 'caja_resumen', 'meses_sistema_anterior', 'conta_balance', 'conta_explorador_nivel', 'conta_analitico', 'conta_documentos', 'conta_registro', 'detracciones_por_pagar', 'pyg_existencias', 'kardex_valorizado']) then execute format('grant execute on function %s to authenticated', r.f); end if;
  end loop;
end $$;
grant execute on function public._ruc_reservar(int) to service_role;
-- emitir_comprobante corre con los permisos de quien emite
grant execute on function public._cuenta_documento(text, text) to authenticated;
notify pgrst, 'reload schema';

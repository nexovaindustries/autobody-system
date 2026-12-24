-- =====================================================================
-- Autobody ERP · F15: cajas
--  * Tres cajas: cobranzas soles, cobranzas dólares y caja chica. Las de cobranzas son de manejo interno: NO generan asientos.
--  * Caja chica SÍ entra a contabilidad: cada movimiento y cada rendición genera su asiento (_caja_chica_asiento, en F16).
--  * Saldo inicial, movimientos, transferencias entre cajas, arqueos y entregas a rendir por persona.
--  * Los cobros dejan de generar asiento: el efectivo entra a la caja de cobranzas de su moneda; lo que va a la
--    contabilidad se registra en el Libro caja y bancos (F16).
-- =====================================================================
create table if not exists public.caja_movimientos (
  id bigint generated always as identity primary key,
  caja text not null check (caja in ('COBRANZAS_PEN', 'COBRANZAS_USD', 'CHICA')),
  clase text not null default 'MOVIMIENTO' check (clase in ('SALDO_INICIAL', 'MOVIMIENTO', 'COBRO', 'TRANSFERENCIA', 'ENTREGA', 'DEVOLUCION', 'REEMBOLSO')),
  fecha date not null,
  serie text, numero text, persona text, placa text,
  descripcion text not null,
  ingreso numeric(14,2) not null default 0,
  egreso numeric(14,2) not null default 0,
  transferencia uuid,
  entrega_id bigint references public.caja_movimientos(id),
  payment_id text references public.payments(id),
  cuenta text,                                             -- caja chica: contrapartida contable
  purchase_id text references public.purchases(id),        -- caja chica: compra registrada que se paga
  caja_bancos_id text,                                     -- caja chica: su registro contable (F16)
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO', 'ANULADO')),
  motivo_anulacion text,
  created_by text, created_at timestamptz not null default now(),
  check (ingreso >= 0 and egreso >= 0 and (ingreso = 0) <> (egreso = 0) or clase = 'SALDO_INICIAL')
);
create index if not exists caja_mov_caja_fecha on public.caja_movimientos (caja, fecha, id);
create unique index if not exists caja_un_saldo_inicial on public.caja_movimientos (caja) where clase = 'SALDO_INICIAL' and estado = 'REGISTRADO';

create table if not exists public.caja_rendicion_gastos (
  id bigint generated always as identity primary key,
  entrega_id bigint not null references public.caja_movimientos(id),
  fecha date not null, serie text, numero text, proveedor text, placa text,
  descripcion text not null,
  importe numeric(14,2) not null check (importe > 0),
  cuenta text, purchase_id text references public.purchases(id), caja_bancos_id text,
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO', 'ANULADO')),
  created_by text, created_at timestamptz not null default now()
);
create index if not exists caja_rend_entrega on public.caja_rendicion_gastos (entrega_id);

create table if not exists public.caja_arqueos (
  id bigint generated always as identity primary key,
  caja text not null check (caja in ('COBRANZAS_PEN', 'COBRANZAS_USD', 'CHICA')),
  fecha date not null,
  conteo jsonb not null default '{}'::jsonb,
  contado numeric(14,2) not null, saldo_sistema numeric(14,2) not null,
  diferencia numeric(14,2) generated always as (contado - saldo_sistema) stored,
  observacion text, created_by text, created_at timestamptz not null default now()
);

create or replace function public._puede_caja(p_caja text, p_escribir boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_caja = 'CHICA' then public.tiene_rol('CONTABILIDAD') else public.tiene_rol('CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA') end
      or (not p_escribir and public.tiene_rol('GERENCIA'));
$$;
revoke execute on function public._puede_caja(text, boolean) from public, anon;
grant execute on function public._puede_caja(text, boolean) to authenticated;

alter table public.caja_movimientos enable row level security;
alter table public.caja_rendicion_gastos enable row level security;
alter table public.caja_arqueos enable row level security;
create policy caja_lee on public.caja_movimientos for select to authenticated using (public._puede_caja(caja, false));
create policy caja_lee on public.caja_rendicion_gastos for select to authenticated using (public._puede_caja('CHICA', false));
create policy caja_lee on public.caja_arqueos for select to authenticated using (public._puede_caja(caja, false));
revoke insert, update, delete, truncate on public.caja_movimientos, public.caja_rendicion_gastos, public.caja_arqueos from anon, authenticated;
create trigger auditoria_caja_mov after insert or update on public.caja_movimientos for each row execute function public.auditar();
create trigger auditoria_caja_rend after insert or update on public.caja_rendicion_gastos for each row execute function public.auditar();
create trigger caja_mov_no_borrar before delete on public.caja_movimientos for each row execute function public.prohibir_borrado();
create trigger caja_arq_no_borrar before delete on public.caja_arqueos for each row execute function public.prohibir_borrado();

create or replace function public.caja_saldo(p_caja text, p_hasta date default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(ingreso - egreso), 0) from public.caja_movimientos
  where caja = p_caja and estado = 'REGISTRADO' and (p_hasta is null or fecha <= p_hasta) and public._puede_caja(p_caja, false);
$$;

-- Libro de una caja: la primera fila es el saldo inicial del rango y cada fila trae su saldo acumulado
create or replace function public.caja_libro(p_caja text, p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ini numeric; v_filas jsonb;
begin
  if not public._puede_caja(p_caja, false) then raise exception 'Sin permiso para ver esta caja'; end if;
  -- El saldo inicial cargado dentro del rango va arriba, no como movimiento
  select coalesce(sum(ingreso - egreso), 0) into v_ini from public.caja_movimientos
  where caja = p_caja and estado = 'REGISTRADO' and (fecha < p_desde or (clase = 'SALDO_INICIAL' and fecha <= p_hasta));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.fecha, x.id), '[]'::jsonb) into v_filas from (
    select m.id, m.clase, m.fecha, m.serie, m.numero, m.persona, m.placa, m.descripcion, m.ingreso, m.egreso, m.transferencia, m.entrega_id, m.payment_id, u.name as usuario, m.cuenta, m.purchase_id, j.libro || '-' || lpad(j.numero::text, 4, '0') as voucher,
           v_ini + sum(m.ingreso - m.egreso) over (order by m.fecha, m.id) as saldo
    from public.caja_movimientos m left join public.users u on u.id = m.created_by
    left join public.caja_bancos b on b.id = m.caja_bancos_id left join public.journal j on j.id = b.journal_id
    where m.caja = p_caja and m.estado = 'REGISTRADO' and m.clase <> 'SALDO_INICIAL' and m.fecha between p_desde and p_hasta) x;
  return jsonb_build_object('saldo_inicial', v_ini, 'filas', v_filas,
    'apertura', (select jsonb_build_object('fecha', fecha, 'monto', ingreso - egreso) from public.caja_movimientos where caja = p_caja and clase = 'SALDO_INICIAL' and estado = 'REGISTRADO'));
end $$;

create or replace function public.caja_guardar_movimiento(p jsonb) returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint; v_caja text := p->>'caja'; a public.caja_movimientos%rowtype;
  v_ing numeric(14,2) := coalesce(nullif(p->>'ingreso', '')::numeric, 0); v_egr numeric(14,2) := coalesce(nullif(p->>'egreso', '')::numeric, 0);
  v_clase text := case when coalesce((p->>'a_rendir')::boolean, false) then 'ENTREGA' else 'MOVIMIENTO' end;
  v_cuenta text := nullif(trim(p->>'cuenta'), ''); v_compra text := nullif(p->>'purchase_id', '');
begin
  if v_id is not null then
    select * into a from public.caja_movimientos where id = v_id for update;
    if not found or a.estado = 'ANULADO' then raise exception 'Movimiento no encontrado o anulado'; end if;
    if a.clase not in ('MOVIMIENTO', 'ENTREGA') then raise exception 'Este movimiento no se edita: anúlelo y regístrelo de nuevo'; end if;
    v_caja := a.caja;
  end if;
  if v_caja is null or v_caja not in ('COBRANZAS_PEN', 'COBRANZAS_USD', 'CHICA') then raise exception 'Caja no válida'; end if;
  if not public._puede_caja(v_caja, true) then raise exception 'Sin permiso para registrar en esta caja'; end if;
  if nullif(p->>'fecha', '') is null then raise exception 'Falta la fecha'; end if;
  if v_ing < 0 or v_egr < 0 or (v_ing = 0) = (v_egr = 0) then raise exception 'Escriba un ingreso o un egreso (solo uno)'; end if;
  if coalesce(trim(p->>'descripcion'), '') = '' then raise exception 'Falta la descripción'; end if;
  if v_clase = 'ENTREGA' then
    if v_caja <> 'CHICA' or v_egr = 0 then raise exception 'Las entregas a rendir son egresos de caja chica'; end if;
    if coalesce(trim(p->>'persona'), '') = '' then raise exception 'Indique a quién se le entrega el dinero'; end if;
  end if;
  if v_caja <> 'CHICA' or v_clase = 'ENTREGA' then v_cuenta := null; v_compra := null;
  elsif v_compra is not null then
    if v_egr = 0 then raise exception 'El pago de una compra es un egreso'; end if;
    v_cuenta := null;
  elsif v_cuenta is null then raise exception 'Elija la cuenta contable o la compra que se paga';
  end if;
  if v_id is not null then
    if (exists (select 1 from public.caja_movimientos where entrega_id = v_id and estado = 'REGISTRADO')
        or exists (select 1 from public.caja_rendicion_gastos where entrega_id = v_id and estado = 'REGISTRADO'))
       and (v_clase <> 'ENTREGA' or v_egr <> a.egreso) then raise exception 'La entrega ya tiene rendición: no se cambia su importe'; end if;
    if a.caja_bancos_id is not null then perform public._anular_caja_bancos(a.caja_bancos_id, 'Corrección del movimiento de caja chica', true); end if;
    update public.caja_movimientos set clase = v_clase, cuenta = v_cuenta, purchase_id = v_compra, caja_bancos_id = null, fecha = (p->>'fecha')::date, serie = nullif(upper(trim(p->>'serie')), ''), numero = nullif(trim(p->>'numero'), ''),
      persona = nullif(trim(p->>'persona'), ''), placa = nullif(upper(trim(p->>'placa')), ''), descripcion = trim(p->>'descripcion'), ingreso = v_ing, egreso = v_egr
    where id = v_id;
    if v_caja = 'CHICA' then perform public._caja_chica_asiento(v_id); end if;
    return v_id;
  end if;
  insert into public.caja_movimientos (caja, clase, fecha, serie, numero, persona, placa, descripcion, ingreso, egreso, cuenta, purchase_id, created_by)
  values (v_caja, v_clase, (p->>'fecha')::date, nullif(upper(trim(p->>'serie')), ''), nullif(trim(p->>'numero'), ''), nullif(trim(p->>'persona'), ''),
    nullif(upper(trim(p->>'placa')), ''), trim(p->>'descripcion'), v_ing, v_egr, v_cuenta, v_compra, (select auth.uid())::text) returning id into v_id;
  if v_caja = 'CHICA' then perform public._caja_chica_asiento(v_id); end if;
  return v_id;
end $$;

create or replace function public.caja_fijar_saldo_inicial(p_caja text, p_fecha date, p_monto numeric) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad fija el saldo inicial'; end if;
  if p_fecha is null or p_monto is null then raise exception 'Faltan la fecha o el monto'; end if;
  if exists (select 1 from public.caja_movimientos where caja = p_caja and estado = 'REGISTRADO' and clase <> 'SALDO_INICIAL' and fecha < p_fecha) then
    raise exception 'Hay movimientos anteriores a esa fecha: el saldo inicial va antes del primer movimiento';
  end if;
  update public.caja_movimientos set estado = 'ANULADO', motivo_anulacion = 'Saldo inicial corregido' where caja = p_caja and clase = 'SALDO_INICIAL' and estado = 'REGISTRADO';
  insert into public.caja_movimientos (caja, clase, fecha, descripcion, ingreso, egreso, created_by)
  values (p_caja, 'SALDO_INICIAL', p_fecha, 'Saldo inicial', greatest(p_monto, 0), greatest(-p_monto, 0), (select auth.uid())::text);
end $$;

-- p: { origen, destino, fecha, monto (en la moneda de origen), tipo_cambio, descripcion_salida, descripcion_entrada, persona }
create or replace function public.caja_transferir(p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  o text := p->>'origen'; d text := p->>'destino'; v_t uuid := gen_random_uuid(); v_tc numeric := nullif(p->>'tipo_cambio', '')::numeric;
  v_monto numeric(14,2) := nullif(p->>'monto', '')::numeric; v_dest numeric(14,2);
  v_sal text; v_ent text;
begin
  if o is null or d is null or o = d then raise exception 'Elija dos cajas distintas'; end if;
  -- Quien maneja cobranzas puede enviar a caja chica; sacar de una caja exige permiso sobre ella
  if not public._puede_caja(o, true) then raise exception 'Sin permiso para sacar dinero de esa caja'; end if;
  if coalesce(v_monto, 0) <= 0 then raise exception 'El monto debe ser mayor a cero'; end if;
  if nullif(p->>'fecha', '') is null then raise exception 'Falta la fecha'; end if;
  if (o = 'COBRANZAS_USD') <> (d = 'COBRANZAS_USD') then
    if coalesce(v_tc, 0) <= 0 then raise exception 'Falta el tipo de cambio'; end if;
    v_dest := round(case when o = 'COBRANZAS_USD' then v_monto * v_tc else v_monto / v_tc end, 2);
  else v_dest := v_monto; end if;
  v_sal := coalesce(nullif(trim(p->>'descripcion_salida'), ''), case d when 'CHICA' then 'A caja chica' when 'COBRANZAS_PEN' then 'A caja soles' else 'A caja dólares' end);
  v_ent := coalesce(nullif(trim(p->>'descripcion_entrada'), ''), case when d = 'CHICA' then 'De caja otros' when o = 'CHICA' then 'De caja chica' when o = 'COBRANZAS_PEN' then 'De caja soles' else 'De caja dólares' end);
  if v_monto <> v_dest then v_sal := v_sal || ' (T.C. ' || v_tc || ')'; v_ent := v_ent || ' (T.C. ' || v_tc || ')'; end if;
  insert into public.caja_movimientos (caja, clase, fecha, persona, descripcion, ingreso, egreso, transferencia, created_by) values
    (o, 'TRANSFERENCIA', (p->>'fecha')::date, nullif(trim(p->>'persona'), ''), v_sal, 0, v_monto, v_t, (select auth.uid())::text),
    (d, 'TRANSFERENCIA', (p->>'fecha')::date, nullif(trim(p->>'persona'), ''), v_ent, v_dest, 0, v_t, (select auth.uid())::text);
  perform public._caja_chica_asiento(m.id) from public.caja_movimientos m where m.transferencia = v_t and m.caja = 'CHICA';
  return v_t;
end $$;

create or replace function public.caja_anular_movimiento(p_id bigint, p_motivo text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a public.caja_movimientos%rowtype;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  select * into a from public.caja_movimientos where id = p_id for update;
  if not found or a.estado = 'ANULADO' then raise exception 'Movimiento no encontrado o ya anulado'; end if;
  if not public._puede_caja(a.caja, true) then raise exception 'Sin permiso'; end if;
  if a.clase = 'SALDO_INICIAL' then raise exception 'El saldo inicial se corrige, no se anula'; end if;
  if a.payment_id is not null then raise exception 'Viene de un cobro: anúlelo en Cobros'; end if;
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
end $$;

-- Entregas a rendir con lo rendido, lo devuelto y lo que falta
create or replace function public.caja_entregas(p_solo_pendientes boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._puede_caja('CHICA', false) then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by (x.pendiente = 0), x.fecha, x.id), '[]'::jsonb) from (
    select e.id, e.fecha, e.persona, e.placa, e.descripcion, e.egreso as entregado,
      coalesce(g.total, 0) as rendido, coalesce(m.dev, 0) as devuelto, coalesce(m.reemb, 0) as reembolsado,
      e.egreso + coalesce(m.reemb, 0) - coalesce(g.total, 0) - coalesce(m.dev, 0) as pendiente, coalesce(g.lista, '[]'::jsonb) as gastos
    from public.caja_movimientos e
    left join lateral (select sum(r.importe) total, jsonb_agg(to_jsonb(r) order by r.fecha, r.id) lista from public.caja_rendicion_gastos r where r.entrega_id = e.id and r.estado = 'REGISTRADO') g on true
    left join lateral (select sum(c.ingreso) dev, sum(c.egreso) reemb from public.caja_movimientos c where c.entrega_id = e.id and c.estado = 'REGISTRADO') m on true
    where e.clase = 'ENTREGA' and e.estado = 'REGISTRADO') x
    where not p_solo_pendientes or x.pendiente <> 0);
end $$;

-- p: { entrega_id, fecha, gastos: [{fecha, serie, numero, proveedor, placa, descripcion, importe, cuenta | purchase_id}], devolucion, reembolsar }
create or replace function public.caja_rendir(p jsonb) returns numeric
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.caja_movimientos%rowtype; v_dev numeric(14,2) := coalesce(nullif(p->>'devolucion', '')::numeric, 0);
  v_gastos numeric(14,2); v_antes numeric(14,2); v_queda numeric(14,2); v_fecha date := (p->>'fecha')::date;
  v_mov bigint; v_cb text;
begin
  if not public._puede_caja('CHICA', true) then raise exception 'Sin permiso para rendir'; end if;
  select * into e from public.caja_movimientos where id = (p->>'entrega_id')::bigint and clase = 'ENTREGA' and estado = 'REGISTRADO' for update;
  if not found then raise exception 'Entrega no encontrada'; end if;
  if v_fecha is null or v_fecha < e.fecha then raise exception 'La rendición no puede ser anterior a la entrega'; end if;
  if v_dev < 0 then raise exception 'La devolución no puede ser negativa'; end if;
  select e.egreso + coalesce((select sum(egreso - ingreso) from public.caja_movimientos where entrega_id = e.id and estado = 'REGISTRADO'), 0)
       - coalesce((select sum(importe) from public.caja_rendicion_gastos where entrega_id = e.id and estado = 'REGISTRADO'), 0) into v_antes;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'gastos', '[]'::jsonb)) x where nullif(trim(x->>'cuenta'), '') is null and nullif(x->>'purchase_id', '') is null) then
    raise exception 'Cada gasto necesita su cuenta contable o la compra que paga';
  end if;
  if jsonb_array_length(coalesce(p->'gastos', '[]'::jsonb)) > 0 then v_cb := public._caja_chica_rendicion(v_fecha, e.persona, e.descripcion, p->'gastos'); end if;
  insert into public.caja_rendicion_gastos (entrega_id, fecha, serie, numero, proveedor, placa, descripcion, importe, cuenta, purchase_id, caja_bancos_id, created_by)
  select e.id, coalesce(nullif(x->>'fecha', '')::date, v_fecha), nullif(upper(trim(x->>'serie')), ''), nullif(trim(x->>'numero'), ''), nullif(trim(x->>'proveedor'), ''),
         nullif(upper(trim(x->>'placa')), ''), coalesce(nullif(trim(x->>'descripcion'), ''), 'Gasto'), (x->>'importe')::numeric,
         case when nullif(x->>'purchase_id', '') is null then trim(x->>'cuenta') end, nullif(x->>'purchase_id', ''), v_cb, (select auth.uid())::text
  from jsonb_array_elements(coalesce(p->'gastos', '[]'::jsonb)) x;
  select coalesce(sum((x->>'importe')::numeric), 0) into v_gastos from jsonb_array_elements(coalesce(p->'gastos', '[]'::jsonb)) x;
  if v_gastos + v_dev = 0 then raise exception 'Agregue los gastos o la devolución'; end if;
  if v_dev > 0 then
    insert into public.caja_movimientos (caja, clase, fecha, persona, descripcion, ingreso, entrega_id, created_by)
    values ('CHICA', 'DEVOLUCION', v_fecha, e.persona, 'Devolución de entrega a rendir', v_dev, e.id, (select auth.uid())::text) returning id into v_mov;
    perform public._caja_chica_asiento(v_mov);
  end if;
  v_queda := v_antes - v_gastos - v_dev;
  if v_queda < 0 then
    if not coalesce((p->>'reembolsar')::boolean, false) then raise exception 'Lo rendido supera lo entregado en %. Marque el reembolso para devolverle la diferencia', -v_queda; end if;
    insert into public.caja_movimientos (caja, clase, fecha, persona, descripcion, egreso, entrega_id, created_by)
    values ('CHICA', 'REEMBOLSO', v_fecha, e.persona, 'Reembolso por gastos rendidos', -v_queda, e.id, (select auth.uid())::text) returning id into v_mov;
    perform public._caja_chica_asiento(v_mov);
    v_queda := 0;
  end if;
  return v_queda;
end $$;

create or replace function public.caja_anular_rendicion(p_entrega_id bigint, p_motivo text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public._puede_caja('CHICA', true) then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  perform public._anular_caja_bancos(x.id, p_motivo) from (
    select caja_bancos_id id from public.caja_rendicion_gastos where entrega_id = p_entrega_id and estado = 'REGISTRADO' and caja_bancos_id is not null
    union select caja_bancos_id from public.caja_movimientos where entrega_id = p_entrega_id and estado = 'REGISTRADO' and caja_bancos_id is not null) x;
  update public.caja_rendicion_gastos set estado = 'ANULADO' where entrega_id = p_entrega_id and estado = 'REGISTRADO';
  update public.caja_movimientos set estado = 'ANULADO', motivo_anulacion = p_motivo where entrega_id = p_entrega_id and estado = 'REGISTRADO';
end $$;

create or replace function public.caja_arquear(p_caja text, p_fecha date, p_conteo jsonb, p_contado numeric, p_observacion text) returns json
language plpgsql volatile security definer set search_path = public as $$
declare v_saldo numeric; v_id bigint;
begin
  if not public._puede_caja(p_caja, true) then raise exception 'Sin permiso para arquear esta caja'; end if;
  if p_contado is null or p_contado < 0 then raise exception 'Escriba lo contado'; end if;
  v_saldo := public.caja_saldo(p_caja, p_fecha);
  if v_saldo <> p_contado and coalesce(trim(p_observacion), '') = '' then raise exception 'Hay una diferencia de %: explíquela en la observación', p_contado - v_saldo; end if;
  insert into public.caja_arqueos (caja, fecha, conteo, contado, saldo_sistema, observacion, created_by)
  values (p_caja, p_fecha, coalesce(p_conteo, '{}'::jsonb), p_contado, v_saldo, nullif(trim(p_observacion), ''), (select auth.uid())::text) returning id into v_id;
  return json_build_object('id', v_id, 'saldo', v_saldo, 'diferencia', p_contado - v_saldo);
end $$;

-- ---------- Cobros: sin asiento ----------
create or replace function public.registrar_cobro(p jsonb) returns json
language plpgsql volatile security definer set search_path = public as $$
declare
  v_id text := gen_random_uuid()::text;
  v_medio text := p->>'medio';
  v_moneda text := coalesce(nullif(p->>'moneda', ''), 'PEN');
  -- Una fecha sin hora es el mediodía de Lima: como medianoche UTC caería en el día anterior
  v_cuando timestamptz := case when p->>'fecha' ~ '^\d{4}-\d{2}-\d{2}$' then ((p->>'fecha') || ' 12:00')::timestamp at time zone 'America/Lima'
                               else coalesce(nullif(p->>'fecha', '')::timestamptz, now()) end;
  v_glosa text := 'Cobro ' || coalesce(p->>'concepto', '') || coalesce(' O.T. ' || nullif(p->>'numero_ot', ''), '');
  v_placa text; v_serie text; v_numero text;
begin
  if not public.tiene_rol('CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA') then raise exception 'Sin permiso para registrar cobros'; end if;
  if coalesce((p->>'monto')::numeric, 0) <= 0 then raise exception 'El monto debe ser mayor a cero'; end if;
  if v_moneda = 'USD' and coalesce(nullif(p->>'tipo_cambio', '')::numeric, 0) <= 0 then raise exception 'Falta el tipo de cambio'; end if;

  insert into public.payments (id, fecha, orden_id, cotizacion_id, cliente_id, concepto, pagador, medio, banco, operacion_numero,
    moneda, tipo_cambio, monto, invoice_id, created_by)
  values (v_id, v_cuando, nullif(p->>'orden_id', ''), nullif(p->>'cotizacion_id', ''),
    nullif(p->>'cliente_id', ''), p->>'concepto', nullif(p->>'pagador', ''), v_medio, nullif(p->>'banco', ''),
    nullif(p->>'operacion_numero', ''), v_moneda, nullif(p->>'tipo_cambio', '')::numeric, (p->>'monto')::numeric,
    nullif(p->>'invoice_id', ''), (select auth.uid())::text);

  insert into public.cash_movements (fecha, tipo, medio, moneda, monto, concepto, payment_id, created_by)
  values (v_cuando, 'INGRESO', v_medio, v_moneda, (p->>'monto')::numeric, v_glosa, v_id, (select auth.uid())::text);

  -- Solo el efectivo entra a la caja; transferencias, depósitos y tarjetas van al banco
  if v_medio = 'EFECTIVO' then
    select v.placa into v_placa from public.orders o join public.vehicles v on v.id = o."vehiculoId" where o.id = nullif(p->>'orden_id', '');
    select i.serie, i.numero::text, coalesce(v_placa, i.placa) into v_serie, v_numero, v_placa from public.invoices i where i.id = nullif(p->>'invoice_id', '');
    if not found then
      select v.placa into v_placa from public.orders o join public.vehicles v on v.id = o."vehiculoId" where o.id = nullif(p->>'orden_id', '');
    end if;
    insert into public.caja_movimientos (caja, clase, fecha, serie, numero, persona, placa, descripcion, ingreso, payment_id, created_by)
    values (case when v_moneda = 'USD' then 'COBRANZAS_USD' else 'COBRANZAS_PEN' end, 'COBRO', (v_cuando at time zone 'America/Lima')::date,
      v_serie, v_numero, nullif(p->>'pagador', ''), v_placa, v_glosa, (p->>'monto')::numeric, v_id, (select auth.uid())::text);
  end if;
  return json_build_object('id', v_id);
end $$;

create or replace function public.anular_cobro(p_id text, p_motivo text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_journal bigint;
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad anula cobros'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo'; end if;
  select journal_id into v_journal from public.payments where id = p_id and estado = 'REGISTRADO' for update;
  if not found then raise exception 'Cobro no encontrado o ya anulado'; end if;
  if v_journal is not null then perform public._revertir_asiento(v_journal, p_motivo); end if;   -- cobros anteriores a F15
  update public.payments set estado = 'ANULADO' where id = p_id;
  update public.cash_movements set estado = 'ANULADO' where payment_id = p_id;
  update public.caja_movimientos set estado = 'ANULADO', motivo_anulacion = p_motivo where payment_id = p_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['caja_saldo(text,date)', 'caja_libro(text,date,date)', 'caja_guardar_movimiento(jsonb)', 'caja_fijar_saldo_inicial(text,date,numeric)',
    'caja_transferir(jsonb)', 'caja_anular_movimiento(bigint,text)', 'caja_entregas(boolean)', 'caja_rendir(jsonb)', 'caja_anular_rendicion(bigint,text)',
    'caja_arquear(text,date,jsonb,numeric,text)', 'registrar_cobro(jsonb)', 'anular_cobro(text,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
grant select on public.caja_movimientos, public.caja_rendicion_gastos, public.caja_arqueos to authenticated;
notify pgrst, 'reload schema';

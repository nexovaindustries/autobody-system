-- =====================================================================
-- Autobody ERP · F14: anular / dar de baja comprobantes
--  * No enviado o rechazado por SUNAT: se anula aquí mismo y se revierte su asiento.
--  * Aceptado y dentro del plazo: se pide la baja a SUNAT (comunicación de baja, o resumen diario si es boleta).
--    Recién queda ANULADO cuando SUNAT la acepta. Fuera de plazo corresponde una nota de crédito.
-- El envío lo hace la Edge Function `sunat` (acción 'baja' y la cola programada).
-- =====================================================================
alter table public.invoices add column if not exists baja_estado text;
alter table public.invoices add column if not exists baja_motivo text;
alter table public.invoices add column if not exists baja_identificador text;
alter table public.invoices add column if not exists baja_ticket text;
alter table public.invoices add column if not exists baja_error text;
alter table public.invoices add column if not exists baja_intentos int not null default 0;
alter table public.invoices add column if not exists baja_intento_at timestamptz;
alter table public.invoices add column if not exists baja_por text;
alter table public.invoices add column if not exists baja_at timestamptz;
alter table public.invoices add constraint invoices_baja_estado_check check (baja_estado in ('PENDIENTE', 'ENVIADA', 'ACEPTADA', 'RECHAZADA'));

-- Un comprobante anulado nunca sale hacia SUNAT, aunque la cola lo tome
create or replace function public.no_enviar_anulado() returns trigger language plpgsql set search_path = public as $$
begin
  if new.estado = 'ANULADO' and old.estado = 'ANULADO' and new.sunat_estado is distinct from old.sunat_estado then
    raise exception 'El comprobante %-% está anulado: no se envía a SUNAT', new.serie, new.numero;
  end if;
  return new;
end $$;
create trigger invoices_no_enviar_anulado before update on public.invoices for each row execute function public.no_enviar_anulado();

create or replace function public.anular_comprobante(p_id text, p_motivo text) returns json
language plpgsql volatile security definer set search_path = public as $$
declare
  i public.invoices%rowtype;
  v_dias int := coalesce((select (value->>'baja_dias')::int from public.settings where key = 'sunat'), 7);
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_motivo text := trim(coalesce(p_motivo, ''));
begin
  if not public.tiene_rol('CONTABILIDAD') then raise exception 'Solo Contabilidad anula comprobantes'; end if;
  if length(v_motivo) < 3 then raise exception 'Indique el motivo de la anulación'; end if;
  select * into i from public.invoices where id = p_id for update;
  if not found then raise exception 'Comprobante no encontrado'; end if;
  if i.estado = 'ANULADO' then raise exception 'El comprobante ya está anulado'; end if;
  if i.baja_estado in ('PENDIENTE', 'ENVIADA') then raise exception 'La baja ya está en trámite con SUNAT'; end if;
  if exists (select 1 from public.invoices n where n.referencia_id = p_id and n.estado = 'REGISTRADO' and n.sunat_estado <> 'RECHAZADO') then
    raise exception 'Tiene una nota de crédito vigente: anule primero la nota';
  end if;
  if exists (select 1 from public.payments x where x.invoice_id = p_id and x.estado = 'REGISTRADO') then raise exception 'Tiene cobros registrados: anúlelos primero'; end if;
  if exists (select 1 from public.caja_bancos_docs d join public.caja_bancos b on b.id = d.movimiento_id where d.invoice_id = p_id and b.estado = 'REGISTRADO') then
    raise exception 'Tiene ingresos aplicados en el Libro caja y bancos: anúlelos primero';
  end if;

  if i.sunat_estado = 'ENVIADO' or (i.sunat_estado = 'PENDIENTE' and i.sunat_codigo in ('RED', 'HTTP')) then
    raise exception 'El envío a SUNAT no terminó y no se sabe si lo recibió: reintente el envío y luego anule';
  elsif i.sunat_estado = 'OBSERVADO' then
    raise exception 'SUNAT indica que el comprobante ya estaba registrado: revise su estado antes de anular';
  elsif i.sunat_estado in ('PENDIENTE', 'RECHAZADO') then
    if i.journal_id is not null then perform public._revertir_asiento(i.journal_id, v_motivo); end if;
    update public.invoices set estado = 'ANULADO', baja_motivo = v_motivo, baja_por = (select auth.uid())::text, baja_at = now() where id = p_id;
    return json_build_object('resultado', 'ANULADO');
  end if;

  -- Aceptado por SUNAT
  if v_hoy > i.fecha_emision + v_dias then
    raise exception 'Pasaron más de % días de la emisión: SUNAT ya no admite la baja. Emita una nota de crédito', v_dias;
  end if;
  update public.invoices set baja_estado = 'PENDIENTE', baja_motivo = v_motivo, baja_identificador = null, baja_ticket = null, baja_error = null,
    baja_intentos = 0, baja_intento_at = null, baja_por = (select auth.uid())::text where id = p_id;
  return json_build_object('resultado', 'BAJA_PENDIENTE');
end $$;

-- Respuesta de SUNAT a la baja. Solo la llama la Edge Function (service_role).
create or replace function public.comprobante_baja_resultado(p_id text, p_aceptada boolean, p_detalle text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare i public.invoices%rowtype;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or i.estado = 'ANULADO' or i.baja_estado is distinct from 'ENVIADA' then return; end if;
  if not p_aceptada then
    update public.invoices set baja_estado = 'RECHAZADA', baja_error = left(p_detalle, 1000) where id = p_id;
    return;
  end if;
  if i.journal_id is not null then perform public._revertir_asiento(i.journal_id, 'Baja aceptada por SUNAT: ' || i.baja_motivo); end if;
  update public.invoices set estado = 'ANULADO', baja_estado = 'ACEPTADA', baja_error = null, baja_at = now() where id = p_id;
end $$;

revoke execute on function public.comprobante_baja_resultado(text, boolean, text) from public, anon, authenticated;
grant execute on function public.comprobante_baja_resultado(text, boolean, text) to service_role;
grant execute on function public.siguiente_correlativo(text) to service_role;
revoke execute on function public.anular_comprobante(text, text) from public, anon;
grant execute on function public.anular_comprobante(text, text) to authenticated;
notify pgrst, 'reload schema';

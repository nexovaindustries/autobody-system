-- ERP · F24: el tipo de cambio del día se trae solo de SUNAT (Edge Function "tipo-cambio").

/** Guarda el día que publicó SUNAT. Lo escrito o cargado por Contabilidad se respeta; un salto de más de 10 % no entra solo. */
create or replace function public._tc_sunat(p_fecha date, p_compra numeric, p_venta numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.tipos_cambio%rowtype; v_ant numeric; v_hoy date := (now() at time zone 'America/Lima')::date;
  v_c numeric := round(p_compra, 4); v_v numeric := round(p_venta, 4);
begin
  if p_fecha is null or p_fecha not between v_hoy - 10 and v_hoy + 1 then raise exception 'SUNAT devolvió una fecha que no corresponde'; end if;
  if coalesce(v_c, 0) not between 1 and 20 or coalesce(v_v, 0) not between 1 and 20 or v_v < v_c then raise exception 'SUNAT devolvió un tipo de cambio que no corresponde'; end if;
  select t.venta into v_ant from public.tipos_cambio t where t.fecha < p_fecha order by t.fecha desc limit 1;
  if v_ant is not null and abs(v_v - v_ant) / v_ant > 0.10 then
    raise exception 'El tipo de cambio de SUNAT (%) cambió más de 10 %% frente al anterior (%): revíselo y escríbalo a mano', v_v, v_ant;
  end if;
  insert into public.tipos_cambio (fecha, compra, venta, fuente) values (p_fecha, v_c, v_v, 'SUNAT') on conflict (fecha) do nothing;
  if found then return 'NUEVO'; end if;
  select * into a from public.tipos_cambio where fecha = p_fecha for update;
  if (a.compra, a.venta) is not distinct from (v_c, v_v) then return 'IGUAL'; end if;
  if a.fuente <> 'SUNAT' then return 'SE_RESPETA_MANUAL'; end if;
  update public.tipos_cambio set compra = v_c, venta = v_v, updated_at = now() where fecha = p_fecha;
  return 'CORREGIDO';
end $$;
revoke execute on function public._tc_sunat(date, numeric, numeric) from public, anon, authenticated;
grant execute on function public._tc_sunat(date, numeric, numeric) to service_role;

-- Cada hora, al minuto 7. La función no consulta SUNAT si el día ya está registrado.
do $do$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tipo-cambio-sunat', '7 * * * *', $cron$
      select net.http_post(
        url := 'https://fycpisrqndcphhnribzo.supabase.co/functions/v1/tipo-cambio',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sunat_cron_secret')),
        body := '{"accion":"cola"}'::jsonb) $cron$);
  end if;
end $do$;

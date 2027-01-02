-- ERP · F22: la clave del servicio de consulta de RUC se guarda desde Configuración.
-- Queda cifrada en Vault. Solo la Edge Function "ruc" (service role) puede guardarla o leerla; la app solo recibe si existe y su fecha.

/** Guarda o reemplaza la clave. En la auditoría queda quién y cuándo, nunca la clave. */
create or replace function public._ruc_clave_guardar(p_clave text, p_usuario text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_fecha timestamptz;
begin
  if p_clave is null or length(p_clave) not between 10 and 300 or p_clave !~ '^[!-~]+$' then raise exception 'La clave no tiene un formato válido'; end if;
  if not exists (select 1 from public.users where id = p_usuario and active and role::text in ('ADMIN', 'GERENCIA')) then
    raise exception 'Sin permiso para guardar la clave';
  end if;
  perform pg_advisory_xact_lock(hashtext('ruc_api_token'));
  select id into v_id from vault.secrets where name = 'ruc_api_token';
  if v_id is null then
    perform vault.create_secret(p_clave, 'ruc_api_token', 'Clave del servicio de consulta de RUC');
  else
    perform vault.update_secret(v_id, p_clave);
  end if;
  select updated_at into v_fecha from vault.secrets where name = 'ruc_api_token';
  insert into public.auditoria (tabla, registro_id, accion, antes, despues, usuario)
  values ('clave_ruc', 'ruc_api_token', case when v_id is null then 'CLAVE_GUARDADA' else 'CLAVE_REEMPLAZADA' end, null, null, p_usuario);
  return v_fecha;
end $$;

/** La clave para consultar. Solo service role. */
create or replace function public._ruc_clave() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'ruc_api_token';
$$;

/** Fecha en que se guardó, sin descifrarla. Nulo = no hay clave. */
create or replace function public._ruc_clave_fecha() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select updated_at from vault.secrets where name = 'ruc_api_token';
$$;

revoke all on function public._ruc_clave_guardar(text, text), public._ruc_clave(), public._ruc_clave_fecha() from public, anon, authenticated;
grant execute on function public._ruc_clave_guardar(text, text), public._ruc_clave(), public._ruc_clave_fecha() to service_role;
notify pgrst, 'reload schema';

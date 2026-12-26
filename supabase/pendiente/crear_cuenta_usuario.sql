-- =====================================================================
-- Autobody ERP · Crear UNA cuenta de usuario por DNI, igual que las demás
-- Hace lo mismo que Usuarios → Nuevo usuario. Es para cuando no hay una sesión de ADMIN a mano.
--
-- ANTES DE CORRER: reemplazar los tres valores de abajo SOLO en el SQL Editor.
-- NO guardar aquí nombres ni DNI reales: este repositorio es público.
-- La clave inicial se lee de Vault y no se muestra. La persona la cambia en su primer ingreso.
-- =====================================================================
do $$
declare
  v_nombre text := upper(trim('APELLIDOS Y NOMBRES'));
  v_dni    text := '00000000';
  v_rol    text := 'CONTABILIDAD';   -- ADMIN, GERENCIA, CONTABILIDAD, VENTAS, RECEPCIONISTA o TECNICO

  v_id uuid := gen_random_uuid();
  v_correo text := v_dni || '@autobody.pe';
  v_clave text := public.clave_inicial_cuentas();
begin
  if v_dni !~ '^\d{8}$' or v_dni = '00000000' or v_nombre in ('', 'APELLIDOS Y NOMBRES') then raise exception 'Faltan el nombre o el DNI'; end if;
  if v_rol not in ('ADMIN', 'GERENCIA', 'CONTABILIDAD', 'VENTAS', 'RECEPCIONISTA', 'TECNICO') then raise exception 'Rol no válido'; end if;
  if coalesce(length(v_clave), 0) < 8 then raise exception 'Falta configurar la clave inicial (Vault: clave_inicial)'; end if;
  if exists (select 1 from auth.users where email = v_correo) or exists (select 1 from public.users where dni = v_dni or email = v_correo) then
    raise exception 'Ya existe un usuario con ese DNI';
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_correo,
    extensions.crypt(v_clave, extensions.gen_salt('bf', 10)), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', v_rol),
    jsonb_build_object('name', v_nombre, 'dni', v_dni, 'email_verified', true), '', '', '', '', now(), now());

  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_correo, 'email_verified', false, 'phone_verified', false), 'email', now(), now(), now());

  insert into public.users (id, name, email, dni, role, active, clave_inicial, "updatedAt")
  values (v_id::text, v_nombre, v_correo, v_dni, v_rol::public."UserRole", true, true, now());
end $$;

-- Verificación: la última cuenta creada
select name, role, active, clave_inicial from public.users order by "createdAt" desc limit 1;

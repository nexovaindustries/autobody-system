-- ERP · Ajustes del revisor de seguridad de Supabase (17-dic-2026)
alter function public.prohibir_borrado() set search_path = public;
alter function public.prohibir_edicion_lineas() set search_path = public;
alter function public.validar_edicion_asiento() set search_path = public;
alter function public.validar_periodo_asiento() set search_path = public;
alter function public.validar_linea() set search_path = public;
alter function public.validar_cuadre() set search_path = public;
alter function public.ple_cuenta(text) set search_path = public;
alter function public.ple_texto(text, int) set search_path = public;

-- auditar es una función de trigger: nadie necesita llamarla por la API
revoke all on function public.auditar() from public, anon, authenticated;
-- Solo el personal con sesión
revoke all on function public.cuenta_caja(text, text, text) from public, anon;
grant execute on function public.cuenta_caja(text, text, text) to authenticated;
revoke all on function public.cuentas_gasto(int) from public, anon;
grant execute on function public.cuentas_gasto(int) to authenticated;

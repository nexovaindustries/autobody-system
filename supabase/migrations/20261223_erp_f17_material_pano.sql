-- =====================================================================
-- Autobody ERP · F17: control de material por paño
--  1 paño = 1/4 de lija. Compara las lijas (y el barniz) entregadas a cada unidad con los paños de su proforma aprobada.
--  Solo avisa: no impide la salida de almacén.
-- =====================================================================
insert into public.settings (key, value) values ('material_pano',
  '{"lija_por_pano": 0.25, "grupo_lija": "LIJAS", "lija_excluir": ["LJP0001"], "barniz_min_g": 80, "barniz_max_g": 100, "barniz_codigos_g": ["PNT0003", "PNT0021"], "primer_g": null}'::jsonb)
on conflict (key) do nothing;

-- Una fila por orden. Los consumos van por la O.T. o, si la salida solo tiene placa, por la orden vigente en esa fecha.
create or replace function public.control_panos(p_placa text default null, p_desde date default null)
returns table (orden_id text, placa text, numero_ot int, fecha date, estado text, panos numeric, lija_permitida numeric, lija_entregada numeric, exceso numeric,
  barniz_g numeric, barniz_min_g numeric, barniz_max_g numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := coalesce((select value from public.settings where key = 'material_pano'), '{}'::jsonb);
  v_pn text := nullif(upper(regexp_replace(coalesce(p_placa, ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if not public.es_personal() then raise exception 'Sin permiso'; end if;
  return query
  with o as (
    select x.id, v.placa pl, upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) pn, x.numero_ot ot, x."createdAt" ini, x.status::text st, x."cotizacionId" cot,
           lead(x."createdAt") over (partition by v.id order by x."createdAt") sig
    from public.orders x join public.vehicles v on v.id = x."vehiculoId"
    where x.status::text <> 'ANULADO' and (v_pn is null or upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) = v_pn)
  )
  select o.id, o.pl, o.ot, o.ini::date, o.st, p.n, round(p.n * coalesce((c->>'lija_por_pano')::numeric, 0.25), 2), m.lija,
         greatest(m.lija - round(p.n * coalesce((c->>'lija_por_pano')::numeric, 0.25), 2), 0), m.barniz,
         p.n * (c->>'barniz_min_g')::numeric, p.n * (c->>'barniz_max_g')::numeric
  from o
  cross join lateral (select coalesce(sum(q.panos), 0)::numeric n from public.quotation_items q where q."cotizacionId" = o.cot and q.seccion = 'PINTURA') p
  cross join lateral (
    select coalesce(sum(i.cantidad) filter (where a.grupo = coalesce(c->>'grupo_lija', 'LIJAS') and not coalesce(c->'lija_excluir', '[]'::jsonb) ? coalesce(a.codigo, '')), 0)::numeric lija,
           coalesce(sum(i.cantidad) filter (where coalesce(c->'barniz_codigos_g', '[]'::jsonb) ? coalesce(a.codigo, '')), 0)::numeric barniz
    from public.inventory_movements i join public.parts a on a.id = i.part_id
    where i.tipo = 'SALIDA' and (i.orden_id = o.id or (i.orden_id is null and i.placa_norm = o.pn
      and i.fecha >= date_trunc('day', o.ini) and (o.sig is null or i.fecha < date_trunc('day', o.sig))))) m
  where p_desde is null or o.ini >= p_desde
  order by (m.lija > round(p.n * coalesce((c->>'lija_por_pano')::numeric, 0.25), 2)) desc, o.ini desc
  limit 500;
end $$;
revoke execute on function public.control_panos(text, date) from public, anon;
grant execute on function public.control_panos(text, date) to authenticated;
notify pgrst, 'reload schema';

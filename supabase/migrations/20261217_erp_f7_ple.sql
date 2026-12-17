-- ERP · Fase 7: libros electrónicos PLE que genera el sistema (los registros de ventas y compras van por SIRE).
--   5.1 Libro Diario · 5.3 Plan contable utilizado · 6.1 Libro Mayor
-- Una línea por movimiento, campos separados por "|" (formato SUNAT, 21 campos en 5.1/6.1; 8 en 5.3).
-- Convenciones del sistema anterior: cuenta sin puntos (12.1.2.001 → 1212001), CUO = libro-número, correlativo M1, M2…
-- (A = apertura, C = cierre). El archivo de enero incluye los asientos de apertura (mes 0).

create or replace function public.ple_cuenta(p text) returns text language sql immutable as $$ select replace(p, '.', '') $$;

create or replace function public.ple_texto(p text, largo int) returns text language sql immutable as $$
  select left(regexp_replace(regexp_replace(coalesce(p, ''), '[|\r\n\t]+', ' ', 'g'), '\s+', ' ', 'g'), largo)
$$;

create or replace function public.ple_libro(p_anio int, p_mes int, p_libro text)
returns table (orden bigint, linea text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_periodo text := lpad(p_anio::text, 4, '0') || lpad(p_mes::text, 2, '0') || '00';
begin
  if not public.tiene_rol('CONTABILIDAD', 'GERENCIA') then raise exception 'Sin permiso'; end if;
  if p_mes not between 1 and 12 then raise exception 'Mes no válido'; end if;

  if p_libro = '050300' then
    return query
      select row_number() over (order by a.codigo), concat_ws('|', v_periodo, public.ple_cuenta(a.codigo), public.ple_texto(a.nombre, 100), '01', '', '', '', '1') || '|'
      from public.accounts a
      where a.anio = p_anio and a.acepta_movimiento and a.activa
      order by a.codigo;
    return;
  end if;

  if p_libro not in ('050100', '060100') then raise exception 'Libro no soportado: %', p_libro; end if;

  return query
    with mov as (
      select j.libro, j.numero, j.fecha, j.moneda, j.glosa as glosa_asiento, jl.*,
             case when j.libro = 'AP' then 'A' when j.libro = 'CI' then 'C' else 'M' end as letra
      from public.journal j
      join public.journal_lines jl on jl.journal_id = j.id
      where j.anio = p_anio and (j.mes = p_mes or (p_mes = 1 and j.mes = 0))
    )
    select row_number() over (order by
             case when p_libro = '060100' then m.cuenta end, m.fecha, m.libro, m.numero, m.item),
           concat_ws('|',
             v_periodo,                                                     -- 1 período
             m.libro || '-' || lpad(m.numero::text, 6, '0'),                -- 2 CUO
             m.letra || m.item,                                             -- 3 correlativo
             public.ple_cuenta(m.cuenta),                                   -- 4 cuenta
             '', '',                                                        -- 5 unidad de operación · 6 centro de costos
             m.moneda,                                                      -- 7 moneda
             case when m.tercero_doc ~ '^\d{11}$' then '6' when m.tercero_doc ~ '^\d{8}$' then '1' else '' end,  -- 8 tipo doc. emisor
             case when m.tercero_doc ~ '^\d{8}(\d{3})?$' then m.tercero_doc else '' end,                        -- 9 n.º doc. emisor
             coalesce(m.doc_tipo, ''),                                      -- 10 tipo de comprobante
             case when m.doc_tipo is not null then public.ple_texto(m.doc_serie, 20) else '' end,   -- 11 serie (solo con tipo de comprobante)
             case when m.doc_tipo is not null then public.ple_texto(m.doc_numero, 20) else '' end,  -- 12 número
             to_char(m.fecha, 'DD/MM/YYYY'),                                -- 13 fecha contable
             '',                                                            -- 14 vencimiento
             to_char(m.fecha, 'DD/MM/YYYY'),                                -- 15 fecha de operación
             public.ple_texto(coalesce(nullif(m.glosa, ''), m.glosa_asiento), 200),  -- 16 glosa
             '',                                                            -- 17 glosa referencial
             to_char(m.debe, 'FM999999999990.00'),                          -- 18 debe
             to_char(m.haber, 'FM999999999990.00'),                         -- 19 haber
             '',                                                            -- 20 dato estructurado
             '1') || '|'                                                    -- 21 estado
    from mov m
    order by 1;
end $$;
revoke all on function public.ple_libro(int, int, text) from public, anon;
grant execute on function public.ple_libro(int, int, text) to authenticated;

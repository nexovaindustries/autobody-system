-- Tipo de vehículo (aplicado 14-dic-2026)
alter table public.vehicles add column if not exists "tipo" text not null default 'LIVIANO'
  check ("tipo" in ('LIVIANO','TRACTO','BUS'));

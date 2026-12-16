-- ERP · Tipos de vehículo: se suman VAN (minivan) y CAMION (cabina chata).
alter table public.vehicles drop constraint if exists vehicles_tipo_check;
alter table public.vehicles add constraint vehicles_tipo_check check (tipo in ('LIVIANO', 'VAN', 'TRACTO', 'BUS', 'CAMION'));

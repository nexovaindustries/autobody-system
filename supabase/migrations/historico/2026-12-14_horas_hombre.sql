-- Horas hombre en proformas + configuración editable (baremo y valor hora)
-- Solo agrega columnas/tabla; no modifica datos existentes.
alter table public.quotation_items add column if not exists "horasHombre" double precision not null default 0;
alter table public.quotations add column if not exists "valorHora" double precision;
alter table public.quotations add column if not exists "totalHoras" double precision not null default 0;

create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  "updatedAt" timestamptz not null default now()
);

notify pgrst, 'reload schema';

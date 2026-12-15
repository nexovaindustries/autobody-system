-- Proforma v2 (aplicado 14-dic-2026 en fycpisrqndcphhnribzo): nivel de daño, moneda, fotos.
alter table public.quotation_items add column if not exists "nivelDanio" text
  check ("nivelDanio" in ('LEVE','MODERADO','FUERTE','PERDIDA'));
alter table public.quotations add column if not exists "moneda" text not null default 'PEN' check ("moneda" in ('PEN','USD'));
alter table public.quotations add column if not exists "tipoCambio" double precision;

create table if not exists public.quotation_photos (
  "id" text primary key default gen_random_uuid()::text,
  "cotizacionId" text not null references public.quotations("id") on delete cascade on update cascade,
  "zonaId" text, "zonaLabel" text, "path" text not null,
  "bytes" integer, "width" integer, "height" integer,
  "createdById" text, "createdAt" timestamp(3) not null default current_timestamp
);
create index if not exists quotation_photos_cotizacion_idx on public.quotation_photos("cotizacionId");
alter table public.quotation_photos enable row level security;
grant select, insert, delete on public.quotation_photos to authenticated;
create policy personal_lee on public.quotation_photos for select to authenticated using ((select public.es_personal()));
create policy personal_crea on public.quotation_photos for insert to authenticated with check ((select public.es_personal()));
create policy admin_borra on public.quotation_photos for delete to authenticated using ((select public.es_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proforma-fotos', 'proforma-fotos', false, 614400, array['image/webp','image/jpeg'])
on conflict (id) do nothing;
create policy "proforma_fotos_personal_lee" on storage.objects for select to authenticated
  using (bucket_id = 'proforma-fotos' and (select public.es_personal()));
create policy "proforma_fotos_personal_sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'proforma-fotos' and (select public.es_personal()));
create policy "proforma_fotos_admin_borra" on storage.objects for delete to authenticated
  using (bucket_id = 'proforma-fotos' and (select public.es_admin()));

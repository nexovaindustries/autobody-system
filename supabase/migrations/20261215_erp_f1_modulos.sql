-- =====================================================================
-- ERP Autobody · Fase 1 · Tablas de los módulos (con RLS por rol desde el inicio)
-- Montos numeric(14,2). Sin políticas de borrado: nada se borra, se anula.
-- =====================================================================

-- ---------- Compras y proveedores ----------
create table if not exists public.suppliers (
  id text primary key default gen_random_uuid()::text,
  ruc text not null unique,
  razon_social text not null,
  direccion text,
  telefono text,
  email text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id text primary key default gen_random_uuid()::text,
  supplier_id text not null references public.suppliers(id),
  fecha_emision date not null,
  fecha_vencimiento date,
  doc_tipo text not null references public.tipos_comprobante(codigo),
  serie text not null,
  numero text not null,
  moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  tipo_cambio numeric(10,4),
  base numeric(14,2) not null default 0,
  igv numeric(14,2) not null default 0,
  no_gravado numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  detraccion numeric(14,2),
  orden_id text references public.orders(id),
  estado text not null default 'REGISTRADA' check (estado in ('REGISTRADA','ANULADA')),
  journal_id bigint references public.journal(id),
  created_by text,
  created_at timestamptz not null default now(),
  unique (supplier_id, doc_tipo, serie, numero)
);

create table if not exists public.parts (
  id text primary key default gen_random_uuid()::text,
  codigo text unique,
  descripcion text not null,
  unidad text not null default 'UND',
  marca text,
  stock_minimo numeric(12,3) not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.purchase_items (
  id text primary key default gen_random_uuid()::text,
  purchase_id text not null references public.purchases(id),
  part_id text references public.parts(id),
  descripcion text not null,
  cantidad numeric(12,3) not null check (cantidad > 0),
  unidad text not null default 'UND',
  costo_unitario numeric(14,4) not null default 0,
  total numeric(14,2) not null default 0,
  orden_id text references public.orders(id)
);

-- Inventario: movimientos; el stock es la suma (vista)
create table if not exists public.inventory_movements (
  id text primary key default gen_random_uuid()::text,
  part_id text not null references public.parts(id),
  fecha timestamptz not null default now(),
  tipo text not null check (tipo in ('ENTRADA','SALIDA','AJUSTE')),
  cantidad numeric(12,3) not null,
  costo_unitario numeric(14,4),
  origen_tipo text,
  origen_id text,
  orden_id text references public.orders(id),
  nota text,
  created_by text
);
create or replace view public.inventario with (security_invoker = true) as
  select p.id, p.codigo, p.descripcion, p.unidad, p.marca, p.stock_minimo,
         coalesce(sum(case when m.tipo = 'SALIDA' then -m.cantidad else m.cantidad end), 0) as stock
  from public.parts p left join public.inventory_movements m on m.part_id = p.id
  group by p.id;

-- ---------- Facturación electrónica (cola hacia SUNAT) ----------
create table if not exists public.invoices (
  id text primary key default gen_random_uuid()::text,
  tipo text not null references public.tipos_comprobante(codigo),
  serie text not null,
  numero int not null,
  fecha_emision date not null,
  cliente_id text references public.customers(id),
  receptor_doc text not null,
  receptor_nombre text not null,
  moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  tipo_cambio numeric(10,4),
  base numeric(14,2) not null,
  igv numeric(14,2) not null,
  total numeric(14,2) not null,
  cotizacion_id text references public.quotations(id),
  orden_id text references public.orders(id),
  referencia_id text references public.invoices(id),   -- para notas de crédito/débito
  motivo text,
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO','ANULADO')),
  sunat_estado text not null default 'PENDIENTE' check (sunat_estado in ('PENDIENTE','ENVIADO','ACEPTADO','OBSERVADO','RECHAZADO')),
  sunat_intentos int not null default 0,
  sunat_ultimo_error text,
  xml_path text,
  cdr_path text,
  hash text,
  journal_id bigint references public.journal(id),
  created_by text,
  created_at timestamptz not null default now(),
  unique (tipo, serie, numero)
);

-- ---------- Caja y cobranzas ----------
create table if not exists public.payments (
  id text primary key default gen_random_uuid()::text,
  fecha timestamptz not null default now(),
  orden_id text references public.orders(id),
  cotizacion_id text references public.quotations(id),
  cliente_id text references public.customers(id),
  concepto text not null check (concepto in ('DEDUCIBLE','SEGURO','PARTICULAR','GUARDIANIA','ADELANTO','OTRO')),
  pagador text,
  medio text not null check (medio in ('EFECTIVO','TRANSFERENCIA','DEPOSITO','TARJETA','YAPE_PLIN','CHEQUE')),
  banco text,
  operacion_numero text,
  moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  tipo_cambio numeric(10,4),
  monto numeric(14,2) not null check (monto > 0),
  invoice_id text references public.invoices(id),
  journal_id bigint references public.journal(id),
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO','ANULADO')),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.cash_movements (
  id text primary key default gen_random_uuid()::text,
  fecha timestamptz not null default now(),
  tipo text not null check (tipo in ('INGRESO','EGRESO')),
  medio text not null,
  moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  monto numeric(14,2) not null check (monto > 0),
  concepto text not null,
  payment_id text references public.payments(id),
  journal_id bigint references public.journal(id),
  estado text not null default 'REGISTRADO' check (estado in ('REGISTRADO','ANULADO')),
  created_by text,
  created_at timestamptz not null default now()
);

-- ---------- Pérdida total / guardianía ----------
create table if not exists public.storage_charges (
  id text primary key default gen_random_uuid()::text,
  orden_id text references public.orders(id),
  vehiculo_id text not null references public.vehicles(id),
  motivo text not null default 'NO_RECOGIDO' check (motivo in ('NO_RECOGIDO','PERDIDA_TOTAL')),
  fecha_inicio timestamptz not null,          -- culminación del trabajo / declaración de pérdida
  horas_gracia int not null default 24,
  tarifa_dia numeric(14,2) not null default 15,
  moneda text not null default 'USD' check (moneda in ('PEN','USD')),
  fecha_retiro timestamptz,
  dias_cobrados int,
  monto numeric(14,2),
  payment_id text references public.payments(id),
  estado text not null default 'ABIERTO' check (estado in ('ABIERTO','LIQUIDADO','ANULADO')),
  created_by text,
  created_at timestamptz not null default now()
);

-- ---------- Post-venta ----------
create table if not exists public.surveys (
  id text primary key default gen_random_uuid()::text,
  orden_id text references public.orders(id),
  cliente_id text references public.customers(id),
  fecha timestamptz not null default now(),
  conformidad_firmada boolean not null default false,
  respuestas jsonb not null default '{}'::jsonb,
  puntaje numeric(5,2),
  comentario text,
  created_by text
);

-- ---------- Recepción / check-in del vehículo (AB-OP-F-01) ----------
create table if not exists public.vehicle_checkins (
  id text primary key default gen_random_uuid()::text,
  vehiculo_id text not null references public.vehicles(id),
  cliente_id text references public.customers(id),
  orden_id text references public.orders(id),
  cotizacion_id text references public.quotations(id),
  fecha timestamptz not null default now(),
  kilometraje int,
  combustible text check (combustible in ('E','1/4','1/2','3/4','F')),
  autoriza_traslado boolean not null default false,
  danios jsonb not null default '[]'::jsonb,       -- marcas sobre el diagrama
  observaciones text,
  firma_recepcionista_path text,
  firma_cliente_path text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.checkin_items (
  id text primary key default gen_random_uuid()::text,
  checkin_id text not null references public.vehicle_checkins(id),
  grupo text not null check (grupo in ('EXTERIOR','INTERIOR','MOTOR','VARIOS')),
  item text not null,
  presente boolean,
  cantidad int,
  nota text,
  unique (checkin_id, grupo, item)
);

-- ---------- Producción (etapas de planta con fecha y responsable) ----------
create table if not exists public.order_stages (
  id text primary key default gen_random_uuid()::text,
  orden_id text not null references public.orders(id),
  etapa text not null check (etapa in ('ESPERA_PROGRAMACION','DESARMADO','PLANCHADO','PINTURA','PULIDO','ARMADO',
                                        'MECANICA','CONTROL_CALIDAD','LAVADO','TERCEROS','REPROCESO','PULIDO_2')),
  inicio timestamptz,
  fin timestamptz,
  responsable_id text,
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE','EN_CURSO','TERMINADA','RECHAZADA')),
  nota text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists order_stages_orden_idx on public.order_stages(orden_id);

-- ---------- Personal / RRHH ----------
create table if not exists public.employees (
  id text primary key default gen_random_uuid()::text,
  dni text unique,
  nombres text not null,
  cargo text not null,   -- PINTOR, AYUDANTE_PINTURA, MECATRONICO, AYUDANTE_MECANICA, ARMADOR, ADMINISTRATIVO...
  fecha_ingreso date,
  sueldo numeric(14,2),
  telefono text,
  user_id text references public.users(id),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- RLS por rol ----------
do $$
declare t text;
begin
  foreach t in array array['suppliers','purchases','parts','purchase_items','inventory_movements','invoices','payments',
                           'cash_movements','storage_charges','surveys','vehicle_checkins','checkin_items','order_stages','employees'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Todo el personal ve proveedores, repuestos, inventario, guardianía, encuestas, check-in y producción
create policy personal_lee on public.suppliers for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.parts for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.inventory_movements for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.storage_charges for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.surveys for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.vehicle_checkins for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.checkin_items for select to authenticated using ((select public.es_personal()));
create policy personal_lee on public.order_stages for select to authenticated using ((select public.es_personal()));

-- Compras: Contabilidad (y Gerencia lee)
create policy compras_lee on public.purchases for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA','VENTAS')));
create policy compras_lee on public.purchase_items for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA','VENTAS')));
create policy compras_crea on public.suppliers for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS')));
create policy compras_edita on public.suppliers for update to authenticated using ((select public.tiene_rol('CONTABILIDAD','VENTAS'))) with check ((select public.tiene_rol('CONTABILIDAD','VENTAS')));
create policy compras_crea on public.purchases for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD')));
create policy compras_edita on public.purchases for update to authenticated using ((select public.tiene_rol('CONTABILIDAD'))) with check ((select public.tiene_rol('CONTABILIDAD')));
create policy compras_crea on public.purchase_items for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD')));

-- Repuestos e inventario: almacén/ventas/contabilidad
create policy repuestos_crea on public.parts for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA')));
create policy repuestos_edita on public.parts for update to authenticated using ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA'))) with check ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA')));
create policy inventario_crea on public.inventory_movements for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA','TECNICO')));

-- Comprobantes, cobros y caja
create policy cpe_lee on public.invoices for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA','VENTAS','RECEPCIONISTA')));
create policy cpe_crea on public.invoices for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS')));
create policy caja_lee on public.payments for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA','VENTAS','RECEPCIONISTA')));
create policy caja_crea on public.payments for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA')));
create policy caja_lee on public.cash_movements for select to authenticated using ((select public.tiene_rol('CONTABILIDAD','GERENCIA','VENTAS','RECEPCIONISTA')));
create policy caja_crea on public.cash_movements for insert to authenticated with check ((select public.tiene_rol('CONTABILIDAD','VENTAS','RECEPCIONISTA')));

-- Guardianía, post-venta, check-in, producción
create policy guardiania_crea on public.storage_charges for insert to authenticated with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS','CONTABILIDAD')));
create policy guardiania_edita on public.storage_charges for update to authenticated using ((select public.tiene_rol('RECEPCIONISTA','VENTAS','CONTABILIDAD'))) with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS','CONTABILIDAD')));
create policy encuesta_crea on public.surveys for insert to authenticated with check ((select public.es_personal()));
create policy checkin_crea on public.vehicle_checkins for insert to authenticated with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS')));
create policy checkin_edita on public.vehicle_checkins for update to authenticated using ((select public.tiene_rol('RECEPCIONISTA','VENTAS'))) with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS')));
create policy checkin_crea on public.checkin_items for insert to authenticated with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS')));
create policy checkin_edita on public.checkin_items for update to authenticated using ((select public.tiene_rol('RECEPCIONISTA','VENTAS'))) with check ((select public.tiene_rol('RECEPCIONISTA','VENTAS')));
create policy produccion_crea on public.order_stages for insert to authenticated with check ((select public.tiene_rol('TECNICO','RECEPCIONISTA','VENTAS')));
create policy produccion_edita on public.order_stages for update to authenticated using ((select public.tiene_rol('TECNICO','RECEPCIONISTA','VENTAS'))) with check ((select public.tiene_rol('TECNICO','RECEPCIONISTA','VENTAS')));

-- Personal: datos sensibles (sueldos) solo Gerencia
create policy rrhh_lee on public.employees for select to authenticated using ((select public.tiene_rol('GERENCIA','CONTABILIDAD')));
create policy rrhh_crea on public.employees for insert to authenticated with check ((select public.tiene_rol('GERENCIA')));
create policy rrhh_edita on public.employees for update to authenticated using ((select public.tiene_rol('GERENCIA'))) with check ((select public.tiene_rol('GERENCIA')));

grant select, insert, update on public.suppliers, public.purchases, public.parts, public.purchase_items, public.inventory_movements,
  public.invoices, public.payments, public.cash_movements, public.storage_charges, public.surveys, public.vehicle_checkins,
  public.checkin_items, public.order_stages, public.employees to authenticated;
grant select on public.inventario to authenticated;

-- Auditoría de cambios en tablas operativas clave
create trigger auditoria_quotations after update on public.quotations for each row execute function public.auditar();
create trigger auditoria_orders after update on public.orders for each row execute function public.auditar();
create trigger auditoria_payments after insert or update on public.payments for each row execute function public.auditar();
create trigger auditoria_invoices after insert or update on public.invoices for each row execute function public.auditar();
create trigger auditoria_purchases after insert or update on public.purchases for each row execute function public.auditar();

notify pgrst, 'reload schema';

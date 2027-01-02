# Migraciones — proyecto autobody-sac (fycpisrqndcphhnribzo)

Aplicadas (registro de Supabase, `supabase_migrations`):

| Versión | Nombre | Qué hace |
| --- | --- | --- |
| 20261214143715 | autobody_esquema_inicial | Esquema copiado del proyecto anterior (tablas, enums, FKs) |
| 20261214150503 | autobody_seguridad_parte_a | Cuentas de Supabase Auth, `es_personal`/`es_admin`, políticas base, RPC `seguimiento` del portal |
| 20261214150855 | autobody_proforma_v2 | Nivel de daño, moneda/tipo de cambio, `quotation_photos` + bucket `proforma-fotos` (ver `historico/2026-12-14_proforma_v2.sql`) |
| 20261214155310 | autobody_tipo_vehiculo | `vehicles.tipo` LIVIANO/TRACTO/BUS (ver `historico/2026-12-14_tipo_vehiculo.sql`) |
| 20261215223948 | erp_f1_roles | Roles CONTABILIDAD, VENTAS, GERENCIA |
| 20261215224033 | erp_f1_contadores_y_operaciones | `rol_actual`, `tiene_rol`, `contadores` + `siguiente_correlativo`, `crear_proforma`, `aprobar_proforma`, `cambiar_estado_orden` |
| 20261215224041 | erp_f1_montos_numeric | Montos de proformas a `numeric(14,2)` |
| 20261215224414 | erp_f1_contabilidad | `20261215_erp_f1_contabilidad.sql`: plan de cuentas, períodos, asientos, motor `registrar_operacion`, `anular_asiento`, `cerrar_periodo`, `balance_comprobacion`, auditoría |
| 20261215224635 | erp_f1_modulos | `20261215_erp_f1_modulos.sql`: compras, repuestos/inventario, comprobantes, caja, guardianía, encuestas, check-in, producción, personal (RLS por rol) |
| 20261215 | erp_f2_estados_orden | Estados: pendiente aseguradora, aprobación cliente, en producción, pérdida total, anulado |
| 20261215 | erp_f2_operacion | `20261215_erp_f2_operacion.sql`: pagadores, proforma AB-OP-F-02 por secciones, check-in con O.T., producción, cobros, compras, comprobantes, guardianía, tarifario/severidades/tiempos, correlativos OT/F001/B001 |
| 20261215 | erp_f2_firmas · erp_f2_personal_inicial · erp_f2_grant_cliente_vehiculo | `20261215_erp_f2_complementos.sql` |
| 20261215 | erp_legado · erp_legado_cargar_fix | `20261215_erp_legado.sql`: esquema `legado` (no expuesto) con el backup MySQL del sistema anterior; `legado_cargar` (solo ADMIN) y `legado_resumen` |
| 20261215 | erp_f3_plan_real · erp_f3_cuenta_caja_yape | `20261215_erp_f3_plan_real.sql`: plan de cuentas real 2022-2026 con destinos 9x/79, `cuentas_contables`, `cuenta_caja`, motor con asientos de destino y plan del año nuevo automático, `cuentas_gasto` |
| 20261216 | erp_f3_tipos_vehiculo | `20261216_erp_tipos_vehiculo.sql`: `vehicles.tipo` acepta VAN y CAMION |
| 20261217 | erp_f4_sunat · erp_f4_clientes_varios · erp_f4_sunat_cola | `20261217_erp_f4_sunat.sql`: detalle `invoice_items`, forma de pago/cuotas, detracción, estado SUNAT, bucket `cpe`, `emitir_comprobante` v2, cola pg_cron cada 5 min (secreto en Vault). El envío lo hace la Edge Function `supabase/functions/sunat` |
| 20261217 | erp_f5_corte · erp_f5_corte_varios_anios | `20261217_erp_f5_corte.sql`: libro RH, tipos de comprobante del catálogo 10, `legado.ajustes`, `legado_migrar_anio` (traspaso al journal), `legado_cuadre_mensual`, `legado_conciliar`. Ensayado: 2022-2026 en 36 s, cuadre exacto |
| 20261217 | erp_f6_maestros | `20261217_erp_f6_maestros.sql`: clientes (+dirección), proveedores y vehículos del sistema anterior; `presupuestos_anteriores` (+items) y `baremo_conceptos` de consulta |
| 20261217 | erp_f7_ple · erp_f7_ple_serie_numero | `20261217_erp_f7_ple.sql`: `ple_libro` genera PLE 5.1 Diario, 5.3 Plan y 6.1 Mayor (ventas y compras van por SIRE) |
| 20261218 | erp_f8_almacen_proveedores · erp_f8_almacen_responsable · erp_f8_compra_almacen · erp_f8_unidad_documento | `20261218_erp_f8_almacen_proveedores.sql`: almacén general (604 productos y kardex del sistema anterior, stock idéntico) y por unidad/placa (materiales + compras 9x + facturado), `almacen_movimiento`, `proveedor_historial`; `registrar_compra` saca a la placa los repuestos de una compra con O.T. **El día del corte:** `select public.legado_migrar_almacen();` |
| 20261218 | erp_f9_tipo_pintura | `20261218_erp_f9_tipo_pintura.sql`: `quotations.tipo_pintura` (SOLIDO, METALICO, TRICAPA) y `crear_proforma` lo guarda. El recargo de 25% del tricapa se aplica en la proforma |
| 20261218 | erp_f10_tarifas_descuento_dashboard · erp_f10_dashboard_planilla | `20261218_erp_f10_tarifas_descuento_dashboard.sql`: tarifa propia por aseguradora/flota (`pagadores.moneda/tarifa_pano/tarifa_hora`) y 17 flotas del sistema anterior; descuento corporativo en `crear_proforma` (`descuento_pct`, `descuento`; subtotal = valor venta neto); `dashboard_finanzas`, `dashboard_detalle`, `dashboard_planilla`, `dashboard_personal` (oficial donde hay asientos, sistema anterior donde no) |
| 20261222 | erp_f11_usuarios_dni · erp_f11_personal_lista_2026 | `users.dni` y `users.clave_inicial`; ficha de personal con la lista vigente (28 con DNI, cargo, celular y cuenta). Cuentas: Edge Function `usuarios` (create por DNI con clave inicial, reset, cambiar_clave) |
| 20261222 | erp_f12_reportes_contables · erp_f12_explorador_columna_f (+ `pendiente/carga_explorador.sql`, pegado por el usuario) | `20261222_erp_f12_reportes_contables.sql`: Explorador, Movimiento anual y mensual (`conta_*`, oficial donde hay asientos y sistema anterior donde no); carga del Explorador .xls del sistema anterior (`legado_explorador_subir/aplicar`, sincroniza asiento por asiento). Cuadre 2026 ene-nov: 32 de 32 cuentas al céntimo |
| 20261226 | erp_f13_compras_terceros | `20261223_erp_f13_compras_terceros.sql`: `buscar_terceros`, `buscar_cuentas`, proveedores por tipo de documento, clientes con contacto e historial, `guardar_compra`, `compra_cambiar_periodo`, `anular_compra`, `empleado_cambiar_area` |
| 20261226 | erp_f14_baja_comprobantes | `20261223_erp_f14_baja_comprobantes.sql`: `anular_comprobante` y estados de baja (RA/RC los envía la Edge Function `sunat`) |
| 20261226 | erp_f15_cajas | `20261223_erp_f15_cajas.sql`: cajas de cobranzas soles y dólares (internas, sin asiento) y caja chica (con asiento), transferencias, rendiciones, arqueos; Libro caja y bancos. **`registrar_cobro` deja de generar asiento** |
| 20261226 | erp_f16_libros_daot | `20261223_erp_f16_libros_daot.sql`: asientos de caja chica (`cuentas_contables.caja_chica` y `por_rendir`), `guardar_asiento`, `diario_simplificado`, PLE 5.2 y 5.4, `daot_resumen`, `daot_detalle` |
| 20261226 | erp_f17_material_pano | `20261223_erp_f17_material_pano.sql`: `control_panos` y ajuste `material_pano` (lija por paño) |
| 20261226 | erp_f18_mantenimiento | `20261226_erp_f18_mantenimiento.sql`: `quotations.tipo_servicio`, `origen_proforma_id`, `origen_anterior`, `quotation_items.adicional`; `plantilla_mantenimiento` y `crear_proforma` (jalar un mantenimiento a otra placa: de lo jalado solo cambia el precio y el kilometraje del detalle). |
| 20261226 | erp_f18b_mantenimiento_globales | `20261226_erp_f18b_mantenimiento_globales.sql`: `plantilla_mantenimiento` suma la mano de obra que el sistema anterior cobraba como monto global por sección y devuelve la base original |
| 20261226 | erp_f19_sin_internet | `20261226_erp_f19_sin_internet.sql`: `sincronizar()` registra una sola vez lo hecho sin internet y detecta cambios de otra persona; `paquete_sin_internet()` entrega lo mínimo para trabajar sin conexión. |
| 20261226 | erp_f20_correcciones | `20261226_erp_f20_correcciones.sql`: `editar_checkin()`, `editar_proforma()` y `editar_orden()` corrigen lo ya creado y dejan el antes y el después en `auditoria`; `proxima_ot()` muestra la O.T. que sigue; el paquete sin internet incluye los daños marcados en recepción. |
| 20261227 | erp_f21_contabilidad_1 a _3 | `20261226_erp_f21_contabilidad.sql`: tipo de cambio diario, cuenta de amarre de clientes y proveedores, anticipos y su aplicación, pago de documentos del sistema anterior, importación del banco (Excel) y de compras (SIRE), cuadre de arqueos y movimiento general de caja, balance por nivel de cuenta, mayor analítico, por cobrar y por pagar, detracciones, registros, kardex valorizado y voucher siempre automático. |
| 20270102 | erp_f22_clave_ruc | `20270102_erp_f22_clave_ruc.sql`: la clave del servicio de consulta de RUC se pega en Configuración → Consulta RUC (ADMIN y GERENCIA) y queda cifrada en Vault. Solo el service role puede guardarla o leerla; la auditoría registra quién y cuándo, sin la clave. Publicada con la Edge Function `ruc` (versión 2) y el frontend de la misma versión. |
| 20270103 | erp_f23_velocidad | `20270103_erp_f23_velocidad.sql`: el panel financiero, planilla, existencias, historial por placa y cuentas de gasto se calculan agrupando primero (mismos resultados y permisos). Aplicada el 2 de enero de 2027. |
| 20270103 | erp_f24_tipo_cambio_sunat | `20270103_erp_f24_tipo_cambio_sunat.sql`: el tipo de cambio del día se trae solo de SUNAT cada hora hasta tenerlo; lo registrado por Contabilidad no se pisa. Aplicada el 2 de enero de 2027 con la Edge Function `tipo-cambio` versión 1 (con `verify_jwt` desactivado: ella misma valida la sesión o la clave de la tarea programada). |

F13 a F17 se aplicaron el 26 de diciembre de 2026, junto con la Edge Function `sunat` (versión 15) y el frontend de la misma versión.

F21 se aplicó el 27 de diciembre de 2026 en tres partes, junto con la Edge Function `ruc` (versión 1) y el frontend de la misma versión; las 36 funciones quedaron idénticas a las del archivo. `ruc` consulta apis.net.pe (`api.decolecta.com`) y necesita la clave del proveedor: desde F22 se pega en Configuración → Consulta RUC, y el secreto `RUC_API_TOKEN` queda solo como respaldo (y, si se quiere, `RUC_LIMITE_DIA`, o `RUC_API_URL` con `{ruc}` para usar otro proveedor); sin la clave responde que la consulta no está activada.

Pendiente de pegar en el SQL Editor: `../pendiente/seguridad_parte_b.sql`
(activa RLS en las tablas originales con reglas por rol, quita el acceso anónimo y borra `users.password`).

`historico/` guarda los SQL de diseño del 14-dic (algunos se aplicaron en el proyecto anterior).

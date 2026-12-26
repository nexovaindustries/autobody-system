#!/usr/bin/env node
// Servidor MCP del ERP Autobody (stdio).
// Inicia sesión en Supabase con un usuario del sistema: todo lo que hace la IA
// pasa por las mismas reglas de la base (RLS por rol + funciones en transacción).
//
// Variables de entorno:
//   AUTOBODY_SUPABASE_URL   (por defecto el proyecto autobody-sac)
//   AUTOBODY_SUPABASE_KEY   clave publicable del proyecto
//   AUTOBODY_EMAIL          usuario del ERP (su rol define qué puede hacer)
//   AUTOBODY_PASSWORD
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const URL = process.env.AUTOBODY_SUPABASE_URL || 'https://fycpisrqndcphhnribzo.supabase.co';
const KEY = process.env.AUTOBODY_SUPABASE_KEY;
const EMAIL = process.env.AUTOBODY_EMAIL;
const PASSWORD = process.env.AUTOBODY_PASSWORD;
if (!KEY || !EMAIL || !PASSWORD) {
  console.error('Faltan AUTOBODY_SUPABASE_KEY, AUTOBODY_EMAIL o AUTOBODY_PASSWORD');
  process.exit(1);
}

const sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: true } });
const { error: errLogin } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
if (errLogin) { console.error('No se pudo iniciar sesión:', errLogin.message); process.exit(1); }

const ok = (data) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fallo = (e) => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
const run = (fn) => async (args) => { try { return ok(await fn(args)); } catch (e) { return fallo(e); } };
const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const rpc = (fn, args) => q(sb.rpc(fn, args));

const server = new McpServer({ name: 'autobody-erp', version: '1.0.0' });

server.tool('quien_soy', 'Usuario y rol con el que opera la IA', {}, run(async () => {
  const { data } = await sb.auth.getUser();
  return q(sb.from('users').select('name, email, role, active').eq('id', data.user.id).single());
}));

server.tool('buscar_orden', 'Busca órdenes por número de O.T. o placa (estado, cliente, aseguradora, totales, etapas de producción)',
  { ot: z.number().int().optional(), placa: z.string().optional() },
  run(async ({ ot, placa }) => {
    let sel = sb.from('orders').select('numero_ot, codigoSeguimiento, status, fechaEstimadaEntrega, createdAt, cliente:customers(nombre, dni_ruc, telefono), vehiculo:vehicles(placa, marca, modelo, tipo), cotizacion:quotations(numero, aseguradora, tipo_cliente, moneda, subtotal, igv, total), etapas:order_stages(etapa, estado, inicio, fin)').order('createdAt', { ascending: false }).limit(10);
    if (ot) sel = sel.eq('numero_ot', ot);
    if (placa) { const v = await q(sb.from('vehicles').select('id').ilike('placa', placa.replace(/[^A-Za-z0-9]/g, '%'))); sel = sel.in('vehiculoId', v.map(x => x.id)); }
    return q(sel);
  }));

server.tool('ordenes_en_taller', 'Lista las órdenes abiertas (no entregadas/anuladas) con su estado y días desde el ingreso', {},
  run(async () => {
    const rows = await q(sb.from('orders').select('numero_ot, status, createdAt, fechaEstimadaEntrega, vehiculo:vehicles(placa, marca, modelo), cotizacion:quotations(aseguradora)').not('status', 'in', '(ENTREGADO,ANULADO,PERDIDA_TOTAL)').order('createdAt'));
    return rows.map(r => ({ ...r, dias_en_taller: Math.floor((Date.now() - new Date(r.createdAt).getTime()) / 86400000),
      atrasado: r.fechaEstimadaEntrega ? new Date(r.fechaEstimadaEntrega) < new Date() : null }));
  }));

server.tool('ingresos_del_mes', 'Ingresos vehiculares de un mes (O.T., placa, cliente, severidad, estado) y conteo por cliente',
  { anio: z.number().int(), mes: z.number().int().min(1).max(12) },
  run(async ({ anio, mes }) => {
    const ini = new Date(Date.UTC(anio, mes - 1, 1, 5)).toISOString(); const fin = new Date(Date.UTC(mes === 12 ? anio + 1 : anio, mes % 12, 1, 5)).toISOString();
    const rows = await q(sb.from('vehicle_checkins').select('numero_ot, fecha, aseguradora, severidad, indicador, tipo_servicio, vehiculo:vehicles(placa, marca, modelo)').gte('fecha', ini).lt('fecha', fin).order('numero_ot'));
    const porCliente = {}; rows.forEach(r => { const k = r.aseguradora || 'Particular'; porCliente[k] = (porCliente[k] || 0) + 1; });
    return { total: rows.length, por_cliente: porCliente, ingresos: rows };
  }));

server.tool('cotizar', 'Crea una proforma AB-OP-F-02 por secciones (REPUESTO, PLANCHADO, PINTURA, MECANICA). Los totales los calcula la base.',
  {
    cliente: z.object({ nombre: z.string(), dni_ruc: z.string().optional(), telefono: z.string().optional() }),
    vehiculo: z.object({ placa: z.string(), marca: z.string(), modelo: z.string(), tipo: z.enum(['LIVIANO', 'TRACTO', 'BUS']).optional() }),
    tipo_cliente: z.enum(['SEGURO', 'RENTING', 'MINERIA', 'PARTICULAR']),
    aseguradora: z.string().optional(),
    moneda: z.enum(['PEN', 'USD']),
    items: z.array(z.object({
      seccion: z.enum(['REPUESTO', 'PLANCHADO', 'PINTURA', 'MECANICA']), descripcion: z.string(),
      cantidad: z.number().optional(), medida: z.string().optional(), costo_unitario: z.number().optional(),
      horasHombre: z.number().optional(), panos: z.number().optional(), costoManoObra: z.number().optional(),
    })).min(1),
    dias_trabajo: z.number().int().optional(), numero_ot: z.number().int().optional(), notas: z.string().optional(),
  },
  run(args => rpc('crear_proforma', { p: args })));

server.tool('aprobar_proforma', 'Aprueba una proforma (por su número COT-AAAA-NNNN) y crea la orden de trabajo con su O.T.',
  { numero: z.string() },
  run(async ({ numero }) => {
    const cot = await q(sb.from('quotations').select('id').eq('numero', numero).single());
    return rpc('aprobar_proforma', { p_cotizacion_id: cot.id });
  }));

server.tool('cambiar_estado', 'Cambia el estado comercial de una orden (registra historial y mensaje para el portal)',
  { ot: z.number().int(), estado: z.enum(['RECIBIDO', 'EN_EVALUACION', 'PENDIENTE_ASEGURADORA', 'APROBACION_CLIENTE', 'ESPERANDO_REPUESTOS', 'EN_PRODUCCION', 'LISTO', 'ENTREGADO', 'PERDIDA_TOTAL', 'ANULADO']), mensaje: z.string().optional() },
  run(async ({ ot, estado, mensaje }) => {
    const o = await q(sb.from('orders').select('id').eq('numero_ot', ot).single());
    return rpc('cambiar_estado_orden', { p_orden_id: o.id, p_status: estado, p_mensaje: mensaje ?? null, p_tecnico_id: null, p_cambiar_tecnico: false });
  }));

server.tool('mover_etapa', 'Inicia, termina o rechaza (control de calidad) una etapa de producción de una O.T.',
  { ot: z.number().int(), etapa: z.enum(['ESPERA_PROGRAMACION', 'DESARMADO', 'PLANCHADO', 'PINTURA', 'PULIDO', 'ARMADO', 'MECANICA', 'CONTROL_CALIDAD', 'LAVADO', 'TERCEROS', 'REPROCESO', 'PULIDO_2']), accion: z.enum(['INICIAR', 'TERMINAR', 'RECHAZAR']), nota: z.string().optional() },
  run(async ({ ot, etapa, accion, nota }) => {
    const o = await q(sb.from('orders').select('id').eq('numero_ot', ot).single());
    return rpc('mover_etapa', { p_orden_id: o.id, p_etapa: etapa, p_accion: accion, p_responsable_id: null, p_nota: nota ?? null });
  }));

server.tool('registrar_cobro', 'Registra un cobro (deducible, seguro, particular, guardianía…). Es control interno: el efectivo entra a la caja de cobranzas de su moneda, sin asiento contable',
  { ot: z.number().int().optional(), concepto: z.enum(['DEDUCIBLE', 'SEGURO', 'PARTICULAR', 'GUARDIANIA', 'ADELANTO', 'OTRO']), medio: z.enum(['EFECTIVO', 'TRANSFERENCIA', 'DEPOSITO', 'TARJETA', 'YAPE_PLIN', 'CHEQUE']), moneda: z.enum(['PEN', 'USD']), monto: z.number().positive(), tipo_cambio: z.number().optional(), pagador: z.string().optional(), banco: z.string().optional() },
  run(async (a) => {
    let orden = null;
    if (a.ot) orden = await q(sb.from('orders').select('id, cotizacionId, clienteId').eq('numero_ot', a.ot).maybeSingle());
    return rpc('registrar_cobro', { p: { ...a, numero_ot: a.ot, orden_id: orden?.id, cotizacion_id: orden?.cotizacionId, cliente_id: orden?.clienteId } });
  }));

server.tool('caja_del_dia', 'Cobros de una fecha (AAAA-MM-DD) agrupados por caja/banco y moneda',
  { fecha: z.string() },
  run(async ({ fecha }) => {
    const rows = await q(sb.from('payments').select('concepto, medio, moneda, monto, pagador, estado, orden:orders(numero_ot)').gte('fecha', `${fecha}T00:00:00-05:00`).lte('fecha', `${fecha}T23:59:59-05:00`).eq('estado', 'REGISTRADO'));
    const res = {}; rows.forEach(r => { const k = `${r.medio === 'EFECTIVO' ? 'Caja' : 'Banco'} ${r.moneda}`; res[k] = Math.round(((res[k] || 0) + Number(r.monto)) * 100) / 100; });
    return { resumen: res, cobros: rows };
  }));

server.tool('balance_comprobacion', 'Balance de comprobación de un año (y rango de meses)',
  { anio: z.number().int(), mes_desde: z.number().int().min(1).max(12).optional(), mes_hasta: z.number().int().min(1).max(12).optional() },
  run(({ anio, mes_desde, mes_hasta }) => rpc('balance_comprobacion', { p_anio: anio, p_mes_desde: mes_desde ?? 1, p_mes_hasta: mes_hasta ?? 12 })));

server.tool('guardiania_pendiente', 'Vehículos en guardianía / pérdida total con días y monto acumulado', {},
  run(async () => {
    const rows = await q(sb.from('storage_charges').select('motivo, fecha_inicio, horas_gracia, tarifa_dia, moneda, estado, vehiculo:vehicles(placa, marca, modelo)').eq('estado', 'ABIERTO'));
    return rows.map(g => { const total = Math.ceil((Date.now() - new Date(g.fecha_inicio).getTime()) / 86400000); const exceso = Math.max(0, total - g.horas_gracia / 24);
      return { ...g, dias_totales: total, dias_exceso: exceso, monto: exceso * Number(g.tarifa_dia) }; });
  }));

await server.connect(new StdioServerTransport());

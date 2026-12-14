import { supabase } from './supabase';
import { mergeBaremo, redondear2 } from './baremo';
import { enSoles } from './moneda';

const BUCKET_FOTOS = 'proforma-fotos';

// Helper to simulate network latency
const delay = (ms = 100) => new Promise(resolve => setTimeout(resolve, ms));

// Generate a UUID v4 (Supabase tables created via Prisma don't have DEFAULT gen_random_uuid())
const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
};

// Id del usuario con sesión (Supabase Auth). Es el mismo id de public.users.
const getUserIdFromSession = async (): Promise<string | null> => {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
};

// Llama a la Edge Function "usuarios" (alta y cambios de usuarios; solo ADMIN)
const invocarUsuarios = async (body: any) => {
  const { data, error } = await supabase.functions.invoke('usuarios', { body });
  if (error) {
    let msg = error.message;
    try { msg = (await (error as any).context.json()).error || msg; } catch { /* sin cuerpo */ }
    return { data: { success: false, error: msg } };
  }
  return { data };
};

// Arma la respuesta del portal a partir de lo que devuelve la función seguimiento()
const construirSeguimiento = (order: any) => {
  const ORDER_STATUS_LABELS: Record<string, string> = {
    RECIBIDO: 'Recibido',
    EN_EVALUACION: 'En Evaluación',
    ESPERANDO_REPUESTOS: 'Esperando Repuestos',
    EN_PLANCHADO: 'En Planchado',
    EN_PINTURA: 'En Pintura',
    EN_CONTROL_CALIDAD: 'Control de Calidad',
    LISTO: 'Listo para Entrega',
    ENTREGADO: 'Entregado',
  };
  const ORDER_STATUS_TO_STAGE: Record<string, string> = {
    RECIBIDO: 'RECEPCION',
    EN_EVALUACION: 'RECEPCION',
    ESPERANDO_REPUESTOS: 'RECEPCION',
    EN_PLANCHADO: 'EN_REPARACION',
    EN_PINTURA: 'EN_REPARACION',
    EN_CONTROL_CALIDAD: 'EN_REPARACION',
    LISTO: 'LISTO_ENTREGA',
    ENTREGADO: 'COMPLETADO',
  };
  const stage = ORDER_STATUS_TO_STAGE[order.status] || 'RECEPCION';
  const stages = [
    { id: 'RECEPCION', label: 'Recepción', emoji: '🔴', description: 'Vehículo recibido en el taller',
      active: stage === 'RECEPCION', completed: ['EN_REPARACION', 'LISTO_ENTREGA', 'COMPLETADO'].includes(stage) },
    { id: 'EN_REPARACION', label: 'En Reparación', emoji: '🟡', description: 'Trabajos de reparación en proceso',
      active: stage === 'EN_REPARACION', completed: ['LISTO_ENTREGA', 'COMPLETADO'].includes(stage) },
    { id: 'LISTO_ENTREGA', label: 'Listo para Entrega', emoji: '🟢', description: 'Reparación completada, listo para recoger',
      active: stage === 'LISTO_ENTREGA', completed: stage === 'COMPLETADO' },
  ];
  const logs = [...(order.statusLogs || [])].sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return {
    codigo: order.codigoSeguimiento,
    status: order.status,
    statusLabel: ORDER_STATUS_LABELS[order.status] || order.status,
    stage,
    stages,
    isWaitingParts: order.status === 'ESPERANDO_REPUESTOS',
    mensajeCliente: order.mensajeCliente,
    fechaIngreso: order.createdAt,
    fechaEstimadaEntrega: order.fechaEstimadaEntrega,
    ultimaActualizacion: order.updatedAt,
    vehiculo: {
      placa: order.vehiculo?.placa,
      descripcion: `${order.vehiculo?.marca ?? ''} ${order.vehiculo?.modelo ?? ''}`.trim(),
      color: order.vehiculo?.color,
    },
    cliente: { nombre: order.cliente?.nombre },
    historial: logs.map((log: any) => ({
      status: log.status,
      statusLabel: ORDER_STATUS_LABELS[log.status] || log.status,
      mensaje: log.mensaje,
      fecha: log.createdAt,
    })),
  };
};

// Dummy interceptor structure to prevent frontend errors
const mockInterceptors = {
  request: {
    use: (onFulfilled?: any) => {
      // Just save it or ignore for now as we simulate inside the calls
      return 1;
    },
    eject: () => {}
  },
  response: {
    use: (onFulfilled?: any, onRejected?: any) => {
      return 1;
    },
    eject: () => {}
  }
};

// Main API class that mocks Axios behavior using Supabase
class ApiMockClient {
  interceptors = mockInterceptors;
  defaults = {
    baseURL: '/api',
    headers: {
      common: {},
      Authorization: ''
    }
  };

  private async checkConnection() {
    const key = localStorage.getItem('SUPABASE_ANON_KEY') || (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;
    if (!key) {
      throw new Error('Supabase Anon Key no configurada. Por favor, inicie sesión o configure los ajustes de conexión.');
    }
  }

  private handleResponse(res: { data: any }): { data: any } {
    if (res && res.data && res.data.success === false) {
      const errMsg = res.data.error || 'Ocurrió un error inesperado';
      const err = new Error(errMsg) as any;
      err.response = {
        status: 400,
        data: {
          success: false,
          error: errMsg
        }
      };
      throw err;
    }
    return res;
  }

  async get(url: string, config?: any): Promise<{ data: any }> {
    return this.handleResponse(await this._get(url, config));
  }

  // GET Mock Router
  async _get(url: string, config?: any): Promise<{ data: any }> {
    await this.checkConnection();
    await delay(150);

    const parsedUrl = new URL(url, 'http://dummy-base-api.com');
    const path = parsedUrl.pathname;
    const params = config?.params || {};

    // 1. GET /auth/me
    if (path === '/auth/me') {
      const userId = await getUserIdFromSession();
      if (!userId) {
        return { data: { success: false, error: 'No autorizado' } };
      }
      const { data: user, error } = await supabase
        .from('users')
        .select('id, name, email, role, active, createdAt')
        .eq('id', userId)
        .single();

      if (error || !user) {
        return { data: { success: false, error: 'Usuario no encontrado' } };
      }
      return { data: { success: true, data: user } };
    }

    // 2. GET /users
    if (path === '/users') {
      const { data: users, error } = await supabase
        .from('users')
        .select('id, name, email, role, active, createdAt')
        .order('name', { ascending: true });

      if (error) throw new Error(error.message);
      return { data: { success: true, data: users } };
    }

    // 3. GET /quotations/:id
    if (path.startsWith('/quotations/')) {
      const id = path.split('/')[2];
      const { data: quotation, error } = await supabase
        .from('quotations')
        .select('*')
        .eq('id', id)
        .single();

      if (error || !quotation) {
        return { data: { success: false, error: 'Proforma no encontrada' } };
      }

      // Fetch related data with separate queries (avoids FK requirement in Supabase)
      const [clienteRes, vehiculoRes, itemsRes, createdByRes, orderRes, fotosRes] = await Promise.all([
        quotation.clienteId
          ? supabase.from('customers').select('*').eq('id', quotation.clienteId).single()
          : Promise.resolve({ data: null }),
        quotation.vehiculoId
          ? supabase.from('vehicles').select('*').eq('id', quotation.vehiculoId).single()
          : Promise.resolve({ data: null }),
        supabase.from('quotation_items').select('*').eq('cotizacionId', id),
        quotation.createdById
          ? supabase.from('users').select('id, name').eq('id', quotation.createdById).single()
          : Promise.resolve({ data: null }),
        supabase.from('orders').select('*').eq('cotizacionId', id).maybeSingle(),
        supabase.from('quotation_photos').select('*').eq('cotizacionId', id).order('createdAt', { ascending: true }),
      ]);

      // Fotos: el bucket es privado, se entregan con enlaces temporales (1 hora)
      let fotos: any[] = fotosRes.data || [];
      if (fotos.length) {
        const { data: firmadas } = await supabase.storage.from(BUCKET_FOTOS).createSignedUrls(fotos.map(f => f.path), 3600);
        const porPath = Object.fromEntries((firmadas || []).map((f: any) => [f.path, f.signedUrl]));
        fotos = fotos.map(f => ({ ...f, url: porPath[f.path] || null }));
      }

      return {
        data: {
          success: true,
          data: {
            ...quotation,
            cliente: clienteRes.data || null,
            vehiculo: vehiculoRes.data || null,
            items: itemsRes.data || [],
            createdBy: createdByRes.data || null,
            order: orderRes.data || null,
            fotos,
          },
        },
      };
    }

    // 4. GET /quotations
    if (path === '/quotations') {
      const page = Number(params.page || 1);
      const limit = Number(params.limit || 20);

      // Fetch base quotations without relational joins
      let baseQuery = supabase.from('quotations').select('*');

      if (params.aseguradora) {
        baseQuery = baseQuery.eq('aseguradora', params.aseguradora);
      }
      if (params.aprobada !== undefined) {
        baseQuery = baseQuery.eq('aprobada', params.aprobada === 'true');
      }

      const { data: allItems, error } = await baseQuery.order('createdAt', { ascending: false });
      if (error) throw new Error(error.message);

      let items: any[] = allItems || [];

      // Batch fetch related customers and vehicles (avoids N+1 and FK requirements)
      const clienteIds = [...new Set(items.map((q: any) => q.clienteId).filter(Boolean))];
      const vehiculoIds = [...new Set(items.map((q: any) => q.vehiculoId).filter(Boolean))];

      const [clientesRes, vehiculosRes] = await Promise.all([
        clienteIds.length > 0
          ? supabase.from('customers').select('*').in('id', clienteIds)
          : Promise.resolve({ data: [] }),
        vehiculoIds.length > 0
          ? supabase.from('vehicles').select('*').in('id', vehiculoIds)
          : Promise.resolve({ data: [] }),
      ]);

      const clienteMap: Record<string, any> = Object.fromEntries(
        (clientesRes.data || []).map((c: any) => [c.id, c])
      );
      const vehiculoMap: Record<string, any> = Object.fromEntries(
        (vehiculosRes.data || []).map((v: any) => [v.id, v])
      );

      // Enrich items with related data in memory
      let enrichedItems = items.map((q: any) => ({
        ...q,
        cliente: clienteMap[q.clienteId] || null,
        vehiculo: vehiculoMap[q.vehiculoId] || null,
      }));

      // Filter by search string after enrichment (can now search by client name and plate)
      if (params.search) {
        const searchLower = String(params.search).toLowerCase();
        enrichedItems = enrichedItems.filter((q: any) =>
          (q.numero && q.numero.toLowerCase().includes(searchLower)) ||
          (q.cliente && q.cliente.nombre && q.cliente.nombre.toLowerCase().includes(searchLower)) ||
          (q.vehiculo && q.vehiculo.placa && q.vehiculo.placa.toLowerCase().includes(searchLower))
        );
      }

      const total = enrichedItems.length;
      const skip = (page - 1) * limit;
      const paginatedItems = enrichedItems.slice(skip, skip + limit);

      return {
        data: {
          success: true,
          data: {
            items: paginatedItems,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
          },
        },
      };
    }

    // 5. GET /orders/stats/dashboard
    if (path === '/orders/stats/dashboard') {
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      
      const startOfWeek = new Date(now);
      startOfWeek.setDate(now.getDate() - now.getDay());
      const startOfWeekStr = startOfWeek.toISOString();

      // Fetch orders
      const { data: orders, error: oError } = await supabase
        .from('orders')
        .select('status, createdAt');

      if (oError) throw new Error(oError.message);

      // Fetch approved quotations for this month
      const { data: monthlyQuotations, error: qError } = await supabase
        .from('quotations')
        .select('total, aseguradora, moneda, tipoCambio')
        .eq('aprobada', true)
        .gte('createdAt', startOfMonth);

      if (qError) throw new Error(qError.message);

      const activeToday = (orders || []).filter(
        o => o.status !== 'ENTREGADO' && o.createdAt >= startOfDay
      ).length;

      const activeWeek = (orders || []).filter(
        o => o.status !== 'ENTREGADO' && o.createdAt >= startOfWeekStr
      ).length;

      const byStatusMap = new Map<string, number>();
      for (const o of orders || []) {
        byStatusMap.set(o.status, (byStatusMap.get(o.status) ?? 0) + 1);
      }
      const byStatus = [...byStatusMap.entries()].map(([status, count]) => ({ status, count }));

      const monthlyRevenue = (monthlyQuotations || []).reduce((acc, q: any) => acc + enSoles(q.total || 0, q.moneda, q.tipoCambio), 0);

      const aseguradoraMap = new Map<string, number>();
      for (const q of monthlyQuotations || []) {
        if (q.aseguradora) {
          aseguradoraMap.set(q.aseguradora, (aseguradoraMap.get(q.aseguradora) ?? 0) + 1);
        }
      }
      const byAseguradora = [...aseguradoraMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([aseguradora, count]) => ({ aseguradora, count }));

      return {
        data: {
          success: true,
          data: {
            activeToday,
            activeWeek,
            byStatus,
            monthlyRevenue,
            byAseguradora
          }
        }
      };
    }

    // 6. GET /orders/:id
    if (path.startsWith('/orders/') && path !== '/orders') {
      const id = path.split('/')[2];
      const { data: order, error } = await supabase
        .from('orders')
        .select(`
          *,
          cliente:customers(*),
          vehiculo:vehicles(*),
          tecnico:users(id, name),
          cotizacion:quotations(*, items:quotation_items(*)),
          statusLogs:order_status_logs(*, user:users(id, name))
        `)
        .eq('id', id)
        .single();

      if (error || !order) {
        return { data: { success: false, error: 'Orden no encontrada' } };
      }

      // Sort statusLogs by createdAt desc
      if (order.statusLogs) {
        order.statusLogs.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }

      return { data: { success: true, data: order } };
    }

    // 7. GET /orders
    if (path === '/orders') {
      const page = Number(params.page || 1);
      const limit = Number(params.limit || 20);
      
      // Since complex client-side search/relational filters can be hard in pure Supabase API without RPC, 
      // we'll query orders, then apply filter and paginate locally to ensure perfect robust search results.
      let query = supabase
        .from('orders')
        .select(`
          *,
          cliente:customers(*),
          vehiculo:vehicles(*),
          tecnico:users(id, name)
        `);

      if (params.status) {
        query = query.eq('status', params.status);
      }
      if (params.tecnicoId) {
        query = query.eq('tecnicoId', params.tecnicoId);
      }

      const { data: allItems, error } = await query.order('createdAt', { ascending: false });

      if (error) throw new Error(error.message);

      let items = allItems || [];

      // Filter by search string (trackingCode, client name, or plate)
      if (params.search) {
        const searchLower = String(params.search).toLowerCase();
        items = items.filter(o => 
          (o.codigoSeguimiento && o.codigoSeguimiento.toLowerCase().includes(searchLower)) ||
          (o.cliente && o.cliente.nombre && o.cliente.nombre.toLowerCase().includes(searchLower)) ||
          (o.vehiculo && o.vehiculo.placa && o.vehiculo.placa.toLowerCase().includes(searchLower))
        );
      }

      const total = items.length;
      const skip = (page - 1) * limit;
      const paginatedItems = items.slice(skip, skip + limit);

      // Simulating database row count _count property
      const itemsWithCount = paginatedItems.map(item => ({
        ...item,
        _count: { statusLogs: 0 } // We'll mock this for now or fetch it if needed. The frontend just uses it.
      }));

      return {
        data: {
          success: true,
          data: {
            items: itemsWithCount,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit)
          }
        }
      };
    }

    // 8. GET /settings/baremo  (baremo de horas hombre + valor hora)
    if (path === '/settings/baremo') {
      const { data: row, error } = await supabase.from('settings').select('value').eq('key', 'baremo_hh').maybeSingle();
      if (error) throw new Error(error.message);
      return { data: { success: true, data: mergeBaremo(row?.value as any) } };
    }

    // 9. GET /tracking-placa?placa=...&dni=...  (portal del cliente, sin sesión)
    if (path === '/tracking-placa' || path === '/api/tracking-placa') {
      const placa = String(params.placa || parsedUrl.searchParams.get('placa') || '');
      const dni = String(params.dni || parsedUrl.searchParams.get('dni') || '');
      const { data: orden, error } = await supabase.rpc('seguimiento', { p_placa: placa, p_dni: dni });
      if (error || !orden) {
        return { data: { success: false, error: 'No encontramos un vehículo con esa placa y DNI/RUC' } };
      }
      return { data: { success: true, data: construirSeguimiento(orden) } };
    }

    throw new Error(`Endpoint GET desconodido: ${path}`);
  }

  async post(url: string, data?: any, config?: any): Promise<{ data: any }> {
    return this.handleResponse(await this._post(url, data, config));
  }

  // POST Mock Router
  async _post(url: string, data?: any, config?: any): Promise<{ data: any }> {
    await this.checkConnection();
    await delay(200);

    const parsedUrl = new URL(url, 'http://dummy-base-api.com');
    const path = parsedUrl.pathname;

    // 1. POST /auth/login  (Supabase Auth)
    if (path === '/auth/login') {
      const { email, password } = data || {};
      if (!email || !password) {
        return { data: { success: false, error: 'Datos inválidos' } };
      }

      const { data: auth, error } = await supabase.auth.signInWithPassword({
        email: String(email).trim().toLowerCase(),
        password,
      });
      if (error || !auth.session) {
        return { data: { success: false, error: 'Credenciales incorrectas' } };
      }

      const { data: user } = await supabase
        .from('users')
        .select('id, name, email, role, active')
        .eq('id', auth.user.id)
        .maybeSingle();

      if (!user || !user.active) {
        await supabase.auth.signOut();
        return { data: { success: false, error: 'Usuario inactivo o sin acceso al sistema' } };
      }

      return {
        data: {
          success: true,
          data: {
            user: { id: user.id, name: user.name, email: user.email, role: user.role },
            token: auth.session.access_token,
            refreshToken: auth.session.refresh_token,
          }
        }
      };
    }

    // 2. POST /auth/refresh  (Supabase renueva la sesión solo; esto la fuerza)
    if (path === '/auth/refresh') {
      const { data: r, error } = await supabase.auth.refreshSession();
      if (error || !r.session) {
        return { data: { success: false, error: 'Sesión expirada' } };
      }
      return { data: { success: true, data: { token: r.session.access_token, refreshToken: r.session.refresh_token } } };
    }

    // 3. POST /users  (Edge Function: crea la cuenta y su fila en public.users)
    if (path === '/users') {
      const { name, email, password, role } = data || {};
      if (!name || !email || !password || !role) {
        return { data: { success: false, error: 'Datos inválidos' } };
      }
      return invocarUsuarios({ action: 'create', name, email, password, role });
    }

    // 4. POST /quotations
    if (path === '/quotations') {
      const { cliente: cData, vehiculo: vData, aseguradora, numeroSiniestro, items: qItems, tiempoEstimadoDias, notas, validezDias, valorHora, moneda, tipoCambio, fotos } = data || {};
      const totalHoras = redondear2(qItems.reduce((acc: number, item: any) => acc + (Number(item.horasHombre) || 0), 0));

      let clienteId = data.clienteId;
      if (!clienteId && cData) {
        // Find existing by dni_ruc
        let existingCust = null;
        if (cData.dni_ruc) {
          const { data: r } = await supabase.from('customers').select('id').eq('dni_ruc', cData.dni_ruc).maybeSingle();
          existingCust = r;
        }

        if (existingCust) {
          clienteId = existingCust.id;
        } else {
          const newCustId = generateUUID();
          const { data: newCust, error: cError } = await supabase
            .from('customers')
            .insert({
              id: newCustId,
              nombre: cData.nombre,
              dni_ruc: cData.dni_ruc || null,
              telefono: cData.telefono,
              email: cData.email || null,
              updatedAt: new Date().toISOString()
            })
            .select('id')
            .single();

          if (cError) throw new Error(`Error al crear cliente: ${cError.message}`);
          clienteId = newCust.id;
        }
      }

      let vehiculoId = data.vehiculoId;
      if (!vehiculoId && vData) {
        // Find by plate
        const { data: existingVeh } = await supabase
          .from('vehicles')
          .select('id')
          .eq('placa', vData.placa.toUpperCase())
          .maybeSingle();

        if (existingVeh) {
          vehiculoId = existingVeh.id;
          if (vData.tipo) {
            await supabase.from('vehicles').update({ tipo: vData.tipo, updatedAt: new Date().toISOString() }).eq('id', existingVeh.id);
          }
        } else {
          const newVehId = generateUUID();
          const { data: newVeh, error: vError } = await supabase
            .from('vehicles')
            .insert({
              id: newVehId,
              placa: vData.placa.toUpperCase(),
              marca: vData.marca,
              modelo: vData.modelo,
              anio: vData.anio || null,
              color: vData.color || null,
              kilometraje: vData.kilometraje || null,
              tipo: vData.tipo || 'LIVIANO',
              customerId: clienteId,
              updatedAt: new Date().toISOString()
            })
            .select('id')
            .single();

          if (vError) throw new Error(`Error al crear vehículo: ${vError.message}`);
          vehiculoId = newVeh.id;
        }
      }

      const subtotal = qItems.reduce((acc: number, item: any) => acc + (item.costoManoObra || 0) + (item.costoMateriales || 0), 0);
      const igv = Math.round(subtotal * 0.18 * 100) / 100;
      const total = Math.round((subtotal + igv) * 100) / 100;

      // Generate unique quotation number
      const { count } = await supabase.from('quotations').select('*', { count: 'exact', head: true });
      const currentYear = new Date().getFullYear();
      const numero = `COT-${currentYear}-${String((count || 0) + 1).padStart(4, '0')}`;

      const createdById = await getUserIdFromSession();
      if (!createdById) throw new Error('Sesión de usuario no válida');

      // Create quotation record
      const quotationId = generateUUID();
      const { data: quotation, error: qError } = await supabase
        .from('quotations')
        .insert({
          id: quotationId,
          numero,
          clienteId,
          vehiculoId,
          aseguradora,
          numeroSiniestro: numeroSiniestro || null,
          tiempoEstimadoDias: tiempoEstimadoDias || 5,
          notas: notas || null,
          validezDias: validezDias || 15,
          subtotal,
          igv,
          total,
          valorHora: Number(valorHora) > 0 ? Number(valorHora) : null,
          totalHoras,
          moneda: moneda === 'USD' ? 'USD' : 'PEN',
          tipoCambio: Number(tipoCambio) > 0 ? Number(tipoCambio) : null,
          aprobada: false,
          createdById,
          updatedAt: new Date().toISOString()
        })
        .select('*')
        .single();

      if (qError) throw new Error(`Error al guardar proforma: ${qError.message}`);

      // Create items
      const itemsToInsert = qItems.map((item: any) => ({
        id: generateUUID(),
        cotizacionId: quotation.id,
        zonaId: item.zonaId,
        zonaLabel: item.zonaLabel,
        subcomponenteId: item.subcomponenteId,
        subcomponenteLabel: item.subcomponenteLabel,
        tipoIntervencion: item.tipoIntervencion,
        descripcion: item.descripcion || null,
        horasHombre: Number(item.horasHombre) || 0,
        nivelDanio: item.nivelDanio || null,
        costoManoObra: item.costoManoObra || 0,
        costoMateriales: item.costoMateriales || 0,
        subtotal: (item.costoManoObra || 0) + (item.costoMateriales || 0)
      }));

      const { error: itemsError } = await supabase
        .from('quotation_items')
        .insert(itemsToInsert);

      if (itemsError) throw new Error(`Error al guardar ítems: ${itemsError.message}`);

      // Fotos (ya comprimidas en el navegador): Storage + referencia en quotation_photos
      let fotosFallidas = 0;
      for (const foto of (fotos || [])) {
        const ext = foto.tipo === 'image/jpeg' ? 'jpg' : 'webp';
        const path = `${quotation.id}/${generateUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from(BUCKET_FOTOS).upload(path, foto.blob, {
          contentType: foto.tipo, cacheControl: '31536000', upsert: false,
        });
        if (upErr) { fotosFallidas++; continue; }
        const { error: rowErr } = await supabase.from('quotation_photos').insert({
          id: generateUUID(),
          cotizacionId: quotation.id,
          zonaId: foto.zonaId || null,
          zonaLabel: foto.zonaLabel || null,
          path,
          bytes: foto.blob.size,
          width: foto.width,
          height: foto.height,
          createdById,
        });
        if (rowErr) fotosFallidas++;
      }

      // Fetch related data individually (avoids Supabase FK requirement)
      const [clienteRes, vehiculoRes, insertedItemsRes, createdByRes] = await Promise.all([
        supabase.from('customers').select('*').eq('id', clienteId).single(),
        supabase.from('vehicles').select('*').eq('id', vehiculoId).single(),
        supabase.from('quotation_items').select('*').eq('cotizacionId', quotation.id),
        supabase.from('users').select('id, name').eq('id', createdById).single(),
      ]);

      const fullQuotation = {
        ...quotation,
        cliente: clienteRes.data || null,
        vehiculo: vehiculoRes.data || null,
        items: insertedItemsRes.data || [],
        createdBy: createdByRes.data || null,
        fotos: [],
        fotosFallidas,
      };

      return { data: { success: true, data: fullQuotation } };
    }

    // 5. POST /orders
    if (path === '/orders') {
      const { cotizacionId, tecnicoId, notas, fechaEstimadaEntrega } = data || {};
      
      const { data: quotation, error: qError } = await supabase
        .from('quotations')
        .select('*')
        .eq('id', cotizacionId)
        .single();

      if (qError || !quotation) {
        return { data: { success: false, error: 'Proforma no encontrada' } };
      }

      // Check if order already exists
      const { data: existingOrd } = await supabase
        .from('orders')
        .select('id')
        .eq('cotizacionId', cotizacionId)
        .maybeSingle();

      if (existingOrd) {
        return { data: { success: false, error: 'Ya existe una orden para esta proforma' } };
      }

      // Generate unique tracking code (6 characters alphanumeric uppercase)
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let trackingCode = '';
      for (let i = 0; i < 10; i++) {
        let cand = '';
        for (let j = 0; j < 6; j++) {
          cand += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        const { data: check } = await supabase.from('orders').select('id').eq('codigoSeguimiento', cand).maybeSingle();
        if (!check) {
          trackingCode = cand;
          break;
        }
      }

      const creatorId = await getUserIdFromSession();
      if (!creatorId) throw new Error('Sesión de usuario no válida');

      // Create Order
      const orderId = generateUUID();
      const { data: newOrder, error: oError } = await supabase
        .from('orders')
        .insert({
          id: orderId,
          codigoSeguimiento: trackingCode,
          cotizacionId,
          clienteId: quotation.clienteId,
          vehiculoId: quotation.vehiculoId,
          tecnicoId: tecnicoId || null,
          notas: notas || null,
          fechaEstimadaEntrega: fechaEstimadaEntrega || null,
          status: 'RECIBIDO',
          updatedAt: new Date().toISOString()
        })
        .select('*')
        .single();

      if (oError) throw new Error(oError.message);

      // Create Status Log
      const { error: logError } = await supabase
        .from('order_status_logs')
        .insert({
          id: generateUUID(),
          orderId: newOrder.id,
          status: 'RECIBIDO',
          mensaje: 'Vehículo recibido en taller',
          userId: creatorId
        });

      if (logError) throw new Error(logError.message);

      // Approve quotation
      await supabase.from('quotations').update({ aprobada: true }).eq('id', cotizacionId);

      // Get full order
      const { data: fullOrder } = await supabase
        .from('orders')
        .select(`
          *,
          cliente:customers(*),
          vehiculo:vehicles(*),
          tecnico:users(id, name),
          cotizacion:quotations(*, items:quotation_items(*)),
          statusLogs:order_status_logs(*, user:users(id, name))
        `)
        .eq('id', newOrder.id)
        .single();

      return { data: { success: true, data: fullOrder } };
    }

    throw new Error(`Endpoint POST desconocido: ${path}`);
  }

  async patch(url: string, data?: any, config?: any): Promise<{ data: any }> {
    return this.handleResponse(await this._patch(url, data, config));
  }

  // PATCH Mock Router
  async _patch(url: string, data?: any, config?: any): Promise<{ data: any }> {
    await this.checkConnection();
    await delay(150);

    const parsedUrl = new URL(url, 'http://dummy-base-api.com');
    const path = parsedUrl.pathname;

    // PATCH /settings/baremo  (solo administradores desde la pantalla Baremo HH)
    if (path === '/settings/baremo') {
      const value = mergeBaremo(data);
      const { error } = await supabase
        .from('settings')
        .upsert({ key: 'baremo_hh', value, updatedAt: new Date().toISOString() });
      if (error) throw new Error(error.message);
      return { data: { success: true, data: value } };
    }

    // 1. PATCH /users/:id  (Edge Function: nombre, rol, activo, contraseña)
    if (path.startsWith('/users/')) {
      const id = path.split('/')[2];
      return invocarUsuarios({ action: 'update', id, ...(data || {}) });
    }

    // 2. PATCH /quotations/:id/approve
    if (path.startsWith('/quotations/') && path.endsWith('/approve')) {
      const id = path.split('/')[2];
      const { data: quotation, error } = await supabase
        .from('quotations')
        .update({ aprobada: true })
        .eq('id', id)
        .select('*, cliente:customers(*), vehiculo:vehicles(*)')
        .single();

      if (error) throw new Error(error.message);
      return { data: { success: true, data: quotation } };
    }

    // 3. PATCH /orders/:id/status
    if (path.startsWith('/orders/') && path.endsWith('/status')) {
      const id = path.split('/')[2];
      const { status, mensaje, tecnicoId } = data || {};

      const userId = await getUserIdFromSession();
      if (!userId) throw new Error('Sesión de usuario no válida');

      const updatePayload: any = {
        status,
        mensajeCliente: mensaje || null
      };
      if (tecnicoId !== undefined) {
        updatePayload.tecnicoId = tecnicoId;
      }

      // Update Order Status
      const { error: oError } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', id);

      if (oError) throw new Error(oError.message);

      // Create log
      const { error: logError } = await supabase
        .from('order_status_logs')
        .insert({
          id: generateUUID(),
          orderId: id,
          status,
          mensaje: mensaje || 'Actualización de estado en taller',
          userId
        });

      if (logError) throw new Error(logError.message);

      // Get full order response
      const { data: fullOrder } = await supabase
        .from('orders')
        .select(`
          *,
          cliente:customers(*),
          vehiculo:vehicles(*),
          tecnico:users(id, name),
          statusLogs:order_status_logs(*, user:users(id, name))
        `)
        .eq('id', id)
        .single();

      if (fullOrder && fullOrder.statusLogs) {
        fullOrder.statusLogs.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }

      return { data: { success: true, data: fullOrder } };
    }

    throw new Error(`Endpoint PATCH desconocido: ${path}`);
  }

  async delete(url: string, config?: any): Promise<{ data: any }> {
    return this.handleResponse(await this._delete(url, config));
  }

  // DELETE Mock Router
  async _delete(url: string, config?: any): Promise<{ data: any }> {
    await this.checkConnection();
    await delay(100);

    const parsedUrl = new URL(url, 'http://dummy-base-api.com');
    const path = parsedUrl.pathname;

    throw new Error(`Endpoint DELETE no soportado/desconocido: ${path}`);
  }
}

export const api = new ApiMockClient();
export default api;

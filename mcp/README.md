# MCP del ERP Autobody

Servidor MCP para que una IA (Claude) opere el ERP: consultar órdenes e ingresos, cotizar,
aprobar, mover estados y etapas de producción, registrar cobros, ver caja y balance.

Habla **directo con Supabase** (sin API intermedia) iniciando sesión con un **usuario del ERP**:
la IA solo puede hacer lo que permite el rol de ese usuario (RLS + funciones de la base).
Recomendado: crear un usuario dedicado (p. ej. `ia@autobody.pe`) con el rol mínimo necesario.

## Instalar
```bash
cd mcp
npm install
```

## Conectar en Claude Desktop / Claude Code
```json
{
  "mcpServers": {
    "autobody-erp": {
      "command": "node",
      "args": ["C:/Users/user/autobody-system/mcp/index.mjs"],
      "env": {
        "AUTOBODY_SUPABASE_KEY": "<clave publicable del proyecto>",
        "AUTOBODY_EMAIL": "ia@autobody.pe",
        "AUTOBODY_PASSWORD": "<contraseña>"
      }
    }
  }
}
```

## Herramientas
| Herramienta | Qué hace |
| --- | --- |
| quien_soy | Usuario y rol con el que opera |
| buscar_orden | Por O.T. o placa: estado, cliente, totales, etapas |
| ordenes_en_taller | Órdenes abiertas con días en taller y atraso |
| ingresos_del_mes | Ingreso vehicular del mes y conteo por cliente |
| cotizar | Crea proforma AB-OP-F-02 (totales calculados por la base) |
| aprobar_proforma | Aprueba y crea la orden con su O.T. |
| cambiar_estado | Estado comercial + mensaje del portal |
| mover_etapa | Producción: iniciar / terminar / rechazar |
| registrar_cobro | Cobro con su asiento contable |
| caja_del_dia | Resumen de caja/banco por moneda |
| balance_comprobacion | Balance de un año |
| guardiania_pendiente | Guardianía y pérdida total acumulada |

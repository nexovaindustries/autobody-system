# Autobody ERP — Instalación y arquitectura

## Arquitectura
- **Frontend**: React 18 + TypeScript + Tailwind + Vite, PWA. Publicado en GitHub Pages
  (rama `gh-pages`): https://nexovaindustries.github.io/autobody-system/
- **Backend único: Supabase** — proyecto `autobody-sac` (ref `fycpisrqndcphhnribzo`, sa-east-1).
  - La lógica de negocio vive en Postgres: funciones (RPC) que corren en una sola transacción.
  - Seguridad con RLS por rol: ADMIN, GERENCIA, CONTABILIDAD, VENTAS, RECEPCIONISTA, TECNICO.
  - Edge Function `usuarios` (alta y cambios de usuarios, solo ADMIN): `supabase/functions/usuarios`.
  - El backend Express + Prisma se retiró (dic-2026).

## Desarrollo local
```bash
npm install
# frontend/.env  →  VITE_SUPABASE_ANON_KEY=<clave publicable del proyecto>
#                   (opcional) VITE_SUPABASE_URL=https://fycpisrqndcphhnribzo.supabase.co
npm run dev
```

## Publicar
```bash
npm run build                    # genera frontend/dist
# copiar frontend/dist a la raíz de la rama gh-pages y hacer push
```

## Base de datos
- `supabase/migrations/` — migraciones aplicadas (ver README de esa carpeta).
- `supabase/pendiente/` — SQL que debe pegarse a mano en el SQL Editor de Supabase
  (lo que borra o quita permisos no se aplica desde el conector).

## Reglas que hace cumplir la base
- Montos en `numeric(14,2)`.
- Toda operación en una transacción (`crear_proforma`, `aprobar_proforma`, `cambiar_estado_orden`,
  `registrar_operacion`, `anular_asiento`).
- Correlativos con la tabla `contadores` y bloqueo por fila (`siguiente_correlativo`), nunca max+1.
- Nada se borra: los asientos se anulan con un asiento de reversión; todo queda en `auditoria`.
- Debe = Haber validado por la base al confirmar cada asiento.

---
Sistema desarrollado por Nexova — nexovacorp.com

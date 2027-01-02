import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './pages/AppLayout';
import LoginPage from './pages/LoginPage';
import TrackingPortal from './components/tracking/TrackingPortal';
import { Cargando, LimiteError } from './components/ui/Cargando';
import { pantallas } from './lib/pantallas';

const DashboardPage = lazy(pantallas.dashboard);
const RecepcionPage = lazy(pantallas.recepcion);
const QuotationsPage = lazy(pantallas.cotizaciones);
const OrdersPage = lazy(pantallas.ordenes);
const GuardianiaPage = lazy(pantallas.guardiania);
const PostventaPage = lazy(pantallas.postventa);
const CajaPage = lazy(pantallas.caja);
const ComprobantesPage = lazy(pantallas.comprobantes);
const ComprasPage = lazy(pantallas.compras);
const AlmacenPage = lazy(pantallas.almacen);
const ClientesPage = lazy(pantallas.clientes);
const ProveedoresPage = lazy(pantallas.proveedores);
const ContabilidadPage = lazy(pantallas.contabilidad);
const PersonalPage = lazy(pantallas.personal);
const BaremoPage = lazy(pantallas.baremo);
const ConfiguracionPage = lazy(pantallas.configuracion);
const UsersPage = lazy(pantallas.usuarios);

const S = (el: React.ReactNode) => <LimiteError><Suspense fallback={<Cargando className="p-4 md:p-6 max-w-7xl mx-auto" />}>{el}</Suspense></LimiteError>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/seguimiento" element={<TrackingPortal />} />

      <Route path="/app" element={<AppLayout />}>
        <Route index element={<Navigate to="/app/dashboard" replace />} />
        <Route path="dashboard" element={S(<DashboardPage />)} />
        <Route path="recepcion" element={S(<RecepcionPage />)} />
        <Route path="cotizaciones" element={S(<QuotationsPage />)} />
        <Route path="ordenes" element={S(<OrdersPage />)} />
        <Route path="guardiania" element={S(<GuardianiaPage />)} />
        <Route path="postventa" element={S(<PostventaPage />)} />
        <Route path="caja" element={S(<CajaPage />)} />
        <Route path="comprobantes" element={S(<ComprobantesPage />)} />
        <Route path="compras" element={S(<ComprasPage />)} />
        <Route path="almacen" element={S(<AlmacenPage />)} />
        <Route path="clientes" element={S(<ClientesPage />)} />
        <Route path="proveedores" element={S(<ProveedoresPage />)} />
        <Route path="contabilidad" element={S(<ContabilidadPage />)} />
        <Route path="personal" element={S(<PersonalPage />)} />
        <Route path="baremo" element={S(<BaremoPage />)} />
        <Route path="configuracion" element={S(<ConfiguracionPage />)} />
        <Route path="usuarios" element={S(<UsersPage />)} />
      </Route>

      <Route path="/" element={<Navigate to="/app/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/app/dashboard" replace />} />
    </Routes>
  );
}

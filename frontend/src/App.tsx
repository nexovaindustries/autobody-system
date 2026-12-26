import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './pages/AppLayout';
import LoginPage from './pages/LoginPage';
import TrackingPortal from './components/tracking/TrackingPortal';

// Cada módulo se descarga al abrirlo (la app carga rápido en la tablet)
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const RecepcionPage = lazy(() => import('./pages/RecepcionPage'));
const QuotationsPage = lazy(() => import('./pages/QuotationsPage'));
const OrdersPage = lazy(() => import('./pages/OrdersPage'));
const GuardianiaPage = lazy(() => import('./pages/GuardianiaPage'));
const PostventaPage = lazy(() => import('./pages/PostventaPage'));
const CajaPage = lazy(() => import('./pages/CajaPage'));
const ComprobantesPage = lazy(() => import('./pages/ComprobantesPage'));
const ComprasPage = lazy(() => import('./pages/ComprasPage'));
const AlmacenPage = lazy(() => import('./pages/AlmacenPage'));
const ClientesPage = lazy(() => import('./pages/ClientesPage'));
const ProveedoresPage = lazy(() => import('./pages/ProveedoresPage'));
const ContabilidadPage = lazy(() => import('./pages/ContabilidadPage'));
const PersonalPage = lazy(() => import('./pages/PersonalPage'));
const BaremoPage = lazy(() => import('./pages/BaremoPage'));
const ConfiguracionPage = lazy(() => import('./pages/ConfiguracionPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));

const Cargando = () => <div className="p-6 text-sm text-slate-500">Cargando…</div>;
const S = (el: React.ReactNode) => <Suspense fallback={<Cargando />}>{el}</Suspense>;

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

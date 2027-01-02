import { lazy } from 'react';
import './styles/catalog.css';
import { Route, Routes, Navigate } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { LoginPage } from './features/auth/LoginPage';
import { SetupPage } from './features/auth/SetupPage';
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const Ledger = lazy(() => import('./pages/CustomerLedgerPage'));
const Entries = lazy(() => import('./pages/InvoicesPage'));
const Directory = lazy(() => import('./pages/CustomersPage'));
const Reports = lazy(() => import('./pages/ReportsPage'));
const Categories = lazy(() => import('./pages/CategoriesPage'));
const Settings = lazy(() => import('./pages/SettingsPage'));
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/setup" element={<SetupPage />} />
      <Route element={<AppLayout />}>
        {(['sales', 'purchase'] as const).map((side) => {
          const prefix = side === 'sales' ? '' : '/purchase',
            units = prefix + (side === 'sales' ? '/customers' : '/suppliers');
          return (
            <Route key={side}>
              <Route path={prefix || '/'} element={<DashboardPage key={side} side={side} />} />
              <Route path={units + '/ledger'} element={<Ledger key={side} side={side} />} />
              <Route path={units} element={<Directory key={side} side={side} />} />
              <Route
                path={prefix + '/invoices'}
                element={<Entries key={side + 'i'} side={side} invoice />}
              />
              <Route
                path={prefix + '/payments'}
                element={<Entries key={side + 'p'} side={side} invoice={false} />}
              />
              <Route path={prefix + '/reports'} element={<Reports key={side} side={side} />} />
              <Route
                path={prefix + '/categories'}
                element={<Categories key={side} side={side} />}
              />
              <Route path={prefix + '/settings'} element={<Settings side={side} />} />
            </Route>
          );
        })}
        <Route path="/change-password" element={<Settings side="sales" password />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

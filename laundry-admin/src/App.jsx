import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AdminLayout from './layouts/AdminLayout';
import LoginPage from './pages/LoginPage';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordPages';
import DashboardPage from './pages/DashboardPage';
import BookingsPage from './pages/BookingsPage';
import HistoryPage from './pages/HistoryPage';
import UsersPage from './pages/UsersPage';
import TeamPage from './pages/TeamPage';
import CategoriesPage from './pages/CategoriesPage';
import CataloguePage from './pages/CataloguePage';
import OrderStatusPage from './pages/OrderStatusPage';
import DeliveryBoysPage from './pages/DeliveryBoysPage';
import WalletPackagesPage from './pages/WalletPackagesPage';
import WalletCreditsPage from './pages/WalletCreditsPage';
import SubscriptionsPage from './pages/SubscriptionsPage';
import PromoCodesPage from './pages/PromoCodesPage';
import PincodesPage from './pages/PincodesPage';
import ContentPage from './pages/ContentPage';
import PaymentGatewayPage from './pages/PaymentGatewayPage';
import SubscriptionPage from './pages/SubscriptionPage';
import GstSettingsPage from './pages/GstSettingsPage';
import PosPage from './pages/PosPage';
import LocationsPage from './pages/LocationsPage';
import SchedulePickupPage from './pages/SchedulePickupPage';
import ReceivingPage from './pages/ReceivingPage';
import GarmentBillingPage from './pages/GarmentBillingPage';
import InvoicesPage from './pages/InvoicesPage';
import InvoiceSettingsPage from './pages/InvoiceSettingsPage';
import ServicesPage from './pages/ServicesPage';
import IntegrationsPage from './pages/IntegrationsPage';
import OtpSmsPage from './pages/OtpSmsPage';
import ReportsPage from './pages/ReportsPage';
import SuperAdminLayout from './layouts/SuperAdminLayout';
import SuperLoginPage from './pages/superadmin/SuperLoginPage';
import SuperStorePage from './pages/superadmin/SuperStorePage';
import SuperReportsPage from './pages/superadmin/SuperReportsPage';
import { WebsiteArea } from './pages/superadmin/website/shared';
import { useAuth } from './hooks/useAuth';
import { can, isStoreRole } from './utils/roles';

// The website's editor is only for our own team, so a store never downloads it
const WebsitePages = lazy(() => import('./pages/superadmin/website/PagesPage'));
const WebsitePageEditor = lazy(() => import('./pages/superadmin/website/PageEditor'));
const WebsiteSettings = lazy(() => import('./pages/superadmin/website/SettingsPage'));
const WebsiteDemos = lazy(() => import('./pages/superadmin/website/DemosPage'));
const WebsiteDeletions = lazy(() => import('./pages/superadmin/website/DeletionsPage'));
const WebsiteStores = lazy(() => import('./pages/superadmin/website/StoresPage'));
const WebsiteIcons = lazy(() => import('./pages/superadmin/website/IconsPage'));
const WebsitePayments = lazy(() => import('./pages/superadmin/website/PaymentsPage'));
const WebsiteAccounts = lazy(() => import('./pages/superadmin/website/AccountsPage'));

/** Signed in to the store panel as a store user (owner, branch manager, counter or workshop staff) */
function ProtectedRoute({ children }) {
  const { token, user, logout } = useAuth();
  const storeUser = isStoreRole(user?.role);
  // A token without a store role (an old or foreign sign-in, or the user record missing) is signed out, so the login
  // page starts clean instead of every page being refused by the API
  useEffect(() => { if (token && !storeUser) logout(); }, [token, storeUser]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!token || !storeUser) return <Navigate to="/login" replace />;
  return children;
}

/**
 * Only for roles with this capability (utils/roles.js CAPS, the same rules the API enforces); anyone else goes to
 * the Orders board, which every store role can see.
 */
function RequireCap({ cap, children }) {
  const { user } = useAuth();
  if (!can(user?.role, cap)) return <Navigate to="/orders" replace />;
  return children;
}

// Shorthand for a guarded page
const guard = (cap, page) => <RequireCap cap={cap}>{page}</RequireCap>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/orders" replace />} />
        {/* Orders: the open-orders board, finished orders in History */}
        <Route path="orders" element={guard('orders.view', <BookingsPage />)} />
        <Route path="history" element={guard('orders.view', <HistoryPage />)} />
        <Route path="order-status" element={guard('orders.view', <OrderStatusPage />)} />
        {/* billing/:id is open to every store role: without the billing capability the page hides pricing, invoices and payments */}
        <Route path="billing/:id" element={guard('orders.view', <GarmentBillingPage />)} />
        <Route path="pos" element={guard('orders.create', <PosPage />)} />
        <Route path="receiving" element={guard('receiving', <ReceivingPage />)} />
        <Route path="receiving/:id" element={guard('receiving', <ReceivingPage />)} />
        <Route path="schedule-pickup" element={guard('schedulePickup', <SchedulePickupPage />)} />
        <Route path="delivery-boys" element={guard('partners.view', <DeliveryBoysPage />)} />
        <Route path="dashboard" element={guard('dashboard', <DashboardPage />)} />
        <Route path="reports" element={guard('reports', <ReportsPage />)} />
        <Route path="customers" element={guard('customers.view', <UsersPage />)} />
        <Route path="users" element={<Navigate to="/customers" replace />} />
        <Route path="team" element={guard('team', <TeamPage />)} />
        <Route path="invoices" element={guard('invoices.view', <InvoicesPage />)} />
        <Route path="invoice-settings" element={guard('invoiceSettings', <InvoiceSettingsPage />)} />
        {/* Owner only */}
        <Route path="categories" element={guard('catalogue', <CategoriesPage />)} />
        <Route path="catalogue" element={guard('catalogue', <CataloguePage />)} />
        <Route path="services" element={guard('catalogue', <ServicesPage />)} />
        <Route path="locations" element={guard('business', <LocationsPage />)} />
        <Route path="wallet-packages" element={guard('business', <WalletPackagesPage />)} />
        <Route path="wallet-credits" element={guard('business', <WalletCreditsPage />)} />
        <Route path="subscriptions" element={guard('business', <SubscriptionsPage />)} />
        <Route path="promo-codes" element={guard('business', <PromoCodesPage />)} />
        <Route path="pincodes" element={guard('business', <PincodesPage />)} />
        <Route path="gst-settings" element={guard('settings', <GstSettingsPage />)} />
        <Route path="online-payments" element={guard('settings', <PaymentGatewayPage />)} />
        <Route path="subscription" element={guard('settings', <SubscriptionPage />)} />
        <Route path="content" element={guard('settings', <ContentPage />)} />
        {/* Unknown or removed pages (Integrations and OTP & SMS moved to the Super Admin panel) */}
        <Route path="*" element={<Navigate to="/orders" replace />} />
      </Route>

      {/* Super Admin: its own sign-in and panel (the store subscription, reports, OTP & SMS, integrations) */}
      <Route path="/superadmin/login" element={<SuperLoginPage />} />
      <Route path="/superadmin" element={<SuperAdminLayout />}>
        <Route index element={<Navigate to="store" replace />} />
        <Route path="store" element={<SuperStorePage />} />
        <Route path="otp-sms" element={<OtpSmsPage />} />
        <Route path="integrations" element={<IntegrationsPage />} />
        <Route path="reports" element={<SuperReportsPage />} />
        {/* Our own website (ncleanpos.com): only on the server that keeps it */}
        <Route path="website" element={<Suspense fallback={null}><WebsiteArea /></Suspense>}>
          <Route index element={<Navigate to="pages" replace />} />
          <Route path="pages" element={<WebsitePages key="page" kind="page" />} />
          <Route path="blog" element={<WebsitePages key="post" kind="post" />} />
          <Route path="pages/:id" element={<WebsitePageEditor />} />
          <Route path="settings" element={<WebsiteSettings />} />
          <Route path="demos" element={<WebsiteDemos />} />
          <Route path="deletions" element={<WebsiteDeletions />} />
          <Route path="stores" element={<WebsiteStores />} />
          <Route path="payments" element={<WebsitePayments />} />
          <Route path="icons" element={<WebsiteIcons />} />
          <Route path="accounts" element={<WebsiteAccounts />} />
        </Route>
        <Route path="*" element={<Navigate to="/superadmin" replace />} />
      </Route>
    </Routes>
  );
}

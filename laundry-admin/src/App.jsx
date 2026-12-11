import { Routes, Route, Navigate } from 'react-router-dom';
import AdminLayout from './layouts/AdminLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import BookingsPage from './pages/BookingsPage';
import UsersPage from './pages/UsersPage';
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
import GstSettingsPage from './pages/GstSettingsPage';
import PosPage from './pages/PosPage';
import LocationsPage from './pages/LocationsPage';
import SchedulePickupPage from './pages/SchedulePickupPage';
import ReceivingPage from './pages/ReceivingPage';
import GarmentBillingPage from './pages/GarmentBillingPage';
import InvoiceSettingsPage from './pages/InvoiceSettingsPage';
import ServicesPage from './pages/ServicesPage';
import IntegrationsPage from './pages/IntegrationsPage';
import VendorLayout from './layouts/VendorLayout';
import VendorDashboardPage from './pages/vendor/VendorDashboardPage';
import VendorOrdersPage from './pages/vendor/VendorOrdersPage';
import VendorOrderDetailPage from './pages/vendor/VendorOrderDetailPage';
import VendorFinancePage from './pages/vendor/VendorFinancePage';
import VendorPromosPage from './pages/vendor/VendorPromosPage';
import VendorStoresPage from './pages/vendor/VendorStoresPage';
import VendorStaffPage from './pages/vendor/VendorStaffPage';
import VendorPosPage from './pages/vendor/VendorPosPage';
import PlatformLayout from './layouts/PlatformLayout';
import PlatformOverviewPage from './pages/platform/PlatformOverviewPage';
import PlatformVendorsPage from './pages/platform/PlatformVendorsPage';
import PlatformVendorDetailPage from './pages/platform/PlatformVendorDetailPage';
import PlatformPlansPage from './pages/platform/PlatformPlansPage';
import PlatformFinancePage from './pages/platform/PlatformFinancePage';
import PlatformOffersPage from './pages/platform/PlatformOffersPage';
import PlatformReportsPage from './pages/platform/PlatformReportsPage';
import { useAuth } from './hooks/useAuth';

function ProtectedRoute({ children }) {
  const { token } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  return children;
}

// Pages branch managers can't use (the API refuses them too)
function AdminOnly({ children }) {
  const { user } = useAuth();
  if (user?.role === 'manager') return <Navigate to="/" replace />;
  return children;
}

// The marketplace vendor portal is its own area; vendors are kept out of the admin panel.
function VendorArea({ children }) {
  const { user } = useAuth();
  if (user?.role !== 'vendor') return <Navigate to="/" replace />;
  return children;
}

// Vendors land in their own portal, not the operations panel.
function AdminArea({ children }) {
  const { user } = useAuth();
  if (user?.role === 'vendor') return <Navigate to="/vendor" replace />;
  return children;
}

// The Platform console is super_admin only. Everyone else is sent to their own area.
function SuperAdminOnly({ children }) {
  const { user } = useAuth();
  if (user?.role === 'super_admin') return children;
  if (user?.role === 'vendor') return <Navigate to="/vendor" replace />;
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/platform"
        element={
          <ProtectedRoute>
            <SuperAdminOnly>
              <PlatformLayout />
            </SuperAdminOnly>
          </ProtectedRoute>
        }
      >
        <Route index element={<PlatformOverviewPage />} />
        <Route path="vendors" element={<PlatformVendorsPage />} />
        <Route path="vendors/:id" element={<PlatformVendorDetailPage />} />
        <Route path="plans" element={<PlatformPlansPage />} />
        <Route path="finance" element={<PlatformFinancePage />} />
        <Route path="offers" element={<PlatformOffersPage />} />
        <Route path="reports" element={<PlatformReportsPage />} />
        {/* Payment gateway + OTP/SMS secrets are a platform-owner concern — super admin only. */}
        <Route path="integrations" element={<IntegrationsPage />} />
      </Route>
      <Route
        path="/vendor"
        element={
          <ProtectedRoute>
            <VendorArea>
              <VendorLayout />
            </VendorArea>
          </ProtectedRoute>
        }
      >
        <Route index element={<VendorDashboardPage />} />
        <Route path="pos" element={<VendorPosPage />} />
        <Route path="orders" element={<VendorOrdersPage />} />
        <Route path="orders/:id" element={<VendorOrderDetailPage />} />
        {/* MV-1 / MV-1b operations — reuse the admin pages, scoped to the merchant by the API-base rewrite. */}
        <Route path="order-status" element={<OrderStatusPage />} />
        <Route path="receiving" element={<ReceivingPage />} />
        <Route path="receiving/:id" element={<ReceivingPage />} />
        <Route path="delivery-boys" element={<DeliveryBoysPage />} />
        <Route path="schedule-pickup" element={<SchedulePickupPage />} />
        {/* MV-2 catalogue — reuse the admin pages, scoped per merchant. */}
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="catalogue" element={<CataloguePage />} />
        {/* MV-3 customers + wallet — reuse the admin pages; balance stays global, packages/credits per merchant. */}
        <Route path="users" element={<UsersPage />} />
        <Route path="wallet-credits" element={<WalletCreditsPage />} />
        <Route path="wallet-packages" element={<WalletPackagesPage />} />
        {/* MV-6 subscriptions — reuse the admin page, scoped per merchant. */}
        <Route path="subscriptions" element={<SubscriptionsPage />} />
        {/* MV-4 settings cluster — reuse the admin pages, scoped per merchant (legal content stays platform). */}
        <Route path="services" element={<ServicesPage />} />
        <Route path="pincodes" element={<PincodesPage />} />
        <Route path="gst-settings" element={<GstSettingsPage />} />
        <Route path="invoice-settings" element={<InvoiceSettingsPage />} />
        <Route path="content" element={<ContentPage />} />
        <Route path="finance" element={<VendorFinancePage />} />
        <Route path="promos" element={<VendorPromosPage />} />
        <Route path="stores" element={<VendorStoresPage />} />
        <Route path="staff" element={<VendorStaffPage />} />
      </Route>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AdminArea>
              <AdminLayout />
            </AdminArea>
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="orders" element={<BookingsPage />} />
        <Route path="users" element={<AdminOnly><UsersPage /></AdminOnly>} />
        <Route path="categories" element={<AdminOnly><CategoriesPage /></AdminOnly>} />
        <Route path="catalogue" element={<AdminOnly><CataloguePage /></AdminOnly>} />
        <Route path="order-status" element={<OrderStatusPage />} />
        <Route path="schedule-pickup" element={<SchedulePickupPage />} />
        <Route path="delivery-boys" element={<DeliveryBoysPage />} />
        <Route path="wallet-packages" element={<AdminOnly><WalletPackagesPage /></AdminOnly>} />
        <Route path="wallet-credits" element={<AdminOnly><WalletCreditsPage /></AdminOnly>} />
        <Route path="subscriptions" element={<AdminOnly><SubscriptionsPage /></AdminOnly>} />
        <Route path="promo-codes" element={<AdminOnly><PromoCodesPage /></AdminOnly>} />
        <Route path="pincodes" element={<AdminOnly><PincodesPage /></AdminOnly>} />
        <Route path="content" element={<AdminOnly><ContentPage /></AdminOnly>} />
        <Route path="gst-settings" element={<AdminOnly><GstSettingsPage /></AdminOnly>} />
        <Route path="pos" element={<PosPage />} />
        <Route path="locations" element={<AdminOnly><LocationsPage /></AdminOnly>} />
        <Route path="receiving" element={<ReceivingPage />} />
        <Route path="receiving/:id" element={<ReceivingPage />} />
        <Route path="billing/:id" element={<GarmentBillingPage />} />
        <Route path="invoice-settings" element={<InvoiceSettingsPage />} />
        <Route path="services" element={<AdminOnly><ServicesPage /></AdminOnly>} />
      </Route>
    </Routes>
  );
}

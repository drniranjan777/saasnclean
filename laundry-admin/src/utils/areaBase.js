import { useAuth } from '../hooks/useAuth';

/**
 * The route prefix for the panel the current user is in. Admin/manager pages live under '/',
 * the merchant (vendor) panel mirrors them under '/vendor'. Reused pages (Order Status, Receiving,
 * Schedule Pickup, …) render in both trees, so their in-app <Link>/navigate targets must carry this
 * prefix instead of a hard-coded '/orders' etc., or a vendor would be bounced to the admin tree.
 *
 * Usage: const base = useAreaBase();  <Link to={`${base}/receiving/${id}`} />
 */
export function useAreaBase() {
  const { user } = useAuth();
  return user?.role === 'vendor' ? '/vendor' : '';
}

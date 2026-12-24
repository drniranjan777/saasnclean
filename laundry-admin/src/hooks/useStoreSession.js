import { useEffect, useRef } from 'react';
import api, { noteSignOut } from '../api/axios';

const CHECK_GAP = 60 * 1000; // at most one check a minute

/**
 * Keeps the signed-in store user in step with the server. The panel works from the copy saved at sign-in
 * (admin_user: role and store decide the menus, the store chip, POS prices…), but the owner can change a person's
 * level or store on the Team page while they are signed in. On load and whenever the tab is shown again, ask
 * GET /admin/me: a changed level or store rewrites the saved copy and reloads the panel; a switched-off account or a
 * closed store is signed out by the API client (api/axios.js), and so is a sign-in that is no longer a store user.
 */
export function useStoreSession(user, logout) {
  const lastCheck = useRef(0);
  const userRef = useRef(user);
  userRef.current = user;
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    const check = async () => {
      if (Date.now() - lastCheck.current < CHECK_GAP) return;
      lastCheck.current = Date.now();
      try {
        const res = await api.get('/admin/me');
        const me = res?.data;
        const saved = userRef.current;
        // Still the same sign-in (not signed out meanwhile)?
        if (!me || !saved || me.id !== saved.id || !localStorage.getItem('admin_token')) return;
        if (me.role === saved.role && (me.location?.id || null) === (saved.location?.id || null)) return;
        localStorage.setItem('admin_user', JSON.stringify(me));
        window.location.reload();
      } catch (err) {
        // Not a store user any more (403 "no permission" on every store page): sign out. Anything else (offline, the
        // server busy) keeps the panel as it is; the next check tries again.
        if (err?.success === false && /permission/i.test(err.message || '') && localStorage.getItem('admin_token')) {
          // The login page tells them why (else it is a silent jump to an empty form)
          noteSignOut('You were signed out because your account can no longer use the store panel. Please contact the owner.');
          logoutRef.current?.();
          window.location.href = '/login';
        }
      }
    };
    check();
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [userId]);
}

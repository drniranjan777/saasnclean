import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import api, { forgetLocationId, pinLocationId, readLocationId, saveLocationId } from '../api/axios';
import { isBranchRole } from '../utils/roles';

const LocationContext = createContext(null);

/**
 * Which store the admin panel is showing. The owner picks one (or all) in the top bar; branch staff (manager,
 * counter staff, workshop staff) are fixed to their own store. The API client sends the tab's choice with every request, so pages are filtered by the backend. Each tab
 * keeps its own choice: a pick in one tab leaves the others as they are (their pages, e.g. a half-built POS bill, are
 * not reloaded), and is the store that tabs opened later start with.
 */
export function LocationProvider({ user, children }) {
  const role = user?.role || null;
  // "Bound to one store": every branch role, not only the manager. The name is kept so the pages that already
  // read isManager (store chip instead of a picker, no Store column…) treat counter and workshop staff the same way.
  const isManager = isBranchRole(role);
  const isOwner = role === 'admin';
  const [locations, setLocations] = useState([]);
  const [selectedId, setSelectedIdState] = useState(() => {
    if (isManager) return user.location?.id || null;
    // This tab's own pick (kept over a reload), else the last pick in any tab; kept for this tab from now on, so
    // a pick in another tab can't change what this one loads
    const id = readLocationId() || null;
    pinLocationId(id);
    return id;
  });
  const loads = useRef(0); // list loads started
  const shownLoad = useRef(0); // the load whose list is shown (an older answer that comes late is ignored)

  const refresh = useCallback(async () => {
    const load = ++loads.current;
    try {
      const res = await api.get('/admin/locations');
      if (load < shownLoad.current) return;
      shownLoad.current = load;
      setLocations(res.data || []);
    } catch {
      // Keep the list loaded before (if any): a failed reload must not empty the switcher or the store names
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const setSelectedId = useCallback((id) => {
    if (isManager) return;
    saveLocationId(id || null);
    setSelectedIdState(id || null);
  }, [isManager]);

  // Forget a remembered store that has since been deleted (this tab's pick, and the default for new tabs if it is it)
  useEffect(() => {
    if (isManager || !selectedId) return;
    if (locations.length && !locations.some(l => l.id === selectedId)) {
      forgetLocationId(selectedId);
      setSelectedIdState(null);
    }
  }, [locations, selectedId, isManager]);

  // A branch user's store is the one the server lists (only theirs). It wins over the copy saved at sign-in, which
  // is out of date once the owner moved them to another store (POS prices and the store chip follow it).
  useEffect(() => {
    if (!isManager) return;
    const own = locations[0]?.id;
    if (own && own !== selectedId) setSelectedIdState(own);
  }, [locations, selectedId, isManager]);

  const current = locations.find(l => l.id === selectedId) || (isManager ? (locations[0] || user.location) : null);

  return (
    <LocationContext.Provider value={{ locations, selectedId, setSelectedId, current, isManager, isOwner, role, refresh }}>
      {children}
    </LocationContext.Provider>
  );
}

export const useLocations = () => useContext(LocationContext);

import { createContext, useContext, useEffect, useState } from 'react';
import { ask } from '../../../components/AskDialog';
import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import superApi from '../../../api/superadmin';
import { apiBase, SUPER_COMPANY } from '../../../api/company';
import { errMsg } from '../../../utils/billing';

export const input = 'mt-1 w-full border rounded-lg px-3 py-2 text-sm text-gray-800 bg-white';
export const button = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50';
export const dark = `${button} bg-slate-800 text-white hover:bg-slate-700`;
export const plain = `${button} border bg-white text-gray-700 hover:bg-gray-50`;
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const pictureUrl = (path) => (String(path).startsWith('/uploads/') ? apiBase(SUPER_COMPANY).replace(/\/api\/v1\/?$/, '') + path : path);
export const fail = (err) => toast.error(errMsg(err), { duration: 6000 });

const Website = createContext(null);
export const useWebsite = () => useContext(Website);

/** Everything under Super Admin → Website. Only the server that keeps our own website has it. */
export function WebsiteArea() {
  const [info, setInfo] = useState(null);
  const load = () => superApi.get('/website').then((r) => setInfo(r.data)).catch(fail);
  useEffect(() => { load(); }, []);
  if (!info) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  if (!info.enabled) return <Navigate to="/superadmin" replace />;
  return <Website.Provider value={{ ...info, setSettings: (settings) => setInfo((i) => ({ ...i, settings })) }}><Outlet /></Website.Provider>;
}

/** Asks before unsaved changes are lost: on a reload, and on a click that opens another page of the panel */
export const useUnsaved = (dirty) => {
  const navigate = useNavigate();
  useEffect(() => {
    if (!dirty) return undefined;
    const leave = (e) => { e.preventDefault(); e.returnValue = ''; };
    const click = (e) => {
      const a = e.target.closest?.('a[href]');
      if (!a || a.target === '_blank' || a.origin !== window.location.origin || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); e.stopPropagation();
      ask({ title: 'Leave without saving?', text: 'Your changes will be lost.', action: 'Leave', cancel: 'Stay', danger: true }).then((yes) => yes && navigate(a.pathname + a.search + a.hash));
    };
    window.addEventListener('beforeunload', leave); document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', leave); document.removeEventListener('click', click, true); };
  }, [dirty, navigate]);
};

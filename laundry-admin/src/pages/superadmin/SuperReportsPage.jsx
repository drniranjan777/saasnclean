import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineChevronDown, HiOutlineGlobeAlt } from 'react-icons/hi';
import { HiOutlineBuildingStorefront } from 'react-icons/hi2';
import superApi from '../../api/superadmin';
import { errMsg } from '../../utils/billing';
import ReportsWorkspace from '../reports/ReportsWorkspace';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOCUS_WITHIN = 'focus-within:ring-2 focus-within:ring-primary/60';

/** "Store: Main Store ▾" over a real <select> (all stores, or one; inactive stores are marked) */
function StoreSelect({ value, stores, loading, onChange }) {
  const picked = stores.find(s => s.id === value);
  const name = picked ? picked.name : value && loading ? 'Loading…' : 'All stores';
  return (
    <label className={`relative flex items-center gap-2 h-10 pl-3 pr-8 rounded-lg border bg-white text-sm text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer ${value ? 'border-primary bg-primary/5' : 'border-slate-200'} ${FOCUS_WITHIN}`}>
      <HiOutlineBuildingStorefront className="w-4 h-4 text-slate-500 flex-shrink-0" aria-hidden="true" />
      <span className="text-slate-500">Store:</span>
      <span className="font-medium text-secondary truncate max-w-[11rem]">{name}</span>
      {picked && !picked.isActive && <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">Inactive</span>}
      <HiOutlineChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Store"
        className="absolute inset-0 w-full opacity-0 cursor-pointer focus:outline-none">
        <option value="">All stores</option>
        {stores.map(s => <option key={s.id} value={s.id}>{s.name}{s.isActive ? '' : ' (inactive)'}</option>)}
        {value && !picked && <option value={value}>{loading ? 'Loading…' : 'Unknown store'}</option>}
      </select>
    </label>
  );
}

/**
 * Super Admin reports: every store report for all stores or one store (?store= in the address, sent as
 * ?locationId=), plus the platform reports (subscriptions, wallet top-ups, OTP & SMS, sign-ups), which have no store.
 */
export default function SuperReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [stores, setStores] = useState([]);
  const [storesState, setStoresState] = useState('loading');

  const rawStore = searchParams.get('store') || '';
  const store = UUID.test(rawStore) ? rawStore : '';

  const setStore = useCallback((id, opts) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id) next.set('store', id); else next.delete('store');
      return next;
    }, opts);
  }, [setSearchParams]);

  useEffect(() => {
    let live = true;
    superApi.get('/locations')
      .then((res) => { if (live) { setStores(res.data?.locations || []); setStoresState('ok'); } })
      .catch((err) => { if (live) { setStoresState('error'); toast.error(errMsg(err, 'Could not load the stores')); } });
    return () => { live = false; };
  }, []);

  // A store in the address that doesn't exist (any more): back to all stores
  useEffect(() => {
    if (rawStore && (!store || (storesState === 'ok' && !stores.some(s => s.id === store)))) setStore('', { replace: true });
  }, [rawStore, store, stores, storesState, setStore]);

  const known = storesState === 'ok' && stores.some(s => s.id === store);
  const storeName = known ? stores.find(s => s.id === store).name : 'All stores';

  // Platform reports cover the whole platform: no store picker and never a locationId
  const storeControl = (def) => (def?.platform ? (
    <span className="flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-600 whitespace-nowrap">
      <HiOutlineGlobeAlt className="w-4 h-4 text-slate-500" aria-hidden="true" />All stores (platform-wide)
    </span>
  ) : (
    <StoreSelect value={store} stores={stores} loading={storesState === 'loading'} onChange={(id) => setStore(id)} />
  ));
  const extraParams = (def) => (def?.platform || !known ? {} : { locationId: store });

  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 mb-5">
        <h1 className="text-[28px] sm:text-[32px] font-extrabold text-secondary tracking-tight leading-none">Reports</h1>
        <p className="text-sm text-slate-500">Every store, one store, or the whole platform</p>
      </div>
      <ReportsWorkspace
        client={superApi}
        panel="super"
        storeLabel={storeName}
        storeControl={storeControl}
        extraParams={extraParams}
        ready={storesState !== 'loading' || !store}
      />
    </div>
  );
}

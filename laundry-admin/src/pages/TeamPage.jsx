import { country } from '../i18n';
import { ask } from '../components/AskDialog';
import { MOBILE_NEEDED, PHONE_EXAMPLE, allDigits, isMobile, phoneDigits } from '../utils/phone';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineSearch, HiOutlineUserAdd, HiPencil, HiX, HiEye, HiEyeOff, HiOutlinePlus } from 'react-icons/hi';
import { HiOutlineBuildingStorefront } from 'react-icons/hi2';
import api from '../api/axios';
import { useLocations } from '../context/LocationContext';
import { STAFF_ROLE_OPTIONS, roleLabel } from '../utils/roles';

const STAFF_ROLES = STAFF_ROLE_OPTIONS.map(o => o.value);
// Badge and avatar colours per level: navy for managers, teal for the counter, amber for the workshop
const ROLE_TONES = {
  manager: 'bg-secondary/10 text-secondary',
  counter_staff: 'bg-primary/10 text-primary-dark',
  workshop_staff: 'bg-amber-50 text-amber-700',
};
const roleOrder = (role) => { const i = STAFF_ROLES.indexOf(role); return i < 0 ? STAFF_ROLES.length : i; };
const EMPTY_FORM = { name: '', email: '', phone: '', password: '', role: 'counter_staff', locationId: '', isActive: true };
const inputClass = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary disabled:bg-slate-50';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Typed or pasted mobile → 10 digits ("+91 98765 43210" → "9876543210") */
const mobileInput = (value) => {
  if (country.code !== 'IN') return phoneDigits(value);
  let d = String(value || '').replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  else if (d.length > 10 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
};

/** "Ravi Kumar" → "RK" */
const initials = (name) => String(name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

/** The server's message for a failed request: field errors (422) first, then the message (409 "already exists"…) */
const errorText = (err, fallback) => {
  const fields = Array.isArray(err?.errors) ? err.errors.map(e => e?.message || e?.msg).filter(Boolean) : [];
  return fields.length ? fields.join('. ') : (err?.message || fallback);
};

/** When someone last signed in, in India time: "Never", "Today, 10:15 am", "Yesterday, 6:02 pm", "12 Dec 2026" */
const lastLoginText = (iso) => {
  if (!iso) return 'Never';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Never';
  const day = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const time = at.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (day(at) === day(today)) return `Today, ${time}`;
  if (day(at) === day(yesterday)) return `Yesterday, ${time}`;
  return at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
};

/** What's wrong with the form (the server checks the same), or '' */
const formProblem = (f) => {
  const name = f.name.trim();
  if (name.length < 2 || name.length > 100) return 'Enter a name (2 to 100 characters)';
  if (!EMAIL_RE.test(f.email.trim())) return 'Enter a valid email; it is their login';
  if (!isMobile(f.phone)) return MOBILE_NEEDED;
  if (!f.id && !f.password) return 'Set a password for the new account';
  if (f.password && f.password.length < 8) return 'The password needs at least 8 characters';
  if (!STAFF_ROLES.includes(f.role)) return 'Choose what this person does';
  if (!f.locationId) return 'Choose the store they work at';
  return '';
};

/**
 * Team (owner only): the store staff accounts of every store — Branch Managers, Counter Staff and Workshop Staff —
 * grouped by store. The owner adds people, changes their role or store, resets a password and switches an account
 * off. The store filter is the top bar's store pick (the API scopes the list by it); role and search stay in the
 * address, so they survive the page reloading for a new store.
 */
export default function TeamPage() {
  const { locations, selectedId, setSelectedId } = useLocations();
  const [params, setParams] = useSearchParams();
  const roleFilter = STAFF_ROLES.includes(params.get('role')) ? params.get('role') : '';
  const query = params.get('q') || '';
  const [rows, setRows] = useState(null); // null: loading
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // the add / edit dialog's fields ({ id? ... })
  const [busyIds, setBusyIds] = useState(() => new Set());
  const loads = useRef(0);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    const seq = ++loads.current; // only the newest answer is shown
    try {
      const res = await api.get('/admin/staff', { params: selectedId ? { locationId: selectedId } : {} });
      if (seq !== loads.current) return;
      const list = Array.isArray(res.data) ? res.data : (res.data?.staff || []);
      setRows(list);
      setError('');
    } catch (err) {
      if (seq !== loads.current) return;
      setError(errorText(err, 'Could not load the team'));
      setRows(prev => prev || []);
    }
  }, [selectedId]);

  useEffect(() => { load(); }, [load]);

  const activeStores = useMemo(() => locations.filter(l => l.isActive), [locations]);
  const storeName = (id) => locations.find(l => l.id === id)?.name || '';

  // Role and search narrow the list here (the counts on the role chips are for the whole store pick)
  const counts = useMemo(() => {
    const c = { all: 0 };
    (rows || []).forEach((r) => { c.all += 1; c[r.role] = (c[r.role] || 0) + 1; });
    return c;
  }, [rows]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = allDigits(q);
    return (rows || []).filter((r) => {
      if (roleFilter && r.role !== roleFilter) return false;
      if (!q) return true;
      return [r.name, r.email].some(v => String(v || '').toLowerCase().includes(q))
        || (digits.length >= 3 && String(r.phone || '').includes(digits));
    });
  }, [rows, roleFilter, query]);

  // One section per store (by name), managers first, then counter and workshop staff. With no role or search
  // filter, stores without staff are listed too, so the owner sees which still need people.
  const groups = useMemo(() => {
    const byStore = new Map();
    shown.forEach((r) => {
      const key = r.location?.id || r.locationId || 'none';
      if (!byStore.has(key)) byStore.set(key, []);
      byStore.get(key).push(r);
    });
    byStore.forEach(list => list.sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || String(a.name).localeCompare(String(b.name))));
    const stores = (selectedId ? locations.filter(l => l.id === selectedId) : locations)
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const out = [];
    const showEmpty = !roleFilter && !query.trim() && rows !== null && !error;
    stores.forEach((l) => {
      const staff = byStore.get(l.id) || [];
      byStore.delete(l.id);
      if (staff.length || showEmpty) out.push({ key: l.id, store: l, staff });
    });
    // Staff of a store missing from the list (not loaded yet, or none)
    byStore.forEach((staff, key) => out.push({ key, store: staff[0].location || { id: key, name: key === 'none' ? 'No store' : 'Store' }, staff }));
    return out;
  }, [shown, locations, selectedId, roleFilter, query, rows, error]);

  // The new account's store: the one asked for, else the top bar's pick, but only an active store (the dialog
  // offers only those, and the API refuses the others)
  const openNew = (locationId) => {
    const offered = (id) => !!id && activeStores.some(l => l.id === id);
    setForm({ ...EMPTY_FORM, locationId: [locationId, selectedId].find(offered) || activeStores[0]?.id || '' });
  };
  const openEdit = (r) => setForm({
    id: r.id,
    name: r.name || '',
    email: r.email || '',
    phone: mobileInput(r.phone),
    password: '',
    role: r.role,
    locationId: r.location?.id || r.locationId || '',
    isActive: r.isActive !== false,
    original: r,
  });

  const setBusy = (id, on) => setBusyIds((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const toggleActive = async (r) => {
    if (r.isActive && !await ask({ title: `Switch off ${r.name}'s account?`, text: 'They can\'t sign in until you switch it on again.', action: 'Switch off', danger: true })) return;
    setBusy(r.id, true);
    try {
      const res = await api.put(`/admin/staff/${r.id}`, { isActive: !r.isActive });
      const updated = res.data && typeof res.data === 'object' ? res.data : null;
      setRows(prev => (prev || []).map(x => (x.id === r.id ? { ...x, ...(updated || {}), isActive: updated?.isActive ?? !r.isActive } : x)));
      toast.success(r.isActive ? `${r.name} switched off` : `${r.name} can sign in again`);
    } catch (err) {
      toast.error(errorText(err, 'Could not change the account'));
    } finally {
      setBusy(r.id, false);
    }
  };

  const afterSave = (saved, isNew) => {
    setForm(null);
    const where = storeName(saved?.location?.id || saved?.locationId);
    toast.success(isNew ? `Added ${saved?.name || 'the account'}${where ? ` at ${where}` : ''}` : 'Saved');
    load();
  };

  const filtersOn = !!(roleFilter || query);

  return (
    <div className="max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
        <div>
          <h2 className="text-2xl font-bold text-secondary">Team</h2>
          <p className="text-sm text-slate-500">Who can sign in to the store panel, at which store, and what they can do there.</p>
        </div>
        <button
          type="button"
          onClick={() => openNew()}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold shadow-sm hover:bg-primary-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
        >
          <HiOutlineUserAdd className="w-5 h-5" aria-hidden="true" />Add staff
        </button>
      </div>

      {/* Filters: store (the top bar's pick), level, search */}
      {/* Wraps instead of squeezing: at ~1024 px the three don't fit on one line, and a shrunken store label let the
          fixed-width select slide under the chips */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-4 mb-4 flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-3">
        <label className="flex items-center gap-2 min-w-0 lg:flex-none">
          <HiOutlineBuildingStorefront className="w-5 h-5 text-slate-500 flex-shrink-0" aria-hidden="true" />
          <span className="sr-only">Store</span>
          <select
            value={selectedId || ''}
            onChange={(e) => setSelectedId(e.target.value || null)}
            title="Also changes the store picked in the top bar"
            className="min-w-0 flex-1 lg:flex-none lg:w-52 px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <option value="">All stores</option>
            {locations.map(l => <option key={l.id} value={l.id}>{l.name}{l.isActive ? '' : ' (inactive)'}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {[{ value: '', label: 'Everyone', count: counts.all }, ...STAFF_ROLE_OPTIONS.map(o => ({ value: o.value, label: o.label, count: counts[o.value] || 0 }))].map((o) => {
            const on = roleFilter === o.value;
            return (
              <button
                key={o.value || 'all'}
                type="button"
                aria-pressed={on}
                onClick={() => setParam('role', o.value)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${on ? 'bg-secondary text-white border-secondary' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >
                {o.label}
                <span className={`min-w-[1.25rem] px-1.5 rounded-full text-[11px] font-semibold ${on ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>{rows === null ? '·' : o.count}</span>
              </button>
            );
          })}
        </div>
        <label className="relative lg:ml-auto lg:w-64">
          <span className="sr-only">Search staff</span>
          <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="Name, email or mobile"
            className={`${inputClass} pl-9`}
          />
        </label>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={load} className="px-3 py-1 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-medium hover:bg-red-100">Try again</button>
        </div>
      )}

      {rows === null ? (
        <p className="text-center text-slate-400 py-12">Loading…</p>
      ) : groups.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-6 py-12 text-center">
          <p className="font-semibold text-secondary">{filtersOn ? 'Nobody matches' : 'No staff yet'}</p>
          <p className="text-sm text-slate-500 mt-1">
            {filtersOn ? 'Try another name or level.' : 'Add a branch manager, counter staff or workshop staff for each store.'}
          </p>
          {filtersOn && (
            <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} className="mt-3 text-sm text-secondary font-medium hover:underline">Clear filters</button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(({ key, store, staff }) => (
            <section key={key} aria-labelledby={`store-${key}`} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-100">
                <HiOutlineBuildingStorefront className="w-5 h-5 text-slate-500 flex-shrink-0" aria-hidden="true" />
                <h3 id={`store-${key}`} className="font-semibold text-secondary truncate">{store.name}</h3>
                {store.isActive === false && <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[11px] font-semibold">Inactive store</span>}
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold">{staff.length}</span>
                {store.id && store.id !== 'none' && store.isActive !== false && (
                  <button
                    type="button"
                    onClick={() => openNew(store.id)}
                    className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-secondary hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    aria-label={`Add staff at ${store.name}`}
                  >
                    <HiOutlinePlus className="w-4 h-4" aria-hidden="true" />Add
                  </button>
                )}
              </div>
              {staff.length === 0 ? (
                <p className="px-4 py-4 text-sm text-slate-400">No staff at this store yet. The owner can still run it.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {staff.map(r => (
                    <StaffRow key={r.id} r={r} busy={busyIds.has(r.id)} onEdit={() => openEdit(r)} onToggle={() => toggleActive(r)} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {form && (
        <StaffDialog
          form={form}
          setForm={setForm}
          stores={form.id ? locations.filter(l => l.isActive || l.id === form.locationId) : activeStores}
          onClose={() => setForm(null)}
          onSaved={afterSave}
        />
      )}
    </div>
  );
}

/**
 * One person: avatar, name, level, contact, store, last sign-in, the on/off switch and Edit. On phones the name gets
 * the first line; the level and the controls wrap under it, then the last sign-in.
 */
function StaffRow({ r, busy, onEdit, onToggle }) {
  const tone = ROLE_TONES[r.role] || 'bg-slate-100 text-slate-600';
  const active = r.isActive !== false;
  return (
    <li className={`flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-2 px-4 py-3 ${active ? '' : 'bg-slate-50/60'}`}>
      <span aria-hidden="true" className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${tone} ${active ? '' : 'opacity-60'}`}>{initials(r.name)}</span>
      <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] md:basis-auto">
        <p className={`font-semibold truncate ${active ? 'text-slate-800' : 'text-slate-500'}`}>
          {r.name || '—'}
          {!active && <span className="ml-2 align-middle px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-semibold">Switched off</span>}
        </p>
        <p className="text-xs text-slate-500 truncate">
          {[r.email, r.phone].filter(Boolean).join(' · ') || '—'}
          <span className="lg:hidden">{r.location?.name ? ` · ${r.location.name}` : ''}</span>
        </p>
      </div>
      <span className={`ml-[3.25rem] md:ml-0 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${tone}`}>{roleLabel(r.role)}</span>
      <span className="hidden lg:block w-36 text-xs text-slate-500 truncate" title="Store">{r.location?.name || '—'}</span>
      <span className="w-full md:w-40 text-xs text-slate-500 md:text-right order-last md:order-none pl-[3.25rem] md:pl-0">
        <span className="md:hidden">Last sign-in: </span>
        <span title={r.lastLoginAt ? new Date(r.lastLoginAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : undefined}>{lastLoginText(r.lastLoginAt)}</span>
      </span>
      <div className="flex items-center gap-1 ml-auto md:ml-0">
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label={`${r.name || 'This person'} can sign in`}
          title={active ? 'Can sign in (click to switch off)' : 'Switched off (click to allow sign-in)'}
          disabled={busy}
          onClick={onToggle}
          className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 disabled:opacity-50 ${active ? 'bg-primary' : 'bg-slate-300'}`}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${active ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${r.name || 'staff member'}`}
          title="Edit"
          className="p-2 rounded-lg text-slate-400 hover:text-secondary hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <HiPencil className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** Add or edit one account. The server's message (409 email / phone taken, 422 invalid) shows in the dialog. */
function StaffDialog({ form, setForm, stores, onClose, onSaved }) {
  // React's ids look like ":r3:"; colons are valid in an id but break tools that look it up as a CSS selector, so the
  // dialog's name (aria-labelledby) uses a plain one
  const uid = `staff${useId().replace(/[^\w-]/g, '')}`;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const firstRef = useRef(null);
  const problemRef = useRef(null);
  const isNew = !form.id;
  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }));

  // Focus the first field; Escape closes (not while saving); focus goes back where it was
  useEffect(() => {
    const before = document.activeElement;
    firstRef.current?.focus();
    return () => { if (before && typeof before.focus === 'function') before.focus(); };
  }, []);
  // A problem shows under the fields: bring it into view (the dialog body scrolls on small screens)
  useEffect(() => { if (problem) problemRef.current?.scrollIntoView({ block: 'nearest' }); }, [problem]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const save = async (e) => {
    e.preventDefault();
    // The store must be one the Store list offers (what the field shows), not a value it can't display
    const bad = formProblem(form) || (stores.some(l => l.id === form.locationId) ? '' : 'Choose the store they work at');
    if (bad) { setProblem(bad); return; }
    setProblem('');
    setSaving(true);
    const body = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone,
      role: form.role,
      locationId: form.locationId,
    };
    if (form.password) body.password = form.password;
    if (!isNew) body.isActive = form.isActive;
    try {
      const res = isNew ? await api.post('/admin/staff', body) : await api.put(`/admin/staff/${form.id}`, body);
      onSaved(res?.data && typeof res.data === 'object' ? res.data : { ...body, id: form.id }, isNew);
    } catch (err) {
      setProblem(errorText(err, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => { if (!saving) onClose(); }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        noValidate
        className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[92vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 id={`${uid}-title`} className="text-lg font-bold text-secondary">{isNew ? 'Add staff' : `Edit ${form.original?.name || 'staff'}`}</h3>
            <p className="text-xs text-slate-500 mt-0.5">They sign in on the store panel login with this email and password.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50" aria-label="Close">
            <HiX className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block sm:col-span-2">
              <span className="block text-xs font-medium text-slate-600 mb-1">Name *</span>
              <input ref={firstRef} value={form.name} onChange={set('name')} maxLength={100} autoComplete="off" className={inputClass} />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1">Email (login) *</span>
              <input type="email" value={form.email} onChange={set('email')} autoComplete="off" className={inputClass} />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 mb-1">Mobile *</span>
              <input
                value={form.phone}
                inputMode="numeric"
                autoComplete="off"
                placeholder={country.code === 'IN' ? '10-digit mobile' : PHONE_EXAMPLE}
                onChange={(e) => setForm(f => ({ ...f, phone: mobileInput(e.target.value) }))}
                className={inputClass}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="block text-xs font-medium text-slate-600 mb-1">{isNew ? 'Password *' : 'New password'}</span>
              <span className="relative block">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={set('password')}
                  autoComplete="new-password"
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(s => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <HiEyeOff className="w-4 h-4" aria-hidden="true" /> : <HiEye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </span>
              <span className="block text-[11px] text-slate-400 mt-1">{isNew ? 'At least 8 characters. Share it with them in person.' : 'Leave blank to keep the current password (at least 8 characters if you change it).'}</span>
            </label>
          </div>

          <fieldset>
            <legend className="block text-xs font-medium text-slate-600 mb-1.5">What they do *</legend>
            <div className="grid gap-2">
              {STAFF_ROLE_OPTIONS.map((o) => {
                const on = form.role === o.value;
                return (
                  <label key={o.value} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${on ? 'border-primary bg-primary/5' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <input
                      type="radio"
                      name={`${uid}-role`}
                      value={o.value}
                      checked={on}
                      onChange={() => setForm(f => ({ ...f, role: o.value }))}
                      className="mt-1 accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-800">{o.label}</span>
                      <span className="block text-xs text-slate-500">{o.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <label className="block">
            <span className="block text-xs font-medium text-slate-600 mb-1">Store *</span>
            <select value={form.locationId} onChange={set('locationId')} className={`${inputClass} bg-white`}>
              <option value="">Choose a store…</option>
              {stores.map(l => <option key={l.id} value={l.id}>{l.name}{l.isActive ? '' : ' (inactive)'}</option>)}
            </select>
          </label>

          {!isNew && (
            <div className="flex items-start gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={form.isActive}
                aria-labelledby={`${uid}-active`}
                onClick={() => setForm(f => ({ ...f, isActive: !f.isActive }))}
                className={`relative mt-0.5 inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 ${form.isActive ? 'bg-primary' : 'bg-slate-300'}`}
              >
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${form.isActive ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </button>
              <span id={`${uid}-active`}>
                <span className="block text-sm font-medium text-slate-800">{form.isActive ? 'Can sign in' : 'Switched off'}</span>
                <span className="block text-xs text-slate-500">Switched off: they can't sign in; their past actions stay in the order history.</span>
              </span>
            </div>
          )}

          {problem && <p ref={problemRef} role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">{problem}</p>}
        </div>

        <div className="px-5 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 border border-slate-300 rounded-xl text-sm text-slate-600 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary-dark disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2">
            {saving ? 'Saving…' : isNew ? 'Add staff' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

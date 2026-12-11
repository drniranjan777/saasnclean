import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { vendorApi } from '../../api/vendor';
import { formatDateTime } from '../../utils/orderStatus';
import { errMsg } from '../../utils/billing';
import { HiOutlineIdentification, HiOutlinePlus, HiOutlinePencil, HiOutlineX } from 'react-icons/hi';

const inputCls = 'w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40';

function ManagerEditorModal({ manager, stores, onClose, onSaved }) {
  const editing = !!manager;
  const [form, setForm] = useState(() => ({
    name: manager?.name || '', email: manager?.email || '', phone: manager?.phone || '',
    password: '', storeId: manager?.locationId || (stores[0]?.id || ''), isActive: manager?.isActive !== false,
  }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || !form.phone.trim()) { toast.error('Name, email and phone are required'); return; }
    if (!editing) {
      if (!form.storeId) { toast.error('Choose a store'); return; }
      if (form.password.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    } else if (form.password && form.password.length < 8) {
      toast.error('Password must be at least 8 characters'); return;
    }
    setSaving(true);
    try {
      if (editing) {
        const body = { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), isActive: form.isActive };
        if (form.storeId && form.storeId !== manager.locationId) body.locationId = form.storeId;
        if (form.password) body.password = form.password;
        await vendorApi.updateStaff(manager.id, body);
        toast.success('Manager updated');
      } else {
        await vendorApi.createManager(form.storeId, { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), password: form.password });
        toast.success('Manager created');
      }
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, 'Could not save the manager'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="font-semibold text-gray-800">{editing ? `Edit ${manager.name}` : 'Add manager'}</h3>
          <button onClick={onClose}><HiOutlineX className="w-5 h-5 text-gray-400" /></button>
        </div>
        <form onSubmit={save} className="p-5 space-y-3">
          <label className="block">
            <span className="block text-xs text-gray-500 mb-1">{editing ? 'Store' : 'Store'}</span>
            <select value={form.storeId} onChange={set('storeId')} className={inputCls}>
              {!editing && stores.length === 0 && <option value="">No stores</option>}
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="block"><span className="block text-xs text-gray-500 mb-1">Name</span><input value={form.name} onChange={set('name')} className={inputCls} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="block text-xs text-gray-500 mb-1">Email</span><input type="email" value={form.email} onChange={set('email')} className={inputCls} /></label>
            <label className="block"><span className="block text-xs text-gray-500 mb-1">Phone</span><input value={form.phone} onChange={set('phone')} className={inputCls} /></label>
          </div>
          <label className="block">
            <span className="block text-xs text-gray-500 mb-1">{editing ? 'New password (leave blank to keep)' : 'Password (min 8)'}</span>
            <input type="password" value={form.password} onChange={set('password')} className={inputCls} autoComplete="new-password" />
          </label>
          {editing && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} className="w-4 h-4" />
              Active
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary-dark disabled:opacity-50">
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function VendorStaffPage() {
  const [staff, setStaff] = useState([]);
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | 'new' | manager

  const load = useCallback(async () => {
    setLoading(true);
    const [s, st] = await Promise.all([
      vendorApi.staff().then((r) => (Array.isArray(r.data) ? r.data : [])).catch(() => []),
      vendorApi.stores().then((r) => (Array.isArray(r.data) ? r.data : [])).catch(() => []),
    ]);
    setStaff(s);
    setStores(st);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const storeName = (id) => stores.find((s) => s.id === id)?.name || '—';

  if (loading) return <div className="py-20 text-center text-gray-400">Loading…</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-800">Staff</h2>
        <button onClick={() => setModal('new')} disabled={stores.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50">
          <HiOutlinePlus className="w-4 h-4" /> Add manager
        </button>
      </div>
      <p className="text-sm text-gray-500 mb-4">Branch managers across your stores.</p>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        {staff.length === 0 ? (
          <div className="py-16 text-center text-gray-500">No managers yet. Add one to let them run a store.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Name</th>
                  <th className="text-left px-4 py-3 font-medium">Store</th>
                  <th className="text-left px-4 py-3 font-medium">Contact</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-left px-4 py-3 font-medium">Last login</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {staff.map((m) => (
                  <tr key={m.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <HiOutlineIdentification className="w-4 h-4 text-primary" />
                        </div>
                        <span className="font-medium text-gray-800">{m.name || '—'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{storeName(m.locationId)}</td>
                    <td className="px-4 py-3 text-gray-500">
                      <div>{m.phone || '—'}</div>
                      {m.email && <div className="text-xs text-gray-400">{m.email}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${m.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {m.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500">{m.lastLoginAt ? formatDateTime(m.lastLoginAt) : 'Never'}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setModal(m)} className="inline-flex items-center gap-1 text-primary text-xs font-medium hover:underline">
                        <HiOutlinePencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <ManagerEditorModal
          manager={modal === 'new' ? null : modal}
          stores={stores}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
    </div>
  );
}

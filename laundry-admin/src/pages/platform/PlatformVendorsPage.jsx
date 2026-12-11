import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlinePlus, HiOutlineSearch, HiOutlineOfficeBuilding, HiOutlineClipboardCopy, HiOutlineChevronRight } from 'react-icons/hi';
import { platformApi, vendorStatusBadge } from '../../api/platform';
import { errMsg } from '../../utils/billing';

const STATUS_FILTERS = ['all', 'active', 'pending', 'suspended'];

export default function PlatformVendorsPage() {
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const navigate = useNavigate();

  const load = () => {
    setLoading(true);
    platformApi.listVendors()
      .then(setVendors)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return vendors.filter((v) =>
      (status === 'all' || v.status === status) &&
      (!needle || v.name.toLowerCase().includes(needle) || (v.code || '').toLowerCase().includes(needle)));
  }, [vendors, q, status]);

  return (
    <div className="max-w-6xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">Vendors</h1>
          <p className="text-sm text-gray-500">Onboard, review and manage every vendor on the platform.</p>
        </div>
        <button onClick={() => setShowCreate(true)}
          className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800">
          <HiOutlinePlus className="w-4 h-4" />Add vendor
        </button>
      </div>

      <div className="flex items-center gap-3 mt-4 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <HiOutlineSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or code"
            className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
        </div>
        <div className="flex gap-1">
          {STATUS_FILTERS.map((s) => (
            <button key={s} onClick={() => setStatus(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${status === s ? 'bg-indigo-500/15 text-indigo-700' : 'text-gray-500 hover:bg-gray-100'}`}>
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 bg-white rounded-xl shadow-sm overflow-hidden">
        {loading ? <p className="p-6 text-sm text-gray-400">Loading…</p> : filtered.length === 0 ? (
          <p className="p-6 text-sm text-gray-400">No vendors match.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wider text-gray-400">
              <tr>
                <th className="px-4 py-2.5">Vendor</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Stores</th>
                <th className="px-4 py-2.5 text-right">Orders</th>
                <th className="px-4 py-2.5 text-right">Staff</th>
                <th className="px-4 py-2.5 text-right">Commission</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((v) => (
                <tr key={v.id} onClick={() => navigate(`/platform/vendors/${v.id}`)}
                  className="hover:bg-slate-50 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
                        <HiOutlineOfficeBuilding className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="font-medium text-slate-800">{v.name}</p>
                        <p className="text-xs text-gray-400">{v.code}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${vendorStatusBadge(v.status)}`}>{v.status}</span></td>
                  <td className="px-4 py-3 text-right">{v.counts?.stores ?? 0}</td>
                  <td className="px-4 py-3 text-right">{v.counts?.orders ?? 0}</td>
                  <td className="px-4 py-3 text-right">{v.counts?.staff ?? 0}</td>
                  <td className="px-4 py-3 text-right">{v.commissionPercent != null ? `${v.commissionPercent}%` : '—'}</td>
                  <td className="px-4 py-3 text-right text-gray-300"><HiOutlineChevronRight className="w-4 h-4 inline" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCreate && <CreateVendorModal onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load(); }} />}
    </div>
  );
}

function CreateVendorModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', code: '', commissionPercent: '', ownerName: '', ownerEmail: '', ownerPhone: '' });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null); // { owner, tempPassword, inviteSent }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.code || !form.ownerName || !form.ownerEmail || !form.ownerPhone) {
      toast.error('Fill vendor name, code and all owner fields');
      return;
    }
    setSaving(true);
    try {
      const data = await platformApi.createVendor({
        ...form,
        code: form.code.toUpperCase(),
        commissionPercent: form.commissionPercent === '' ? null : Number(form.commissionPercent),
      });
      setResult({ owner: data.owner, tempPassword: data.tempPassword, inviteSent: data.inviteSent });
      toast.success('Vendor created');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const copyPw = () => { navigator.clipboard?.writeText(result.tempPassword); toast.success('Copied'); };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
        {result ? (
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Vendor onboarded</h2>
            <p className="text-sm text-gray-500 mt-1">Share these sign-in details with the vendor owner. The password is shown once.</p>
            <div className="mt-4 bg-slate-50 rounded-lg p-4 text-sm space-y-1">
              <p><span className="text-gray-400">Email:</span> <strong>{result.owner.email}</strong></p>
              <div className="flex items-center gap-2">
                <span className="text-gray-400">Temp password:</span>
                <code className="px-2 py-0.5 bg-white border rounded font-mono">{result.tempPassword}</code>
                <button onClick={copyPw} className="text-indigo-600 hover:text-indigo-800"><HiOutlineClipboardCopy className="w-4 h-4" /></button>
              </div>
              <p className="text-xs text-gray-400 pt-1">{result.inviteSent ? 'An invite email was sent.' : 'Email is not configured — relay the password manually.'}</p>
            </div>
            <div className="flex justify-end mt-5">
              <button onClick={onCreated} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800">Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit}>
            <h2 className="text-lg font-semibold text-slate-800">Add vendor</h2>
            <p className="text-sm text-gray-500 mt-1">Creates the vendor and its owner login, then emails an invite.</p>
            <div className="grid grid-cols-2 gap-3 mt-4">
              <Field label="Vendor name" value={form.name} onChange={set('name')} />
              <Field label="Code (A–Z, 0–9)" value={form.code} onChange={set('code')} placeholder="ACME" />
              <Field label="Commission % (optional)" value={form.commissionPercent} onChange={set('commissionPercent')} type="number" />
              <div />
              <div className="col-span-2 border-t pt-3 mt-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">Owner login</div>
              <Field label="Owner name" value={form.ownerName} onChange={set('ownerName')} />
              <Field label="Owner phone" value={form.ownerPhone} onChange={set('ownerPhone')} />
              <div className="col-span-2"><Field label="Owner email" value={form.ownerEmail} onChange={set('ownerEmail')} type="email" /></div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50">
                {saving ? 'Creating…' : 'Create vendor'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', placeholder }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      <input type={type} value={value} onChange={onChange} placeholder={placeholder}
        className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
    </label>
  );
}

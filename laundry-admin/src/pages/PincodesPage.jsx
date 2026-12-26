import { country } from '../i18n';
import { ask } from '../components/AskDialog';
import RegionSelect, { regionName } from '../components/RegionSelect';
import { useState, useEffect } from 'react';
import api from '../api/axios';
import toast from 'react-hot-toast';
import { HiPlus, HiPencil, HiTrash, HiX } from 'react-icons/hi';
import { useLocations } from '../context/LocationContext';

// Without pincodes (the UAE) an area is its name and its emirate, kept as the pincode and the city
const AREAS = Boolean(country.regions);
const SAY = AREAS ? {
  needed: 'Enter the area and choose its emirate', store: 'Choose the store that serves this area', added: 'Area added', updated: 'Area updated', deleted: 'Area deleted',
  add: 'Add area', edit: 'Edit area', addNew: 'Add a new serviceable area', note: 'Online orders picked up in this area go to this store and use its prices.', update: 'Update area', save: 'Save area',
} : {
  needed: 'Pincode and city are required', store: 'Choose the store that serves this pincode', added: 'Pincode added', updated: 'Pincode updated', deleted: 'Pincode deleted',
  add: 'Add Pincode', edit: 'Edit Pincode', addNew: 'Add New Serviceable Pincode', note: 'Online orders picked up in this pincode go to this store and use its prices.', update: 'Update Pincode', save: 'Save Pincode',
};

export default function PincodesPage() {
  const { locations, selectedId } = useLocations();
  const storeName = (id) => locations.find(l => l.id === id)?.name;
  const [areas, setAreas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({ pincode: '', city: '', state: '', area: '', deliveryDays: '2', minimumOrder: '99', locationId: selectedId || '' });

  useEffect(() => { fetchAreas(); }, []);

  const fetchAreas = async () => {
    setLoading(true);
    try {
      // The admin list carries each pincode's store (the public list doesn't) and includes inactive pincodes
      const res = await api.get('/admin/pincodes');
      setAreas(res.data || []);
    } catch (err) {
      toast.error('Failed to fetch areas');
    } finally {
      setLoading(false);
    }
  };

  // With a store picked: its pincodes, plus any not yet assigned to a store so they can be assigned
  const shown = selectedId ? areas.filter(a => a.locationId === selectedId || !a.locationId) : areas;

  const resetForm = () => {
    setForm({ pincode: '', city: '', state: '', area: '', deliveryDays: '2', minimumOrder: '99', locationId: selectedId || '' });
    setEditId(null);
    setShowForm(false);
  };

  const handleSave = async () => {
    if (!form.pincode || !form.city) { toast.error(SAY.needed); return; }
    if (!AREAS && form.pincode.length !== 6) { toast.error('Pincode must be 6 digits'); return; }
    if (!form.locationId) { toast.error(SAY.store); return; }
    try {
      const payload = { ...form, deliveryDays: parseInt(form.deliveryDays) || 2, minimumOrder: parseFloat(form.minimumOrder) || 99 };
      if (editId) {
        await api.put(`/admin/pincodes/${editId}`, payload);
        toast.success(SAY.updated);
      } else {
        await api.post('/admin/pincodes', payload);
        toast.success(SAY.added);
      }
      resetForm();
      fetchAreas();
    } catch (err) {
      toast.error(err.message || 'Failed to save');
    }
  };

  const handleEdit = (a) => {
    setForm({ pincode: a.pincode, city: a.city, state: a.state || '', area: a.area || '', deliveryDays: a.deliveryDays?.toString() || '2', minimumOrder: a.minimumOrder?.toString() || '99', locationId: a.locationId || '' });
    setEditId(a.id);
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    if (!await ask({ title: 'Delete this serviceable area?', text: 'This can\'t be undone.', action: 'Delete', danger: 'delete' })) return;
    try {
      await api.delete(`/admin/pincodes/${id}`);
      toast.success(SAY.deleted);
      fetchAreas();
    } catch (err) {
      toast.error(err.message || 'Failed to delete');
    }
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Serviceable Areas</h2>
        <button onClick={() => { resetForm(); setShowForm(!showForm); }} className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark">
          {showForm ? <HiX className="w-4 h-4" /> : <HiPlus className="w-4 h-4" />}
          {showForm ? 'Cancel' : SAY.add}
        </button>
      </div>

      {showForm && (
        <div className="bg-white rounded-xl shadow-sm p-5 mb-6">
          <h3 className="font-semibold mb-4">{editId ? SAY.edit : SAY.addNew}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {AREAS ? (
              <>
                <input placeholder="Area, like Al Barsha" aria-label="Area" value={form.pincode} maxLength={60} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
                <RegionSelect value={form.city} onChange={(city) => setForm({ ...form, city, state: city })} className="px-3 py-2 border rounded-lg text-sm" />
              </>
            ) : (
              <>
            <input placeholder="Pincode (6 digits)" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} disabled={!!editId} className="px-3 py-2 border rounded-lg text-sm disabled:bg-gray-100" maxLength={6} />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Area Name" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
              </>
            )}
            <input placeholder="Delivery Days" type="number" value={form.deliveryDays} onChange={(e) => setForm({ ...form, deliveryDays: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Min Order (₹)" type="number" value={form.minimumOrder} onChange={(e) => setForm({ ...form, minimumOrder: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })} className="px-3 py-2 border rounded-lg text-sm bg-white" aria-label="Served by store">
              <option value="">Served by store… *</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.name}{l.isActive ? '' : ' (inactive)'}</option>)}
            </select>
          </div>
          <p className="mt-2 text-xs text-gray-500">{SAY.note}</p>
          <button onClick={handleSave} className="mt-4 px-4 py-2 bg-secondary text-white rounded-lg text-sm hover:bg-secondary-dark">
            {editId ? SAY.update : SAY.save}
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 uppercase text-xs">
              <tr>
                {!AREAS && <th className="px-4 py-3 text-left">Pincode</th>}
                <th className="px-4 py-3 text-left">Area</th>
                <th className="px-4 py-3 text-left">Store</th>
                <th className="px-4 py-3 text-left hidden md:table-cell">{AREAS ? 'Emirate' : 'City'}</th>
                {!AREAS && <th className="px-4 py-3 text-left hidden lg:table-cell">State</th>}
                <th className="px-4 py-3 text-left hidden md:table-cell">Delivery</th>
                <th className="px-4 py-3 text-left hidden lg:table-cell">Min Order</th>
                <th className="px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">Loading...</td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">No areas found</td></tr>
              ) : (
                shown.map((a) => (
                  <tr key={a.id} className="hover:bg-gray-50">
                    <td className={`px-4 py-3 font-medium ${AREAS ? '' : 'font-mono'}`}>
                      {a.pincode}
                      {a.isActive === false && <span className="ml-2 font-sans text-xs font-normal text-gray-400">Inactive</span>}
                    </td>
                    {!AREAS && <td className="px-4 py-3">{a.area || '—'}</td>}
                    <td className="px-4 py-3">{storeName(a.locationId) || <span className="text-orange-500 text-xs">Not assigned</span>}</td>
                    <td className="px-4 py-3 hidden md:table-cell">{AREAS ? regionName(a.city) : a.city}</td>
                    {!AREAS && <td className="px-4 py-3 hidden lg:table-cell">{a.state || '—'}</td>}
                    <td className="px-4 py-3 hidden md:table-cell">{a.deliveryDays} days</td>
                    <td className="px-4 py-3 hidden lg:table-cell">₹{a.minimumOrder}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button onClick={() => handleEdit(a)} className="p-1 text-gray-400 hover:text-blue-500"><HiPencil className="w-4 h-4" /></button>
                        <button onClick={() => handleDelete(a.id)} className="p-1 text-gray-400 hover:text-red-500"><HiTrash className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

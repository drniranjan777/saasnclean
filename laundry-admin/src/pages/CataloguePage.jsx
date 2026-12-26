import { country, named } from '../i18n';
import { ask } from '../components/AskDialog';
import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import toast from 'react-hot-toast';
import { HiPlus, HiPencil, HiTrash, HiX, HiSearch } from 'react-icons/hi';
import ClothIconPicker from '../components/ClothIconPicker';
import IconPicture from '../components/IconPicture';
import { clothIcon, iconKeyForName, itemIcon } from '../components/clothIcons';

const EMPTY_FORM = {
  categoryId: '', subCategoryId: '', name: '', nameAr: '', brand: '', price: '', originalPrice: '',
  discountPercent: '', colors: '', sizes: '', icon: '', imageUrl: '', isAddOn: false, isLimitedOffer: false, perKg: false,
};

export default function CataloguePage() {
  const [items, setItems] = useState([]);
  const [byService, setByService] = useState(false); // this store has items priced per service: a new one can be too
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterSubCat, setFilterSubCat] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Item form
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => { fetchCategories(); }, []);

  // POS links here as /catalogue?new=1&name=…&categoryId=… to save a custom item for next time
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setForm({ ...EMPTY_FORM, name: searchParams.get('name') || '', categoryId: searchParams.get('categoryId') || '' });
    setEditId(null);
    setShowForm(true);
    setSearchParams({}, { replace: true });
  }, []);
  useEffect(() => { // known only once the items are there, when the form may be open already
    if (byService && !editId) setForm((f) => ({ ...f, servicePricesOnly: true }));
  }, [byService]);
  // Services → Prices links here to rename an item
  useEffect(() => {
    const id = searchParams.get('edit');
    if (!id) return;
    setSearchParams({}, { replace: true });
    api.get(`/categories/items/${id}`).then((res) => handleEdit(res.data)).catch((err) => toast.error(err.message || 'Failed'));
  }, []);
  useEffect(() => { fetchItems(); }, [page, filterCat, filterSubCat]);

  const fetchCategories = async () => {
    try {
      const res = await api.get('/categories');
      setCategories(res.data || []);
    } catch (err) { /* ignore */ }
  };

  const fetchItems = async () => {
    setLoading(true);
    try {
      const params = { page, limit: 15 };
      if (filterSubCat) params.subCategoryId = filterSubCat;
      if (search) params.search = search;
      const res = await api.get(`/categories/${filterCat || 'all'}/items`, { params });
      const list = res.data?.items || [];
      setItems(list);
      setTotalPages(res.data?.totalPages || 1);
      if (list.some((i) => i.servicePricesOnly)) setByService(true);
    } catch (err) {
      setItems([]);
      // A store server from before "all" lists one category at a time
      if (!filterCat) await api.get('/categories').then((r) => { if (r.data?.length) setFilterCat(r.data[0].id); }).catch(() => {});
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = () => { setPage(1); fetchItems(); };

  // Get subcategories for filter and form
  const filterSubOptions = categories.find(c => c.id === filterCat)?.subCategories || [];
  const formSubOptions = categories.find(c => c.id === form.categoryId)?.subCategories || [];

  // Icon shown when the item has none of its own: guessed from the name, else the category's
  const formCategoryIcon = categories.find(c => c.id === form.categoryId)?.icon;
  const autoIconEntry = clothIcon(iconKeyForName(form.name)) || clothIcon(formCategoryIcon);
  const categoryOf = (item) => categories.find(c => c.id === item.categoryId);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditId(null);
    setShowForm(false);
  };

  const openNew = () => { setForm({ ...EMPTY_FORM, categoryId: filterCat, servicePricesOnly: byService }); setShowForm(true); };

  const handleSave = async () => {
    if (!form.categoryId || !form.name) { toast.error('Choose a category and enter a name'); return; }
    if (!form.price && !form.servicePricesOnly) { toast.error('Enter a price'); return; }
    try {
      const payload = {
        categoryId: form.categoryId,
        subCategoryId: form.subCategoryId || null,
        name: form.name,
        ...(country.arabic && { nameAr: form.nameAr || '' }),
        brand: form.brand || null,
        price: form.servicePricesOnly ? 0 : parseFloat(form.price),
        originalPrice: form.originalPrice ? parseFloat(form.originalPrice) : null,
        discountPercent: parseInt(form.discountPercent) || 0,
        colors: form.colors ? form.colors.split(',').map(c => c.trim()).filter(Boolean) : null,
        sizes: form.sizes ? form.sizes.split(',').map(s => s.trim()).filter(Boolean) : null,
        icon: form.icon || null,
        imageUrl: form.imageUrl || null,
        isAddOn: form.isAddOn,
        isLimitedOffer: form.isLimitedOffer,
        perKg: Boolean(form.perKg),
      };
      if (editId) {
        await api.put(`/admin/items/${editId}`, payload);
        toast.success('Item updated');
      } else {
        await api.post('/admin/items', { ...payload, servicePricesOnly: Boolean(form.servicePricesOnly) });
        toast.success(form.servicePricesOnly ? 'Item created. Now set its prices in Services.' : 'Item created');
      }
      resetForm();
      fetchItems();
    } catch (err) { toast.error(err.message || 'Failed to save'); }
  };

  const handleEdit = (item) => {
    setForm({
      categoryId: item.categoryId || item.category_id || filterCat || '',
      subCategoryId: item.subCategoryId || item.sub_category_id || '',
      name: item.name, nameAr: item.nameAr || '', servicePricesOnly: Boolean(item.servicePricesOnly), brand: item.brand || '', price: item.price,
      originalPrice: item.originalPrice || '', discountPercent: item.discountPercent || '',
      colors: item.colors ? item.colors.join(', ') : '',
      sizes: item.sizes ? item.sizes.join(', ') : '',
      icon: item.icon || '',
      imageUrl: item.imageUrl || '',
      isAddOn: item.isAddOn || false, isLimitedOffer: item.isLimitedOffer || false, perKg: item.perKg === true,
    });
    setEditId(item.id);
    setShowForm(true);
  };

  const handleDelete = async ({ id, name }) => {
    if (!await ask({ title: `Delete ${named(name)}?`, text: 'It can no longer be added to a bill. Old orders keep it.', action: 'Delete', danger: 'delete' })) return;
    try { await api.delete(`/admin/items/${id}`); toast.success('Item deleted'); fetchItems(); }
    catch (err) { toast.error(err.message || 'Failed'); }
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Catalogue</h2>
        <button onClick={() => { resetForm(); if (!showForm) openNew(); }} className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark">
          {showForm ? <HiX className="w-4 h-4" /> : <HiPlus className="w-4 h-4" />}
          {showForm ? 'Cancel' : 'Add Item'}
        </button>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <div className="bg-white rounded-xl shadow-sm p-5 mb-6 border-l-4 border-primary">
          <h3 className="font-semibold mb-4">{editId ? 'Edit Item' : 'New Catalogue Item'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value, subCategoryId: '' })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">Select Category *</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={form.subCategoryId} onChange={(e) => setForm({ ...form, subCategoryId: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">Select Sub-category (optional)</option>
              {formSubOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input placeholder="Item Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            {country.arabic && <input dir="rtl" placeholder="Name in Arabic" aria-label="Name in Arabic" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />}
            <input placeholder="Brand (optional)" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            {form.servicePricesOnly ? <p className="px-3 py-2 text-sm text-gray-500">Its prices are set in <Link to="/services" className="text-primary font-semibold hover:underline">Services</Link></p> : <input placeholder={form.perKg ? 'Price per kg (₹) *' : 'Price (₹) *'} type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />}
            <input placeholder="Original Price (₹)" type="number" value={form.originalPrice} onChange={(e) => setForm({ ...form, originalPrice: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Discount %" type="number" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Colors (comma separated)" value={form.colors} onChange={(e) => setForm({ ...form, colors: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Sizes (comma separated)" value={form.sizes} onChange={(e) => setForm({ ...form, sizes: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            {byService && !editId && <label className="flex items-center gap-2 px-3 py-2">
              <input type="checkbox" checked={Boolean(form.servicePricesOnly)} onChange={(e) => setForm({ ...form, servicePricesOnly: e.target.checked })} className="rounded" />
              <span className="text-sm">A price for each service</span>
            </label>}
            <label className="flex items-start gap-2 px-3 py-2">
              <input type="checkbox" checked={form.perKg} onChange={(e) => setForm({ ...form, perKg: e.target.checked })} className="rounded mt-0.5" />
              <span className="text-sm">Price is per kg<span className="block text-xs text-gray-500">The bill asks for the weight, like 1.2 or 2.5 kg. Customers don't see it in their app.</span></span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2">
              <input type="checkbox" checked={form.isAddOn} onChange={(e) => setForm({ ...form, isAddOn: e.target.checked })} className="rounded" />
              <span className="text-sm">Add-On</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2">
              <input type="checkbox" checked={form.isLimitedOffer} onChange={(e) => setForm({ ...form, isLimitedOffer: e.target.checked })} className="rounded" />
              <span className="text-sm">Limited Offer</span>
            </label>
            <ClothIconPicker
              className="sm:col-span-2 lg:col-span-3 pt-3 border-t"
              value={form.icon}
              image={form.imageUrl}
              onChange={(icon, imageUrl) => setForm((f) => ({ ...f, icon, imageUrl }))}
              autoIcon={itemIcon({ name: form.name, categoryIcon: formCategoryIcon })}
              autoLabel={`Automatic: ${autoIconEntry ? autoIconEntry.label : 'hanger'}`}
              emptyLabel="Auto (from name)"
            />
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} className="px-4 py-2 bg-secondary text-white rounded-lg text-sm">{editId ? 'Update' : 'Save'} Item</button>
            <button onClick={resetForm} className="px-4 py-2 border rounded-lg text-sm text-gray-600">Cancel</button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <select value={filterCat} onChange={(e) => { setFilterCat(e.target.value); setFilterSubCat(''); setPage(1); }} className="px-3 py-2 border rounded-lg text-sm">
          <option value="">All Categories</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterSubCat} onChange={(e) => { setFilterSubCat(e.target.value); setPage(1); }} className="px-3 py-2 border rounded-lg text-sm">
          <option value="">All Sub-categories</option>
          {filterSubOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="flex gap-2 flex-1">
          <input placeholder="Search items..." value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} className="flex-1 px-3 py-2 border rounded-lg text-sm" />
          <button onClick={handleSearch} className="px-3 py-2 bg-gray-100 rounded-lg hover:bg-gray-200"><HiSearch className="w-4 h-4" /></button>
        </div>
      </div>

      {/* Items Table */}
      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 uppercase text-xs">
              <tr>
                <th className="px-4 py-3 text-left">Name</th>
                <th className="px-4 py-3 text-left hidden md:table-cell">Brand</th>
                <th className="px-4 py-3 text-left">Price</th>
                <th className="px-4 py-3 text-left hidden md:table-cell">Discount</th>
                <th className="px-4 py-3 text-left hidden lg:table-cell">Sub-category</th>
                <th className="px-4 py-3 text-left hidden lg:table-cell">Colors / Sizes</th>
                <th className="px-4 py-3 text-left">Tags</th>
                <th className="px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">Loading...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">{categories.length ? 'No items found. Select a category or add items.' : <>Add a category first, then its items. <Link to="/categories" className="text-primary font-semibold hover:underline">Add your first category</Link></>}</td></tr>
              ) : (
                items.map((item) => {
                  const Icon = itemIcon({ icon: item.icon, name: item.name, categoryIcon: categoryOf(item)?.icon });
                  return (
                  <tr key={item.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">
                      <div className="flex items-center gap-2.5">
                        <IconPicture image={item.imageUrl} Icon={Icon} box="w-8 h-8 rounded-lg" glyph="w-5 h-5" />
                        <span>{named(item.name)}{!filterCat && <span className="block text-xs font-normal text-gray-400">{categoryOf(item)?.name}</span>}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell text-gray-500">{item.brand || '—'}</td>
                    <td className="px-4 py-3">
                      {item.servicePricesOnly ? <span className="text-xs text-gray-500">By service</span> : <span className="font-medium">₹{item.price}</span>}
                      {item.perKg && <span className="text-xs text-gray-500"> per kg</span>}
                      {item.originalPrice && <span className="ml-1 line-through text-gray-400 text-xs">₹{item.originalPrice}</span>}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      {item.discountPercent > 0 ? <span className="text-green-600 font-medium">{item.discountPercent}%</span> : '—'}
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-xs">{item.subCategory?.name || '—'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell text-xs text-gray-500">
                      {item.colors ? item.colors.join(', ') : '—'} / {item.sizes ? item.sizes.join(', ') : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1 flex-wrap">
                        {item.isAddOn && <span className="px-1.5 py-0.5 bg-orange-50 text-orange-500 rounded text-xs">Add-On</span>}
                        {item.isLimitedOffer && <span className="px-1.5 py-0.5 bg-red-50 text-red-500 rounded text-xs">Limited</span>}
                        {!item.isAddOn && !item.isLimitedOffer && <span className="text-gray-300 text-xs">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button onClick={() => handleEdit(item)} title="Edit" className="p-1 text-gray-400 hover:text-blue-500"><HiPencil className="w-4 h-4" /></button>
                        <button onClick={() => handleDelete(item)} className="p-1 text-gray-400 hover:text-red-500"><HiTrash className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="px-3 py-1 text-sm border rounded disabled:opacity-50">Previous</button>
          <span className="text-sm text-gray-500">Page {page} of {totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="px-3 py-1 text-sm border rounded disabled:opacity-50">Next</button>
        </div>
      </div>
    </div>
  );
}

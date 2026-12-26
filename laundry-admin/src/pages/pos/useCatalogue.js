import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';

// One page holds a whole category: the list is sorted by an order number many items share, so paging could repeat or
// skip some (pages past the first are still read, and repeats dropped)
const PAGE = 1000;
const MAX_PAGES = 5;

const EMPTY = { storeId: null, categories: [], items: [], config: null, services: [], error: null };

/** Every active item of a category at the store's price (items the store doesn't offer are left out by the API) */
async function loadItems(category, storeId) {
  const rows = [];
  for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
    // eslint-disable-next-line no-await-in-loop
    const res = await api.get(`/categories/${category.id}/items`, { params: { limit: PAGE, page, locationId: storeId } });
    rows.push(...(res.data?.items || []));
    pages = Number(res.data?.totalPages) || 1;
  }
  return rows.map((i) => {
    const subCategoryId = i.subCategoryId || i.subCategory?.id || null;
    return {
      id: i.id,
      name: i.name,
      nameAr: i.nameAr || null,
      servicePricesOnly: Boolean(i.servicePricesOnly), // its price depends on the service: it has none of its own
      perKg: i.perKg === true, // its price is for 1 kg: the weight is asked for
      price: Number(i.price) || 0,
      icon: i.icon || null,
      imageUrl: i.imageUrl || null,
      categoryId: category.id,
      categoryIcon: category.icon || null,
      categoryName: category.name,
      subCategoryId,
      subCategory: i.subCategory?.name || (category.subCategories || []).find(s => s.id === subCategoryId)?.name || null,
    };
  });
}

/** Billing settings without /admin/pos/config: the active services (no prices of their own) and the GST settings */
async function loadFallback() {
  const [services, gst] = await Promise.all([
    api.get('/admin/services').then(r => r.data || []).catch(() => []),
    api.get('/admin/gst').then(r => r.data || null).catch(() => null),
  ]);
  return {
    fallback: true, // some of it is missing: the server still works the bill out when it is saved
    location: null,
    gst: { enabled: Boolean(gst?.isEnabled), rate: Number(gst?.gstRate) || 0, type: gst?.gstType === 'inclusive' ? 'inclusive' : 'exclusive' },
    gstUnknown: !gst,
    roundOff: false,
    tag: null,
    services: services.filter(s => s.isActive !== false).map(s => ({ id: s.id, name: s.name, code: s.code, icon: s.icon, isDefault: Boolean(s.isDefault), prices: {} })),
  };
}

const slugOf = (name) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  || `category-${Date.now().toString(36)}`; // a name with no Latin letters (Hindi, Telugu…) still needs a slug

const words = (text) => String(text || '').toLowerCase().split(/[\s/(),&+-]+/).filter(Boolean);
const squash = (text) => words(text).join(''); // "T-Shirt" and "tshirt" are the same word at the counter

/**
 * Items whose name matches what was typed, best match first (Enter adds the first one, so "shirt" must find Shirt
 * before T-shirt): the name itself, names that start with it, a word that starts with it, then anywhere in the name,
 * word initials ("dc" finds Door Curtain) and "shirt man" (the name plus its sub-category).
 */
export function findItems(items, query) {
  const q = squash(query);
  if (!q) return items;
  const typed = words(query);
  const rankOf = (item, shown) => {
    const name = squash(shown);
    const nameWords = words(shown);
    if (name === q) return 0;
    if (name === `${q}s` || `${name}s` === q) return 0.5; // Shirt / Shirts
    if (name.startsWith(q)) return 1;
    if (nameWords.some(w => w.startsWith(q))) return 2;
    if (name.includes(q) || typed.every(t => name.includes(t))) return 3;
    if (nameWords.map(w => w[0]).join('').startsWith(q)) return 4;
    const sub = squash(item.subCategory);
    if (sub && typed.some(t => name.includes(t)) && typed.every(t => name.includes(t) || sub.startsWith(t))) return 5;
    return -1;
  };
  // By either name, whatever the panel's language
  const rank = (item) => {
    const ranks = [item.name, item.nameAr].filter(Boolean).map(n => rankOf(item, n)).filter(r => r >= 0);
    return ranks.length ? Math.min(...ranks) : -1;
  };
  return items.map((item, at) => ({ item, at, rank: rank(item) }))
    .filter(r => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(r => r.item);
}

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The shape of the standard tag, whatever the brand and store (a tag of another store is looked up too)
const ANY_TAG = /^[A-Z0-9]+(?:-[A-Z0-9]+)+-\d{3,}-\d{3,}$/;

/**
 * The garment tag in what was scanned or typed, or null when it isn't one. tag: config.tag (the store's own format),
 * location: config.location. "#1048-02", as the bill shows tags, becomes the full number printed on the label.
 */
export function tagFromScan(text, { tag, location } = {}) {
  const code = String(text || '').trim().toUpperCase();
  if (code.length < 5 || code.length > 48) return null;
  const format = (tag?.format || '{BRAND}-{BRANCH}-{ORDER}-{SEQ}').toUpperCase();
  const parts = { '{BRAND}': '[A-Z0-9]+', '{BRANCH}': '[A-Z0-9_-]+', '{ORDER}': '\\d{3,}', '{SEQ}': '\\d{3,}' };
  const own = new RegExp(`^${format.split(/(\{[A-Z]+\})/).map(p => parts[p] || escapeRe(p)).join('')}$`);
  if (ANY_TAG.test(code) || own.test(code)) return code;
  const short = /^#?(\d{3,})-(\d{1,3})$/.exec(code);
  if (!short || !tag) return null;
  return format
    .replace('{BRAND}', tag.brand || 'NCL')
    .replace('{BRANCH}', location?.code || 'NA')
    .replace('{ORDER}', short[1])
    .replace('{SEQ}', short[2].padStart(3, '0'))
    .slice(0, 48).toUpperCase();
}

const loadConfig = (storeId) => api.get('/admin/pos/config', { params: { locationId: storeId } }).then(r => r.data || null);

/**
 * What the billing screen sells at a store: categories, items at the store's prices, the services with their own item
 * prices, and the signed-in user's favourites.
 * loading: only while there is nothing to show yet (reload() keeps what is on screen). error: a plain message when
 * something could not be loaded; whatever did load is still there.
 */
export function useCatalogue(storeId) {
  const [data, setData] = useState(EMPTY);
  const [favourites, setFavourites] = useState(() => new Set());
  const dataRef = useRef(data);
  dataRef.current = data;
  const latest = useRef(0); // the newest load; older answers (another store, a slow reload) are ignored

  const reload = useCallback(async () => {
    const load = ++latest.current;
    if (!storeId) { setData(EMPTY); return; }
    const problems = [];
    // A failed reload keeps what the screen already had for this store
    const shown = () => (dataRef.current.storeId === storeId ? dataRef.current : null);
    const [list, config] = await Promise.all([
      api.get('/categories').then(async (res) => {
        const categories = res.data || [];
        const perCategory = await Promise.all(categories.map(c => loadItems(c, storeId).catch(() => null)));
        const missing = categories.filter((c, i) => !perCategory[i]);
        if (missing.length) problems.push(`Items of ${missing.length === 1 ? missing[0].name : `${missing.length} categories`} could not be loaded.`);
        const seen = new Set();
        const items = categories
          .flatMap((c, i) => perCategory[i] || (shown()?.items || []).filter(x => x.categoryId === c.id))
          .filter(i => !seen.has(i.id) && seen.add(i.id));
        return { categories, items };
      }).catch(() => null),
      // Without it nothing can be billed, so it is asked for twice
      loadConfig(storeId).catch(() => loadConfig(storeId)).catch(() => null),
    ]);
    const known = shown()?.config;
    const settings = config || (known && !known.fallback ? known : await loadFallback());
    if (load !== latest.current) return;
    const old = shown();
    if (!list) problems.push(old?.items.length ? 'The items could not be refreshed.' : 'The items could not be loaded.');
    if (!config && !settings.fallback) problems.push('Service prices could not be refreshed.');
    else if (!config && (list || old?.items.length)) problems.push(`Service prices ${settings.gstUnknown ? 'and GST settings ' : ''}could not be loaded, so store prices are shown${settings.gstUnknown ? ' without GST' : ''}. They are needed before a bill can be paid.`);
    setData({
      storeId,
      categories: list?.categories || old?.categories || [],
      items: list?.items || old?.items || [],
      config: settings,
      services: settings.services || [],
      error: problems.join(' ') || null,
    });
  }, [storeId]);

  useEffect(() => {
    reload();
    return () => { latest.current += 1; };
  }, [reload]);

  useEffect(() => {
    let gone = false;
    // Favourites only sort the screen, so a failure here is quiet
    api.get('/cart/favorites')
      .then((res) => { if (!gone) setFavourites(new Set((res.data || []).map(f => f.itemId))); })
      .catch(() => {});
    return () => { gone = true; };
  }, []);

  const favouritesRef = useRef(favourites);
  favouritesRef.current = favourites;
  const saving = useRef(new Set()); // stars being saved: a double click must not send both calls at once
  const toggleFavourite = useCallback(async (itemId) => {
    if (!itemId || saving.current.has(itemId)) return;
    const on = !favouritesRef.current.has(itemId);
    const set = (value) => setFavourites((was) => {
      const next = new Set(was);
      if (value) next.add(itemId); else next.delete(itemId);
      return next;
    });
    saving.current.add(itemId);
    set(on); // shown at once, taken back if it could not be saved
    try {
      if (on) await api.post('/cart/favorites', { itemId });
      else await api.delete(`/cart/favorites/${itemId}`);
    } catch (err) {
      // "Not in favourites": it was already removed on another screen, which is what was asked for
      if (on || !/not in favorites/i.test(err?.message || '')) {
        set(!on);
        toast.error('Could not save the favourite. Try again.');
      }
    } finally {
      saving.current.delete(itemId);
    }
  }, []);

  const ready = Boolean(storeId) && data.storeId === storeId;
  // Between two stores nothing of the old one may be billed
  const { categories, items, config, services, error } = ready ? data : EMPTY;

  const itemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);

  /** Price of an item (or its id) for a service: the service's own price, else the store's. null: not offered, or not set yet. */
  const priceFor = useCallback((item, serviceId) => {
    const it = item && typeof item === 'object' ? item : itemById.get(item);
    if (!it) return null;
    const own = services.find(s => s.id === serviceId)?.prices?.[it.id];
    if (own) return own.isAvailable === false ? null : Number(own.price);
    return it.servicePricesOnly ? null : Number(it.price);
  }, [itemById, services]);

  /** The store sells this item with this service, but nobody has set the price yet: it can't be billed */
  const priceNotSet = useCallback((item, serviceId) => {
    const own = services.find(s => s.id === serviceId)?.prices?.[item.id];
    return own ? Boolean(own.notSet) : Boolean(item.servicePricesOnly);
  }, [services]);

  /** Owner only: adds a category and returns it. Throws an error with a message to show. */
  const addCategory = useCallback(async ({ name, icon, imageUrl }) => {
    const label = String(name || '').trim().replace(/\s+/g, ' ');
    if (!label) throw new Error('Enter a name for the category.');
    if (categories.some(c => c.name.trim().toLowerCase() === label.toLowerCase())) throw new Error(`There is already a category called “${label}”.`);
    let created;
    try {
      created = (await api.post('/admin/categories', { name: label, slug: slugOf(label), icon: icon || null, imageUrl: imageUrl || null })).data;
    } catch (err) {
      if (/already a category|slug already exists/i.test(err?.message || '')) throw new Error('A category with this name already exists. It may be switched off: see Categories in the More menu.');
      throw new Error(err?.message || 'The category could not be added. Try again.');
    }
    const category = { ...created, subCategories: created.subCategories || [] };
    const order = (c) => Number(c.sortOrder) || 0;
    // Where the server will list it from now on, so the tabs don't jump on the next load
    setData(was => ({ ...was, categories: [...was.categories, category].sort((a, b) => order(a) - order(b)) }));
    return category;
  }, [categories]);

  return {
    loading: Boolean(storeId) && !ready,
    error, reload, categories, items, config, services, priceFor, priceNotSet, favourites, toggleFavourite, itemById, addCategory,
  };
}

export default useCatalogue;

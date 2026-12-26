import { countOf as pieces, isArabic, named } from '../../i18n';
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  TbAlertTriangle, TbChevronLeft, TbChevronRight, TbHanger, TbIroning2, TbKeyboard, TbNeedleThread,
  TbPlus, TbSearch, TbStack2, TbStar, TbStarFilled, TbWashMachine, TbX,
} from 'react-icons/tb';
import { BsUpcScan } from 'react-icons/bs';
import { clothIcon } from '../../components/clothIcons';
import ItemTile from './ItemTile';
import AddCategoryDialog from './AddCategoryDialog';
import { findItems, tagFromScan } from './useCatalogue';

const ALL = 'all';
const FAVOURITES = 'favourites';
const CUSTOM = 'custom';
const EMPTY_FORM = { name: '', price: '', quantity: '1' };
const MAX_PRICE = 100000; // the server's limit for one garment
const MAX_QUANTITY = 50;
// A scanner types a character every few ms; nobody types three in a row this fast
const SCAN_GAP_MS = 35;

const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const field = 'h-10 px-3 rounded-lg border border-[#D9E1EC] bg-white text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/30';
// 5 tiles in a row beside the bill, 4 below 1536px and 3 below 1280px. Text sizes are those of the Orders page.
const GRID = 'grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[1840px]:grid-cols-6 gap-2.5';

const isTyping = (el) => Boolean(el) && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

// The fold and dry-clean words win over wash and iron: "Wash & Fold" is a stack, "Wash & Iron" a washing machine
const SERVICE_ICONS = [
  [/dry[\s_-]?clean/i, TbHanger],
  [/fold/i, TbStack2],
  [/wash|laundry/i, TbWashMachine],
  [/iron|press|steam/i, TbIroning2],
  [/stitch|alter|tailor|darn|repair/i, TbNeedleThread],
];
/** A service's icon from its name and code, then its icon key (free text on the Services page) */
const serviceIcon = (s) => SERVICE_ICONS.find(([re]) => re.test(s.name || '') || re.test(s.code || ''))?.[1]
  || clothIcon(s.icon)?.Icon
  || SERVICE_ICONS.find(([re]) => re.test(s.icon || ''))?.[1]
  || TbWashMachine;

/** Same garment under two spellings ("Shirt" / "Shirts", "T-shirt" / "T-Shirt") */
const nameKey = (name) => String(name || '').toLowerCase().replace(/[\s-]+/g, '').replace(/s$/, '');

/**
 * A row that scrolls sideways when it doesn't fit, with arrows for the mouse at the ends that have more (the keyboard
 * moves through the row itself). It keeps the child marked data-active in view.
 */
function Scroller({ children, active, className = '', innerClass = '', ...inner }) {
  const ref = useRef(null);
  const [more, setMore] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const at = Math.abs(el.scrollLeft); // below zero when the page runs right to left
    const start = at > 4;
    const end = at + el.clientWidth < el.scrollWidth - 4;
    setMore(was => (was.start === start && was.end === end ? was : { start, end }));
  }, []);

  // After every render: what is in the row may have changed (setMore keeps its value when nothing did)
  useEffect(measure);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [measure]);

  // Not scrollIntoView: that would also scroll the page on phones
  useEffect(() => {
    const el = ref.current;
    const child = el?.querySelector('[data-active="true"]');
    if (!child) return;
    const box = el.getBoundingClientRect();
    const at = child.getBoundingClientRect();
    if (at.left >= box.left + 24 && at.right <= box.right - 24) return;
    el.scrollTo({ left: el.scrollLeft + at.left - box.left - (box.width - at.width) / 2, behavior: 'smooth' });
  }, [active]);

  const arrow = (side) => more[side] && (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onClick={() => ref.current?.scrollBy({ left: (side === 'start' ? -0.7 : 0.7) * (isArabic ? -1 : 1) * ref.current.clientWidth, behavior: 'smooth' })}
      className={`absolute inset-y-0 z-10 w-9 flex items-center text-slate-600 hover:text-primary ${side === 'start'
        ? 'left-0 justify-start bg-gradient-to-r rtl:bg-gradient-to-l from-white via-white/90 to-transparent'
        : 'right-0 justify-end bg-gradient-to-l rtl:bg-gradient-to-r from-white via-white/90 to-transparent'}`}
    >
      {side === 'start' ? <TbChevronLeft className="w-5 h-5 rtl:-scale-x-100" /> : <TbChevronRight className="w-5 h-5 rtl:-scale-x-100" />}
    </button>
  );

  return (
    <div className={`relative min-w-0 ${className}`}>
      <div ref={ref} onScroll={measure} className={`flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${innerClass}`} {...inner}>{children}</div>
      {arrow('start')}
      {arrow('end')}
    </div>
  );
}

/** The shop's active services: equal cards up to 4, a sideways scroller for more */
function ServiceCards({ services, activeId, onChange }) {
  if (!services.length) return null;
  const many = services.length > 4;
  const cards = services.map((s) => {
    const Icon = serviceIcon(s);
    const on = s.id === activeId;
    return (
      <button
        key={s.id}
        type="button"
        aria-pressed={on}
        data-active={on}
        title={named(s.name)}
        onClick={() => onChange(s.id)}
        className={`min-w-0 h-16 sm:h-11 px-1.5 sm:px-3 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border font-semibold text-[13px] sm:text-sm leading-tight transition-colors ${focusRing} ${
          many ? 'flex-[0_0_44%] sm:flex-[0_0_calc((100%-40px)/4.3)]' : ''
        } ${on ? 'bg-secondary border-secondary text-white' : 'bg-white border-[#D9E1EC] text-slate-900 hover:border-primary/60 hover:bg-slate-50'}`}
      >
        <Icon className="w-6 h-6 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 max-w-full line-clamp-2 text-center sm:text-left break-words">{named(s.name)}</span>
      </button>
    );
  });
  // p-0.5 / -m-0.5: room for the focus ring, which the scroller would cut off
  if (many) return <Scroller active={activeId} className="-m-0.5" innerClass="gap-2.5 p-0.5" role="group" aria-label="Service">{cards}</Scroller>;
  const cols = { 1: 'grid-cols-2', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4' }[services.length];
  return <div role="group" aria-label="Service" className={`grid gap-2.5 ${cols}`}>{cards}</div>;
}

/** A garment that isn't in the catalogue: name, price and how many, for this bill only */
function CustomForm({ form, setForm, onSubmit, onCancel, catalogueLink, onOpenCatalogue }) {
  const [error, setError] = useState('');
  const nameRef = useRef(null);
  const priceRef = useRef(null);
  // With a name already there (from the search), the price is the next thing to type
  useEffect(() => { (form.name ? priceRef : nameRef).current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (key) => (e) => { setForm({ ...form, [key]: e.target.value }); setError(''); };
  const submit = (e) => {
    e.preventDefault();
    const name = form.name.trim().replace(/\s+/g, ' ');
    const price = Math.round(Number(form.price) * 100) / 100;
    const quantity = Number(form.quantity || 1);
    if (!name) { setError('Enter a name for the garment.'); nameRef.current?.focus(); return; }
    if (!(price > 0) || price > MAX_PRICE) { setError(`Enter a price from ₹0.01 to ₹${MAX_PRICE.toLocaleString('en-IN')}.`); priceRef.current?.focus(); return; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) { setError(`Enter how many, from 1 to ${MAX_QUANTITY}.`); return; }
    onSubmit({ name, price, quantity });
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Custom item"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
      className="p-3 rounded-xl border border-primary/40 bg-[#F1FBF8]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input ref={nameRef} aria-label="Item name" placeholder="Item name" maxLength={120} autoComplete="off" value={form.name} onChange={change('name')} className={`${field} flex-1 min-w-[9rem]`} />
        <input ref={priceRef} aria-label="Price in rupees" placeholder="Price ₹" type="number" inputMode="decimal" min="0" step="0.01" value={form.price} onChange={change('price')} className={`${field} w-24`} />
        <input aria-label="Quantity" placeholder="Qty" type="number" inputMode="numeric" min="1" max={MAX_QUANTITY} value={form.quantity} onChange={change('quantity')} className={`${field} w-16`} />
        <button type="submit" className={`h-10 px-4 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-semibold ${focusRing}`}>Add</button>
        <button type="button" onClick={onCancel} className={`h-10 px-3 rounded-lg text-sm text-slate-600 hover:bg-white ${focusRing}`}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <p className="mt-2 text-xs text-slate-600">
        Adds to this bill only.
        {catalogueLink && (
          <>
            {' '}Billing it often?{' '}
            <a href={catalogueLink} target="_blank" rel="noreferrer" onClick={onOpenCatalogue} className="text-primary font-semibold hover:underline">Add it to the catalogue</a>
            {' '}(opens in a new tab; it shows here when you come back).
          </>
        )}
      </p>
    </form>
  );
}

/**
 * The left side of the billing screen: find a garment (search, scan, service, category) and tap it onto the bill.
 * catalogue: useCatalogue(storeId). countOf(itemId): how many are on the bill for the chosen service.
 * ref: { focusSearch(), stepCategory(±1), stepService(±1), addNth(1..9), escape() } for the page's keyboard shortcuts.
 */
const CataloguePanel = forwardRef(function CataloguePanel({
  catalogue, serviceId, onServiceChange, countOf, onAdd, onCustom, onOpenShortcuts, onScanTag, canAddCategory = false, className = '',
}, ref) {
  const { loading, error, reload, categories, items, config, services, priceFor, priceNotSet, favourites, toggleFavourite, addCategory } = catalogue;
  const uid = useId();
  const [tab, setTab] = useState(ALL);
  const [sub, setSub] = useState(ALL);
  const [text, setText] = useState(''); // what is in the search box
  const [scanning, setScanning] = useState(false); // scan mode: the box takes a tag, the items stay as they are
  const [findTab, setFindTab] = useState('');
  const [custom, setCustom] = useState(null);
  const [adding, setAdding] = useState(false); // the Add category dialog
  const [flash, setFlash] = useState(null);
  const [stop, setStop] = useState(null); // tile that Tab lands on
  const [keys, setKeys] = useState(false); // the keyboard is in use: show the 1–9 numbers
  const [said, setSaid] = useState({ n: 0, text: '' });
  const [retrying, setRetrying] = useState(false);

  const searchRef = useRef(null);
  const boxRef = useRef(null);
  const gridRef = useRef(null);
  const flashTimer = useRef(null);
  const toCatalogue = useRef(false); // the owner went to the catalogue page to add an item

  const service = services.find(s => s.id === serviceId) || services.find(s => s.isDefault) || services[0] || null;
  const category = categories.find(c => c.id === tab) || null;
  const openTab = tab === FAVOURITES || category ? tab : ALL; // a category switched off meanwhile: back to all

  // Only what the store offers for the chosen service
  const prices = useMemo(() => new Map(items.map(i => [i.id, priceFor(i, service?.id)])), [items, priceFor, service?.id]);
  const notSet = useMemo(() => new Set(items.filter(i => prices.get(i.id) === null && priceNotSet(i, service?.id)).map(i => i.id)), [items, prices, priceNotSet, service?.id]);
  const offered = useMemo(() => items.filter(i => prices.get(i.id) !== null || notSet.has(i.id)), [items, prices, notSet]); // one without a price yet is shown, but can't be added
  const subTabs = useMemo(() => (category?.subCategories || []).filter(s => offered.some(i => i.subCategoryId === s.id)), [category, offered]);
  const openSub = subTabs.some(s => s.id === sub) ? sub : ALL;

  const query = scanning ? '' : text.trim();
  const inTab = useCallback((i) => (
    openTab === ALL || (openTab === FAVOURITES ? favourites.has(i.id) : i.categoryId === openTab)
  ) && (openSub === ALL || i.subCategoryId === openSub), [openTab, openSub, favourites]);
  const visible = useMemo(() => (query ? findItems(offered, query) : offered.filter(inTab)), [offered, query, inTab]);
  // The same items that this service doesn't have, so an empty screen can say why
  const hidden = useMemo(() => (visible.length ? [] : (query ? findItems(items, query) : items.filter(inTab))), [visible.length, items, query, inTab]);

  // Two items with the same name (T-shirt for women and for men) also show their sub-category
  const twins = useMemo(() => {
    const seen = new Map();
    items.forEach((i) => { const key = nameKey(i.name); seen.set(key, (seen.get(key) || 0) + 1); });
    return seen;
  }, [items]);
  const noteOf = (i) => (twins.get(nameKey(i.name)) > 1 ? i.subCategory || i.categoryName || '' : '');

  const tabs = useMemo(() => [{ id: ALL, name: 'All items' }, ...categories, { id: FAVOURITES, name: 'Favourites' }], [categories]);
  const wanted = findTab.trim().toLowerCase();
  const shownTabs = useMemo(() => {
    if (!wanted) return tabs.map(t => ({ ...t, hitSub: ALL }));
    return tabs.flatMap((t) => {
      if (t.name.toLowerCase().includes(wanted)) return [{ ...t, hitSub: ALL }];
      const hit = (t.subCategories || []).find(s => s.name.toLowerCase().includes(wanted) && offered.some(i => i.subCategoryId === s.id));
      return hit ? [{ ...t, hitSub: hit.id }] : [];
    });
  }, [tabs, wanted, offered]);

  // ===== Adding =====
  const latest = useRef({});
  latest.current = { onAdd, notSet };
  const say = useCallback((message) => setSaid(was => ({ n: was.n + 1, text: message })), []);
  const add = useCallback((item) => {
    latest.current.onAdd(item);
    if (latest.current.notSet.has(item.id)) return; // the page said why
    say(`Added ${named(item.name)}`);
    setFlash(item.id);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 200);
  }, [say]);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const openCustom = (name = '') => setCustom({ ...EMPTY_FORM, name });
  const focusSearch = () => { searchRef.current?.focus(); searchRef.current?.select(); };
  const closeCustom = () => { setCustom(null); focusSearch(); };
  const addCustom = (garment) => {
    onCustom(garment);
    say(`Added ${garment.quantity > 1 ? `${garment.quantity} × ` : ''}${garment.name}`);
    setText('');
    closeCustom();
  };

  // ===== Moving around =====
  const showTab = (id, subId = ALL) => { setTab(id); setSub(subId); setText(''); setScanning(false); setFindTab(''); };
  const stepCategory = (delta) => {
    const at = tabs.findIndex(t => t.id === openTab);
    showTab(tabs[(at + delta + tabs.length) % tabs.length].id);
  };
  const stepService = (delta) => {
    if (services.length < 2) return;
    const at = services.findIndex(s => s.id === service?.id);
    const next = services[(at + delta + services.length) % services.length];
    onServiceChange(next.id);
    say(named(next.name));
  };
  const stopScanning = () => { setScanning(false); setText(''); };

  useImperativeHandle(ref, () => ({
    focusSearch,
    stepCategory,
    stepService,
    addNth: (n) => { const item = visible[n - 1]; if (item) add(item); return Boolean(item); },
    escape: () => {
      if (adding) return true; // the dialog closes itself
      if (custom) { closeCustom(); return true; }
      if (scanning) { stopScanning(); return true; }
      if (findTab) { setFindTab(''); return true; }
      if (text) { setText(''); return true; }
      return false;
    },
  }));

  // A new list starts at its top
  useEffect(() => { if (boxRef.current) boxRef.current.scrollTop = 0; }, [openTab, openSub, query]);

  // Number hints follow the keyboard; and a tag scanned while no field has the focus still lands in the search box.
  // Every plain key waits a moment: more of them at a scanner's speed are a scan, one on its own is then the shortcut
  // it was meant as (1–9 add items, − removes a garment). A tag can start with any character.
  useEffect(() => {
    let waiting = [];
    let timer = null;
    let replaying = false;
    const replay = () => {
      clearTimeout(timer);
      const keys = waiting;
      waiting = [];
      replaying = true;
      keys.forEach(({ key, code, shiftKey, target }) => (target.isConnected ? target : document.body)
        .dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, bubbles: true, cancelable: true })));
      replaying = false;
    };
    const onKey = (e) => {
      if (replaying || e.key === 'Shift') return; // scanners press Shift for capitals
      const inField = isTyping(e.target);
      setKeys(!inField);
      const plain = e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat;
      if (!plain || inField || document.querySelector('[role="dialog"]')) { replay(); return; }
      if (waiting.length && e.timeStamp - waiting[waiting.length - 1].timeStamp >= SCAN_GAP_MS) replay();
      e.preventDefault();
      e.stopImmediatePropagation();
      waiting.push(e);
      clearTimeout(timer);
      if (waiting.length < 3 || !searchRef.current) { timer = setTimeout(replay, SCAN_GAP_MS); return; }
      const start = waiting.map(k => k.key).join('');
      waiting = [];
      searchRef.current.focus(); // the rest of the tag is typed into the box
      setScanning(true);
      setText(start);
    };
    const onPointer = () => setKeys(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onPointer, true); };
  }, []);

  // Back from the catalogue page (opened from here in another tab): show what was added there
  useEffect(() => {
    const onFocus = () => { if (toCatalogue.current) { toCatalogue.current = false; reload(); } };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);
  const onOpenCatalogue = () => { toCatalogue.current = true; };
  const catalogueLink = (name = '') => (canAddCategory
    ? `/catalogue?new=1${name.trim() ? `&name=${encodeURIComponent(name.trim())}` : ''}${category ? `&categoryId=${category.id}` : ''}`
    : null);

  const retry = async () => {
    setRetrying(true);
    try { await reload(); } finally { setRetrying(false); }
  };

  // ===== Keys inside the fields and the grid =====
  const onSearchKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const value = e.currentTarget.value.trim();
      if (!value) return; // also the second Enter some scanners send
      const tag = tagFromScan(value, config || {});
      if (scanning || tag) {
        stopScanning();
        onScanTag?.(tag || value.toUpperCase());
        return;
      }
      const first = findItems(offered, value)[0];
      if (first) { add(first); e.currentTarget.select(); } else openCustom(value);
    } else if (e.key === 'ArrowDown' && !e.altKey) {
      e.preventDefault();
      gridRef.current?.querySelector('[data-tile]')?.focus();
    } else if (e.key === 'Escape' && !e.defaultPrevented && (scanning || text)) {
      e.stopPropagation(); // handled here, so the page doesn't also close something else
      if (scanning) stopScanning(); else setText('');
    }
  };

  const onFindTabKeyDown = (e) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (wanted && shownTabs[0]) { showTab(shownTabs[0].id, shownTabs[0].hitSub); e.currentTarget.blur(); }
    } else if (e.key === 'Escape' && !e.defaultPrevented && findTab) {
      e.stopPropagation();
      setFindTab('');
    }
  };

  const onTabsKeyDown = (e) => {
    const move = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' }[e.key];
    if (!move || e.altKey) return;
    const all = [...e.currentTarget.querySelectorAll('[role="tab"]')];
    const at = all.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const to = move === 'first' ? 0 : move === 'last' ? all.length - 1 : (at + move + all.length) % all.length;
    all[to].focus({ preventScroll: true });
    // Not showTab: that would clear the filter while moving through the filtered tabs
    setTab(shownTabs[to].id);
    setSub(shownTabs[to].hitSub);
    setText('');
  };

  const onGridKeyDown = (e) => {
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 'down', ArrowUp: 'up', Home: 'first', End: 'last' }[e.key];
    if (!move || e.altKey || e.ctrlKey || e.metaKey) return;
    const tiles = [...gridRef.current.querySelectorAll('[data-tile]')];
    const el = document.activeElement; // a tile, or the star beside it
    const at = tiles.indexOf(el?.matches('[data-tile]') ? el : el?.parentElement?.querySelector('[data-tile]'));
    if (at < 0) return;
    e.preventDefault();
    const cols = getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').length;
    const to = { down: at + cols, up: at - cols, first: 0, last: tiles.length - 1 }[move] ?? at + move;
    if (tiles[to]) tiles[to].focus();
    else if (move === 'up') searchRef.current?.focus();
    else if (move === 'down') tiles[tiles.length - 1].focus(); // the last row may be shorter
  };

  const tabStop = stop === CUSTOM || visible.some(i => i.id === stop) ? stop : visible[0]?.id || CUSTOM;
  const failed = Boolean(error) && !items.length && !loading;
  const placeName = openTab === FAVOURITES ? 'your favourites' : category?.name || 'the catalogue';
  const openTabShown = shownTabs.some(t => t.id === openTab);

  // Why there is nothing to tap
  let empty = null;
  if (!loading && !failed && !visible.length && !(query && custom)) {
    if (query && hidden.length) {
      empty = { title: `Not offered for ${named(service?.name) || 'this service'}: ${hidden.slice(0, 3).map(i => named(i.name)).join(', ')}${hidden.length > 3 ? '…' : ''}`, text: 'Choose another service, or press Enter to add it as a custom item.' };
    } else if (query) {
      empty = { title: `No items match “${query}”`, text: 'Press Enter to add it as a custom item.' };
    } else if (hidden.length) {
      empty = { title: `Nothing in ${placeName} is offered for ${named(service?.name) || 'this service'}`, text: 'Choose another service above.' };
    } else if (openTab === FAVOURITES) {
      empty = { title: 'No favourites yet', text: 'Use the star on an item to keep it here. Only you see your favourites.' };
    } else if (!categories.length) {
      empty = { title: 'No categories yet', text: canAddCategory ? 'Add your first category, like Garments. Then add its items and prices.' : 'The owner adds categories and items on the catalogue page.', first: canAddCategory };
    } else {
      empty = { title: `No items in ${placeName} yet`, text: canAddCategory ? '' : 'The owner adds items on the catalogue page.', link: catalogueLink() };
    }
  }

  return (
    <section aria-label="Items" className={`flex flex-col min-w-0 lg:min-h-0 bg-white rounded-2xl border border-slate-200 shadow-sm ${className}`}>
      <div className="flex-shrink-0 px-4 pt-4 [@media(max-height:800px)]:pt-3 space-y-3 [@media(max-height:800px)]:space-y-2.5">
        {/* Title */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* The tall line (taken back by the margin) keeps the tail of the g: truncate cuts off what hangs below it */}
          <h1 className="min-w-0 truncate leading-[1.45] -my-1 text-[17px] min-[360px]:text-lg min-[420px]:text-xl sm:text-[22px] font-extrabold text-secondary tracking-tight">Counter billing</h1>
          <span className="flex-shrink-0 px-2.5 sm:px-3 py-1 rounded-lg bg-[#CDF2E7] text-primary-dark text-xs font-semibold">Walk-in</span>
          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Shortcuts"
            className={`ml-auto flex-shrink-0 h-9 px-2.5 sm:px-3.5 inline-flex items-center gap-2 rounded-lg border border-[#D9E1EC] text-slate-800 text-[13px] font-medium hover:bg-slate-50 ${focusRing}`}
          >
            <TbKeyboard className="w-5 h-5" aria-hidden="true" /><span className="hidden sm:inline">Shortcuts</span>
          </button>
        </div>

        {/* Search / scan */}
        <div className={`flex items-center h-10 rounded-xl border bg-white transition-shadow ${scanning
          ? 'border-primary ring-2 ring-primary/40'
          : 'border-[#CBD5E1] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25'}`}
        >
          <TbSearch className="w-5 h-5 ml-3.5 flex-shrink-0 text-slate-700" aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onSearchKeyDown}
            onBlur={() => { if (scanning) stopScanning(); }}
            placeholder={scanning ? 'Scan a garment tag…' : 'Search garment or scan barcode'}
            aria-label={scanning ? 'Garment tag' : 'Search garment or scan barcode'}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="flex-1 min-w-0 h-full px-2 sm:px-3 bg-transparent text-ellipsis text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none"
          />
          {text ? (
            <button type="button" onClick={() => { setText(''); searchRef.current?.focus(); }} aria-label="Clear the search" title="Clear" className={`p-1.5 mr-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 ${focusRing}`}>
              <TbX className="w-5 h-5" aria-hidden="true" />
            </button>
          ) : (
            <kbd aria-hidden="true" className="hidden sm:inline-flex items-center h-6 px-2 mr-1 rounded-md border border-[#D9E1EC] font-sans text-slate-700 text-xs font-medium [@media(hover:none)]:hidden">F2</kbd>
          )}
          <span aria-hidden="true" className="w-px h-5 bg-slate-300 mx-1.5" />
          <button
            type="button"
            // Keeps the focus in the box: leaving it ends scan mode
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { if (scanning) stopScanning(); else { setText(''); setScanning(true); } searchRef.current?.focus(); }}
            aria-pressed={scanning}
            aria-label="Scan a garment tag"
            title="Scan a garment tag"
            className={`mr-1.5 p-1.5 rounded-lg ${scanning ? 'bg-[#CDF2E7] text-primary-dark' : 'text-slate-800 hover:bg-slate-100'} ${focusRing}`}
          >
            <BsUpcScan className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-3 gap-2.5" aria-hidden="true">
            {[0, 1, 2].map(i => <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />)}
          </div>
        ) : <ServiceCards services={services} activeId={service?.id} onChange={onServiceChange} />}

        {/* Categories */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2.5">
          <Scroller
            active={`${openTab}-${tabs.length}`}
            className="basis-full sm:basis-0 sm:flex-1 border-b border-slate-200"
            innerClass="gap-4 xl:gap-5 px-1"
            role="tablist"
            aria-label="Categories"
            onKeyDown={onTabsKeyDown}
          >
            {shownTabs.map((t, i) => {
              const on = !query && t.id === openTab; // a search looks in every category
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={`${uid}-items`}
                  tabIndex={(openTabShown ? t.id === openTab : i === 0) ? 0 : -1}
                  data-active={on}
                  title={t.name}
                  onClick={() => showTab(t.id, t.hitSub)}
                  className={`relative flex-shrink-0 h-9 inline-flex items-center gap-1.5 text-sm whitespace-nowrap rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 ${on ? 'font-bold text-primary' : 'font-medium text-slate-800 hover:text-primary'}`}
                >
                  <span className="truncate max-w-[11rem]">{t.name}</span>
                  {t.id === FAVOURITES && (on
                    ? <TbStarFilled className="w-4 h-4" aria-hidden="true" />
                    : <TbStar className="w-4 h-4" aria-hidden="true" />)}
                  {on && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-primary" />}
                </button>
              );
            })}
            {!shownTabs.length && <p className="h-9 flex items-center text-sm text-slate-600 whitespace-nowrap">No category matches</p>}
          </Scroller>
          <div className="relative flex-1 sm:flex-none">
            <TbSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-700 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              value={findTab}
              onChange={(e) => setFindTab(e.target.value)}
              onKeyDown={onFindTabKeyDown}
              placeholder="Search category"
              aria-label="Search category"
              autoComplete="off"
              className="w-full sm:w-[148px] h-9 pl-8 pr-2 rounded-lg border border-[#D9E1EC] text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
          </div>
          {canAddCategory && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              title="Add category"
              aria-label="Add category"
              className={`flex-shrink-0 h-9 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-primary text-primary text-[13px] font-semibold hover:bg-primary/5 ${focusRing}`}
            >
              <TbPlus className="w-[18px] h-[18px]" strokeWidth={2.4} aria-hidden="true" /><span className="sm:hidden min-[1340px]:inline">Add category</span>
            </button>
          )}
        </div>

        {!query && subTabs.length > 0 && (
          <Scroller active={openSub} className="-m-0.5" innerClass="gap-2 p-0.5" role="group" aria-label={`${category.name}: sub-categories`}>
            {[{ id: ALL, name: 'All' }, ...subTabs].map(s => (
              <button
                key={s.id}
                type="button"
                aria-pressed={openSub === s.id}
                data-active={openSub === s.id}
                onClick={() => setSub(s.id)}
                className={`flex-shrink-0 h-7 px-3 rounded-full border text-[13px] font-medium whitespace-nowrap ${focusRing} ${openSub === s.id ? 'border-primary bg-[#E2F7F2] text-primary-dark' : 'border-[#D9E1EC] text-slate-700 hover:bg-slate-50'}`}
              >
                {s.name}
              </button>
            ))}
          </Scroller>
        )}

        {error && !failed && (
          <div role="alert" className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
            <TbAlertTriangle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">{error}</span>
            <button type="button" onClick={retry} disabled={retrying} className={`font-semibold underline disabled:opacity-60 rounded ${focusRing}`}>{retrying ? 'Trying…' : 'Try again'}</button>
          </div>
        )}

        {custom && (
          <CustomForm
            form={custom}
            setForm={setCustom}
            onSubmit={addCustom}
            onCancel={closeCustom}
            catalogueLink={catalogueLink(custom.name)}
            onOpenCatalogue={onOpenCatalogue}
          />
        )}
      </div>

      {/* Items. The gap at the right is the scrollbar's place, so the tiles line up with the search box */}
      <div
        ref={boxRef}
        id={`${uid}-items`}
        role="tabpanel"
        aria-label={query ? 'Search results' : tabs.find(t => t.id === openTab)?.name}
        className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto overscroll-contain px-4 lg:pr-1.5 pt-3 pb-4 [scrollbar-width:thin] lg:[scrollbar-gutter:stable]"
      >
        {query && visible.length > 0 && (
          <p role="status" className="mb-2 text-[13px] text-slate-600">{pieces(visible.length, 'item')} for “{query}”. Enter adds the first.</p>
        )}
        {empty && (
          <div role="status" className="mb-3 px-4 py-5 text-center">
            <p className="font-semibold text-slate-800">{empty.title}</p>
            {empty.text && <p className="mt-1 text-sm text-slate-600">{empty.text}</p>}
            {empty.first && <button type="button" onClick={() => setAdding(true)} className={`mt-3 h-10 px-4 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-semibold ${focusRing}`}>Add your first category</button>}
            {empty.link && (
              <p className="mt-1 text-sm text-slate-600">
                <a href={empty.link} target="_blank" rel="noreferrer" onClick={onOpenCatalogue} className="text-primary font-semibold hover:underline">Add items to the catalogue</a>
                {' '}(opens in a new tab; they show here when you come back).
              </p>
            )}
          </div>
        )}
        {failed && (
          <div role="alert" className="px-4 py-10 text-center">
            <p className="font-semibold text-slate-800">{error}</p>
            <button type="button" onClick={retry} disabled={retrying} className={`mt-3 h-10 px-4 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-semibold disabled:opacity-60 ${focusRing}`}>{retrying ? 'Trying…' : 'Try again'}</button>
          </div>
        )}
        {loading ? (
          <div className={GRID} aria-label="Loading the items" role="status">
            {Array.from({ length: 10 }, (_, i) => <div key={i} className="h-[140px] rounded-xl bg-slate-100 animate-pulse" />)}
          </div>
        ) : (
          <div ref={gridRef} onKeyDown={onGridKeyDown} className={GRID}>
            {visible.map((item, i) => (
              <ItemTile
                key={item.id}
                item={item}
                price={prices.get(item.id)}
                notSet={notSet.has(item.id)}
                count={countOf(item.id)}
                note={noteOf(item)}
                hint={keys ? (i < 9 ? String(i + 1) : '') : query && i === 0 ? 'Enter' : ''}
                favourite={favourites.has(item.id)}
                flash={flash === item.id}
                tabStop={tabStop === item.id}
                onAdd={add}
                onToggleFavourite={toggleFavourite}
                onFocusTile={setStop}
              />
            ))}
            <button
              type="button"
              data-tile={CUSTOM}
              tabIndex={tabStop === CUSTOM ? 0 : -1}
              onFocus={() => setStop(CUSTOM)}
              onClick={() => openCustom(query)}
              className="min-h-[140px] flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border border-dashed border-slate-300 text-slate-600 hover:border-primary hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span aria-hidden="true" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center"><TbPlus className="w-5 h-5" /></span>
              <span className="text-sm font-semibold">Custom item</span>
              <span className="text-xs">Not in the list</span>
            </button>
          </div>
        )}
      </div>

      {/* A new element each time, so adding the same garment twice is read out twice */}
      <div aria-live="polite" className="sr-only"><span key={said.n}>{said.text}</span></div>

      {adding && (
        <AddCategoryDialog
          onAdd={addCategory}
          onAdded={(c) => { setAdding(false); showTab(c.id); say(`Category ${c.name} added`); }}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
});

export default CataloguePanel;

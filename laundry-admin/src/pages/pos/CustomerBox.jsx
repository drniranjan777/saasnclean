import { ltr } from '../../i18n';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TbSearch, TbUserPlus } from 'react-icons/tb';
import api from '../../api/axios';
import { initials } from '../orders/helpers';
import { FOCUS, INPUT, Kbd, countOf } from './billParts';

const MIN_CHARS = 3;
const NOBODY = { name: '', phone: '', userId: null, source: null };

/** The digits of a phone number, without +91 or a leading 0 */
const allDigits = (text) => {
  const d = String(text || '').replace(/\D/g, '');
  return /^(91\d{10}|0\d{10})$/.test(d) ? d.slice(-10) : d;
};

/** What may stay in the phone box: digits, at most 10; a pasted +91… or 0… number loses its prefix */
export const phoneDigits = (text) => allDigits(text).slice(0, 10);
const complete = (c) => Boolean(c.name.trim()) && /^\d{10}$/.test(c.phone);
const spaced = (phone) => ltr(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
const masked = (phone) => ltr(`+91 ••••• ${phone.slice(5)}`);

/**
 * Whose bill it is. Without a customer: a search box over app customers and earlier walk-ins; a new number or name
 * opens the small form. With one: the strip with the masked phone and Change (Esc goes back to the same customer).
 * Ref: focus() opens the search (F4), focusField('customer' | 'name' | 'phone') puts the cursor where it is missing,
 * undecided() → the customer still on the bill while someone else is typed in the search, else null.
 */
const CustomerBox = forwardRef(function CustomerBox({ customer, storeId, onChange }, ref) {
  const [mode, setMode] = useState(null); // null: by the customer | 'search' | 'form'
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null); // { q, rows, failed } for the text last searched
  const [active, setActive] = useState(0);
  const [shown, setShown] = useState(false); // the whole phone number
  const [focusOn, setFocusOn] = useState(null); // where the cursor goes after the next render
  const before = useRef(null); // the customer Change started from
  const enterFor = useRef(null); // Enter was pressed for this text before its answer came
  const onFound = useRef(null);
  const searchRef = useRef(null);
  const nameRef = useRef(null);
  const phoneRef = useRef(null);

  const started = Boolean(customer.name || customer.phone);
  const view = mode || (complete(customer) ? 'chosen' : started ? 'form' : 'search');
  const q = query.trim();
  const longEnough = q.replace(/[\s+-]/g, '').length >= MIN_CHARS;

  // Search a moment after the last key; only the newest answer counts
  useEffect(() => {
    if (!longEnough) { setFound(null); return undefined; }
    let live = true;
    const show = (list, failed = false) => {
      if (!live) return;
      setFound({ q, rows: list, failed });
      setActive(0);
      if (enterFor.current === q) onFound.current(list);
      enterFor.current = null;
    };
    const timer = setTimeout(() => {
      api.get('/admin/pos/customers', { params: { search: q, locationId: storeId } })
        .then((res) => show(Array.isArray(res.data) ? res.data : res.data?.customers || []))
        .catch(() => show([], true));
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [q, longEnough, storeId]);

  useEffect(() => { setShown(false); }, [customer.phone]);

  useEffect(() => {
    if (!focusOn) return;
    ({ search: searchRef, name: nameRef, phone: phoneRef })[focusOn].current?.focus();
    setFocusOn(null);
  }, [focusOn, view]);

  const openSearch = () => {
    if (complete(customer)) before.current = customer;
    setMode('search');
    setQuery('');
    searchRef.current?.focus(); // at once when it is there already, so nothing typed right after F4 goes elsewhere
    setFocusOn('search');
  };
  const openForm = (field) => { setMode('form'); setFocusOn(field); };
  useImperativeHandle(ref, () => ({
    focus: openSearch,
    focusField: (field) => {
      if (field !== 'customer') openForm(field);
      else if (view !== 'search' || !q) openSearch();
      else { // what was typed stays, and counts as if Enter was pressed (unless it would replace the customer on the bill)
        setFocusOn('search');
        if (complete(customer)) return;
        if (fresh) onFound.current(fresh.rows); else if (longEnough) enterFor.current = q;
      }
    },
    undecided: () => (view === 'search' && q && complete(customer) ? customer : null),
  }));

  const finish = () => {
    before.current = null;
    setQuery('');
    setFound(null);
    setMode(null);
    // Out of the box, so the item keys (1–9) work straight away
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const choose = (row) => {
    const next = { name: row.name || '', phone: phoneDigits(row.phone), userId: row.userId || null, source: row.source || null };
    onChange(next);
    if (complete(next)) finish();
    else { setQuery(''); openForm(next.name ? 'phone' : 'name'); } // an app customer who never gave a name
  };
  const number = /^\+?[\d\s-]+$/.test(q) ? allDigits(q) : null; // digits only: a phone number, finished or not
  const typedPhone = number?.length === 10 ? number : '';
  const tooLong = number?.length > 10; // whose digit is the extra one? Not for us to guess
  /** Someone who isn't in the list: what was typed is the phone number or the name */
  const startNew = () => {
    if (!q || tooLong) return;
    onChange({ ...NOBODY, ...(number ? { phone: number } : { name: q.slice(0, 120) }) });
    setQuery('');
    openForm(typedPhone ? 'name' : 'phone');
  };
  // Enter came before the answer: a phone number has one owner and an unknown one is new, but which of several
  // people with a name is meant has to be seen first
  onFound.current = (list) => {
    const owner = typedPhone && list.find(r => r.phone === typedPhone);
    if (owner) choose(owner); else if (!list.length) startNew();
  };
  const goBack = () => {
    if (before.current) onChange(before.current);
    finish();
  };

  const fresh = found?.q === q ? found : null;
  const rows = longEnough && fresh ? fresh.rows : [];
  // A last choice below the people found: a new customer can share a name, but not a phone number
  const canAdd = !tooLong && !rows.some(r => r.phone === typedPhone);
  const options = rows.length + (canAdd ? 1 : 0);

  const showPanel = longEnough && Boolean(fresh);
  const onSearchKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && showPanel && !e.altKey) {
      e.preventDefault();
      if (!options) return;
      const next = (active + (e.key === 'ArrowDown' ? 1 : options - 1)) % options;
      setActive(next);
      document.getElementById(`pos-customer-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (rows[active]) choose(rows[active]);
      else if (longEnough && !fresh) enterFor.current = q;
      else startNew();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) { setQuery(''); return; }
      goBack();
    }
  };
  const onFormKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); goBack(); return; }
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.target.tagName === 'BUTTON') return;
    e.preventDefault();
    if (!customer.name.trim()) nameRef.current?.focus();
    else if (customer.phone.length !== 10) phoneRef.current?.focus();
    else finish();
  };

  if (view === 'chosen') {
    return (
      <div className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[#E4F7F3]">
        <span aria-hidden="true" className="w-9 h-9 rounded-full bg-[#BFEBDF] text-primary-dark font-bold text-[13px] flex items-center justify-center flex-shrink-0">{initials(customer.name) || '?'}</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-secondary text-sm leading-tight truncate" title={customer.name}>{customer.name}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-slate-700 leading-snug">
            <button
              type="button"
              onClick={() => setShown(s => !s)}
              aria-label={shown ? `Phone ${spaced(customer.phone)}. Hide the number` : `Phone ending in ${customer.phone.slice(5)}. Show the number`}
              title={shown ? 'Hide the number' : 'Show the number'}
              className={`rounded tabular-nums ${FOCUS}`}
            >
              {shown ? spaced(customer.phone) : masked(customer.phone)}
            </button>
            {customer.source === 'app' && <span className="px-1.5 py-0.5 rounded-full bg-white/80 text-primary-dark text-xs font-semibold whitespace-nowrap">App customer</span>}
          </p>
        </div>
        <button type="button" onClick={openSearch} title="Change the customer (F4)" className={`flex-shrink-0 px-1 py-1 text-[13px] font-medium text-primary-dark hover:underline rounded ${FOCUS}`}>Change</button>
      </div>
    );
  }

  if (view === 'form') {
    const short = customer.phone.length > 0 && customer.phone.length < 10;
    return (
      <div role="group" aria-label="Customer" onKeyDown={onFormKey} className="px-3 py-2.5 rounded-xl bg-[#E4F7F3]">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[8rem] text-xs font-semibold text-slate-700">
            Name
            <input
              ref={nameRef}
              value={customer.name}
              maxLength={120}
              autoComplete="off"
              onChange={(e) => onChange({ ...customer, name: e.target.value })}
              className={`mt-1 w-full h-10 px-3 text-sm font-normal ${INPUT}`}
            />
          </label>
          <label className="flex-1 min-w-[8rem] text-xs font-semibold text-slate-700">
            Phone (10 digits)
            <input
              ref={phoneRef}
              value={customer.phone}
              inputMode="numeric"
              autoComplete="off"
              aria-describedby={short ? 'pos-phone-hint' : undefined}
              // Another number is another person: the link to the app account goes with the old one
              onChange={(e) => onChange({ ...customer, phone: phoneDigits(e.target.value), userId: null, source: null })}
              className={`mt-1 w-full h-10 px-3 text-sm font-normal tabular-nums ${INPUT}`}
            />
          </label>
          <button type="button" onClick={finish} disabled={!complete(customer)} className={`h-10 px-4 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark disabled:opacity-50 ${FOCUS}`}>Done</button>
        </div>
        <div className="mt-1.5 flex items-center gap-3 text-xs">
          <button type="button" onClick={openSearch} className={`font-medium text-primary-dark hover:underline rounded ${FOCUS}`}>Search again</button>
          {short && <span id="pos-phone-hint" className="text-slate-700">{countOf(10 - customer.phone.length, 'digit')} to go</span>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <TbSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 pointer-events-none" aria-hidden="true" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Find by phone or name"
          aria-label="Find the customer by phone or name"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showPanel}
          aria-controls={showPanel ? 'pos-customers' : undefined}
          aria-activedescendant={showPanel ? `pos-customer-${active}` : undefined}
          autoComplete="off"
          className={`w-full h-10 pl-11 pr-24 text-sm !rounded-xl ${INPUT}`}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2">
          {before.current
            ? <button type="button" onClick={goBack} className={`px-1 text-sm font-medium text-primary-dark hover:underline rounded ${FOCUS}`}>Cancel</button>
            : <Kbd className="hidden lg:inline-flex">F4</Kbd>}
        </span>
        {showPanel && (
          <div className="absolute z-20 left-0 right-0 top-full mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1">
            {!rows.length && (
              <p role="status" className="px-3.5 pt-2 pb-1 text-sm text-slate-600">{tooLong ? `A phone number has 10 digits; this one has ${number.length}.` : fresh.failed ? 'The customer list could not be searched. You can still add them here.' : 'No customer found.'}</p>
            )}
            <ul id="pos-customers" role="listbox" aria-label="Customers found">
              {rows.map((row, i) => (
                <li
                  key={`${row.source}-${row.phone}`}
                  id={`pos-customer-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // mousedown keeps the focus in the box until the choice is made
                  onMouseDown={(e) => { e.preventDefault(); choose(row); }}
                  onMouseMove={() => { if (i !== active) setActive(i); }}
                  className={`flex items-center gap-3 px-3.5 py-2 cursor-pointer text-sm ${i === active ? 'bg-[#E2F7F2]' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-secondary truncate">{row.name || 'No name yet'}</span>
                    <span className="block text-slate-600 tabular-nums">{row.phone}</span>
                  </span>
                  <span className="flex-shrink-0 text-xs text-slate-600">{row.source === 'app' ? 'App customer' : 'Walk-in'}{row.orders > 0 ? ` · ${countOf(row.orders, 'order')}` : ''}</span>
                </li>
              ))}
              {canAdd && (
                <li
                  id={`pos-customer-${rows.length}`}
                  role="option"
                  aria-selected={active === rows.length}
                  onMouseDown={(e) => { e.preventDefault(); startNew(); }}
                  onMouseMove={() => { if (active !== rows.length) setActive(rows.length); }}
                  className={`flex items-center gap-2 px-3.5 py-2 cursor-pointer text-sm font-semibold text-primary-dark ${active === rows.length ? 'bg-[#E2F7F2]' : ''}`}
                >
                  <TbUserPlus className="w-5 h-5 flex-shrink-0" aria-hidden="true" /><span className="truncate">New customer “{q}”</span>
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
      {complete(customer) && <p className="mt-1.5 px-1 text-sm text-slate-700">The bill is for <b className="font-semibold text-secondary">{customer.name}</b> until you choose someone else.</p>}
    </div>
  );
});

export default CustomerBox;

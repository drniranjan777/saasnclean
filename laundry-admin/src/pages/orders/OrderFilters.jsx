import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HiOutlineCalendar, HiOutlineChevronDown, HiOutlineFilter } from 'react-icons/hi';
import { BOOKING_LABELS, METHOD_LABELS, datePresets, istDay, rangeLabel, validDay } from './helpers';

/**
 * A button that opens a panel under it (lined up with its left or right edge, but always kept on the screen,
 * wherever the button wraps to on a phone); the panel closes on a click outside or Escape
 */
function Popover({ button, children, panelClass = 'w-72', align = 'left' }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(null);
  const boxRef = useRef(null);
  const panelRef = useRef(null);
  useLayoutEffect(() => {
    if (!open) { setLeft(null); return; }
    const box = boxRef.current?.getBoundingClientRect();
    const w = panelRef.current?.offsetWidth;
    if (!box || !w) return;
    const want = align === 'right' ? box.width - w : 0;
    const min = 8 - box.left;
    const max = window.innerWidth - 8 - w - box.left;
    setLeft(Math.max(min, Math.min(want, max)));
  }, [open, align]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={boxRef} className="relative">
      {button({ open, toggle: () => setOpen(o => !o) })}
      {open && (
        <div ref={panelRef} style={{ left: left ?? 0, visibility: left === null ? 'hidden' : undefined }}
          className={`absolute z-30 top-full mt-1 bg-white rounded-xl shadow-lg border p-3 max-w-[calc(100vw-1rem)] ${panelClass}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const pill = 'flex items-center gap-2 h-10 px-3 rounded-lg border bg-white text-sm text-gray-700 hover:bg-gray-50 whitespace-nowrap';

/** A date range: quick choices (India time) or a custom from–to. title: which date it is */
export function DateFilter({ from, to, onChange, title = 'Order placed' }) {
  const presets = datePresets();
  const active = from || to;
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);
  useEffect(() => { setCustomFrom(from); setCustomTo(to); }, [from, to]);
  const today = istDay();
  const customOk = (customFrom || customTo) && (!customFrom || !customTo || customFrom <= customTo) && validDay(customFrom || customTo);

  return (
    <Popover
      panelClass="w-72"
      button={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog" className={`${pill} ${active ? 'border-primary text-secondary bg-primary/5' : ''}`}>
          <HiOutlineCalendar className="w-4 h-4 text-gray-500" />
          <span>{active ? rangeLabel(from, to) : 'All dates'}</span>
          <HiOutlineChevronDown className="w-4 h-4 text-gray-400" />
        </button>
      )}
    >
      {(close) => (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">{title}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {presets.map(p => {
              const on = p.from === from && p.to === to;
              return (
                <button key={p.key} type="button" onClick={() => { onChange(p.from, p.to); close(); }}
                  className={`px-2.5 py-1.5 rounded-lg text-sm text-left ${on ? 'bg-secondary text-white' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`}>
                  {p.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mt-3 mb-1.5">Custom</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-gray-500">From
              <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 border rounded-lg text-sm text-gray-700" />
            </label>
            <label className="text-xs text-gray-500">To
              <input type="date" value={customTo} min={customFrom || undefined} max={today} onChange={(e) => setCustomTo(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 border rounded-lg text-sm text-gray-700" />
            </label>
          </div>
          <button type="button" disabled={!customOk} onClick={() => { onChange(validDay(customFrom), validDay(customTo)); close(); }}
            className="mt-2 w-full py-2 rounded-lg text-sm font-medium bg-primary text-white hover:bg-primary-dark disabled:opacity-40">
            Apply dates
          </button>
        </div>
      )}
    </Popover>
  );
}

/** A labelled drop-down that looks like the other filter buttons ("Payment: All") */
export function SelectFilter({ label, value, options, onChange, allLabel = 'All' }) {
  const on = Boolean(value);
  return (
    <label className={`${pill} relative pr-8 cursor-pointer ${on ? 'border-primary text-secondary bg-primary/5' : ''}`}>
      <span className="text-gray-500">{label}:</span>
      <span className="font-medium">{options.find(o => o.value === value)?.label || allLabel}</span>
      <HiOutlineChevronDown className="w-4 h-4 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="absolute inset-0 opacity-0 cursor-pointer w-full">
        <option value="">{allLabel}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** Payment method, delivery partner and booking type */
export function MoreFilters({ method, driver, booking, drivers, driversState = 'ok', onChange, onClear }) {
  const n = [method, driver, booking].filter(Boolean).length;
  const select = 'mt-0.5 w-full px-2.5 py-2 border rounded-lg text-sm text-gray-700 bg-white';
  return (
    <Popover
      align="right"
      panelClass="w-72"
      button={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog" className={`${pill} ${n ? 'border-primary text-secondary bg-primary/5' : ''}`}>
          <HiOutlineFilter className="w-4 h-4 text-gray-500" />
          <span>More filters</span>
          {n > 0 && <span className="px-1.5 min-w-[1.25rem] text-center rounded-full bg-primary text-white text-xs">{n}</span>}
          <HiOutlineChevronDown className="w-4 h-4 text-gray-400" />
        </button>
      )}
    >
      {(close) => (
        <div className="space-y-3">
          <label className="block text-xs text-gray-500">Paid by
            <select value={method} onChange={(e) => onChange('method', e.target.value)} className={select}>
              <option value="">Any method</option>
              {Object.entries(METHOD_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="block text-xs text-gray-500">Delivery partner
            <select value={driver} onChange={(e) => onChange('driver', e.target.value)} className={select}>
              <option value="">All partners</option>
              <option value="none">No partner yet</option>
              {drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              {driver && driver !== 'none' && !drivers.some(d => d.id === driver) && <option value={driver}>{driversState === 'ok' ? 'Partner not at this store or inactive' : 'Loading partners…'}</option>}
            </select>
          </label>
          <label className="block text-xs text-gray-500">Booking
            <select value={booking} onChange={(e) => onChange('booking', e.target.value)} className={select}>
              <option value="">All bookings</option>
              {Object.entries(BOOKING_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <div className="flex justify-between pt-1">
            <button type="button" disabled={!n} onClick={onClear} className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-40">Clear</button>
            <button type="button" onClick={close} className="px-3 py-1.5 rounded-lg text-sm font-medium bg-secondary text-white hover:bg-secondary-dark">Done</button>
          </div>
        </div>
      )}
    </Popover>
  );
}

import { Fragment, useEffect, useRef, useState } from 'react';
import { TbSearch, TbX } from 'react-icons/tb';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';

/** All / Online / Offline (the design's segmented control: the chosen one filled navy). compact: the Orders board's smaller size */
export function TypeSwitch({ value, onChange, compact = false, className = '' }) {
  const options = [{ value: '', label: 'All' }, { value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }];
  return (
    <div role="group" aria-label="Order type" className={`inline-flex items-center p-1 bg-white border border-slate-200 rounded-xl shadow-sm ${className}`}>
      {options.map((o, i) => {
        const on = value === o.value;
        // A thin line between two buttons that aren't chosen
        const line = i > 0 && !on && value !== options[i - 1].value;
        return (
          <Fragment key={o.value || 'all'}>
            {i > 0 && <span className={`w-px h-5 ${line ? 'bg-slate-200' : 'bg-transparent'}`} aria-hidden="true" />}
            <button type="button" aria-pressed={on} onClick={() => onChange(o.value)}
              className={`${compact ? 'h-8 px-3.5 text-[13px]' : 'h-9 px-4 sm:px-5 text-[15px]'} rounded-lg font-semibold whitespace-nowrap motion-safe:transition-colors ${FOCUS} ${on ? 'bg-secondary text-white shadow-sm' : 'text-slate-700 hover:bg-slate-50'}`}>
              {o.label}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

/** The ids that tie a stage's tab to the cards it shows */
export const stageTabId = (key) => `stage-tab-${key}`;
export const STAGE_PANEL_ID = 'stage-panel';

/**
 * The board's stages as tabs with their counts, across the page: one is always chosen. On phones they
 * stand in two rows of three, all in view. Left / Right, Home and End move between them, as in any tab bar.
 * stages: [{ key, title, count (null while unknown), look: { icon, iconClass, pill } }]; value: the chosen key.
 */
export function StageTabs({ stages, value, onChange, className = '' }) {
  const onKeyDown = (e) => {
    const at = stages.findIndex(s => s.key === value);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: stages.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const { key } = stages[(to + stages.length) % stages.length];
    onChange(key);
    document.getElementById(stageTabId(key))?.focus();
  };
  return (
    <div role="tablist" aria-label="Order stage" onKeyDown={onKeyDown}
      className={`grid grid-cols-3 md:grid-cols-6 gap-1 w-full p-1 bg-white border border-slate-200 rounded-xl shadow-sm ${className}`}>
      {stages.map(({ key, title, count, look }) => {
        const on = value === key;
        return (
          <button key={key} type="button" role="tab" id={stageTabId(key)} aria-selected={on} aria-controls={STAGE_PANEL_ID} tabIndex={on ? 0 : -1}
            onClick={() => { if (!on) onChange(key); }}
            className={`min-w-0 min-h-10 px-1 lg:px-2 py-1 flex items-center justify-center gap-1 sm:gap-1.5 lg:gap-2 rounded-lg text-xs leading-tight sm:text-[13px] lg:text-sm font-bold text-center motion-safe:transition-colors ${FOCUS} ${on ? 'bg-secondary text-white shadow-sm' : 'text-secondary hover:bg-slate-50'}`}>
            <look.icon className={`hidden xl:block w-5 h-5 flex-shrink-0 ${on ? 'text-white' : look.iconClass}`} aria-hidden="true" />
            <span>{title}</span>
            <span className={`min-w-[1.5rem] px-1.5 py-0.5 rounded-full text-xs font-bold text-center ${look.pill}`}>
              {count ?? '·'}<span className="sr-only"> {count === 1 ? 'order' : 'orders'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Small choice buttons in a row (Due today / Late; the Delivered tab's days). options: [{ value, label, count?, tone? }] */
export function ChipSwitch({ label, value, options, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map(o => {
        const on = value === o.value;
        const idle = o.tone === 'red' && o.count > 0 ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50';
        return (
          <button key={o.value || 'all'} type="button" aria-pressed={on} onClick={() => onChange(o.value)}
            className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-full border text-[13px] font-semibold whitespace-nowrap motion-safe:transition-colors ${FOCUS} ${on ? 'bg-secondary border-secondary text-white' : idle}`}>
            {o.label}
            {o.count !== undefined && <span className="tabular-nums opacity-80">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Search box that writes the page's ?q= after a short pause while typing (without piling up Back steps), at once on
 * Enter, and picks up a new ?q= set from elsewhere (the bell, a link).
 * value: the q in the address; onSearch(next, { replace }) writes it. compact: the Orders board's smaller size.
 */
export function SearchBox({ value, onSearch, placeholder = 'Name, mobile or order ID', label = 'Search orders', compact = false, className = '' }) {
  const [text, setText] = useState(value);
  const wrote = useRef(value);
  useEffect(() => {
    if (value !== wrote.current) { wrote.current = value; setText(value); }
  }, [value]);
  useEffect(() => {
    const next = text.trim().slice(0, 100);
    if (next === value) return undefined;
    const t = setTimeout(() => { wrote.current = next; onSearch(next, { replace: true }); }, 350);
    return () => clearTimeout(t);
  }, [text, value, onSearch]);
  const now = () => { const next = text.trim().slice(0, 100); if (next !== value) { wrote.current = next; onSearch(next); } };
  const clear = () => { setText(''); wrote.current = ''; onSearch(''); };

  return (
    <div className={`relative min-w-0 ${className}`}>
      <TbSearch className="w-5 h-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) now(); }}
        placeholder={placeholder}
        aria-label={label}
        maxLength={100}
        className={`w-full ${compact ? 'h-10 text-sm' : 'h-11 text-[15px]'} pl-11 pr-10 bg-white border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary [&::-webkit-search-cancel-button]:hidden`}
      />
      {text && (
        <button type="button" onClick={clear} className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 ${FOCUS}`} aria-label="Clear search">
          <TbX className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

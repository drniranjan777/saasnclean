import { named } from '../../i18n';
import { memo, useEffect, useRef, useState } from 'react';
import { HiTag } from 'react-icons/hi';
import {
  TbAdjustments, TbCheck, TbChevronLeft, TbChevronRight, TbCopy, TbDotsVertical, TbPencil, TbPlus, TbPrinter, TbTag, TbTrash, TbWashMachine,
} from 'react-icons/tb';
import GarmentPicture from './garmentPicture';
import { MAX_PRICE, cleanAmount, isAmount, paise, shortMoney } from './billMath';
import { FOCUS, useFloating } from './billParts';

/** The ⋮ menu of a garment; "Change service" opens the list of services in the same place */
function LineMenu({ garment, services, priceOf, onPick }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState('main'); // main | services
  const float = useFloating(open, () => setOpen(false));
  const toggle = () => { setPage('main'); setOpen(o => !o); };
  const rows = () => [...(float.panelRef.current?.querySelectorAll('[role^="menuitem"]:not([disabled])') || [])];

  useEffect(() => { if (float.placed) rows()[0]?.focus({ preventScroll: true }); }, [float.placed, page]);

  const onKeyDown = (e) => {
    const list = rows();
    const at = list.indexOf(document.activeElement);
    const go = (i) => { e.preventDefault(); list[(i + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(-1);
    else if (e.key === 'ArrowRight' && document.activeElement?.dataset.sub) { e.preventDefault(); setPage('services'); }
    else if (e.key === 'ArrowLeft' && page === 'services') { e.preventDefault(); setPage('main'); }
    else if (e.key === 'Tab') setOpen(false);
  };
  // Back to the button first, so a dialog opened from here gives the focus back to it
  const pick = (action, value) => { setOpen(false); float.buttonRef.current?.focus({ preventScroll: true }); onPick(action, value); };
  const row = (danger) => `w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left focus:outline-none disabled:opacity-50 ${danger ? 'text-red-600 hover:bg-red-50 focus:bg-red-50' : 'text-slate-700 hover:bg-slate-50 focus:bg-slate-100'}`;
  const item = (action, label, Icon, danger) => (
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(action)} className={row(danger)}>
      <Icon className="w-[18px] h-[18px] flex-shrink-0 opacity-75" aria-hidden="true" />{label}
    </button>
  );

  return (
    <>
      <button
        ref={float.buttonRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More for ${named(garment.name)}${garment.tag ? `, tag ${garment.tag}` : ''}`}
        className={`w-8 h-9 flex items-center justify-center flex-shrink-0 rounded-lg text-secondary hover:bg-slate-100 ${FOCUS}`}
      >
        <TbDotsVertical className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
      </button>
      {open && (
        <div ref={float.panelRef} data-pos-float role="menu" aria-label={named(garment.name)} style={float.style} onKeyDown={onKeyDown} className="fixed z-50 w-60 overflow-y-auto overscroll-contain bg-white rounded-xl shadow-lg border border-slate-200 py-1">
          {page === 'main' ? (
            <>
              {item('details', 'Colour, size & note…', TbAdjustments)}
              {item('several', 'Add several more…', TbPlus)}
              {item('discount', 'Discount on this garment…', TbTag)}
              {services.length > 0 && (
                <button type="button" role="menuitem" tabIndex={-1} data-sub="services" aria-haspopup="menu" onClick={() => setPage('services')} className={row()}>
                  <TbWashMachine className="w-[18px] h-[18px] flex-shrink-0 opacity-75" aria-hidden="true" /><span className="flex-1">Change service</span><TbChevronRight className="rtl:-scale-x-100 w-4 h-4" aria-hidden="true" />
                </button>
              )}
              {item('tag', garment.printedSeq ? 'Print this tag again' : 'Print this tag', TbPrinter)}
              <div role="separator" className="my-1 border-t border-slate-100" />
              {item('remove', 'Remove', TbTrash, true)}
            </>
          ) : (
            <>
              <button type="button" role="menuitem" tabIndex={-1} onClick={() => setPage('main')} className={`${row()} font-semibold`}>
                <TbChevronLeft className="rtl:-scale-x-100 w-[18px] h-[18px]" aria-hidden="true" />Change service
              </button>
              <div role="separator" className="my-1 border-t border-slate-100" />
              {services.map((s) => {
                const price = garment.itemId ? priceOf(garment.itemId, s.id) : null;
                const current = garment.serviceId === s.id;
                // No price for a catalogue item means the store doesn't offer it with that service
                const offered = !garment.itemId || price !== null || current;
                return (
                  <button key={s.id} type="button" role="menuitemradio" aria-checked={current} tabIndex={-1} disabled={!offered} onClick={() => pick('service', s.id)} className={row()}>
                    <TbCheck className={`w-[18px] h-[18px] flex-shrink-0 text-primary ${current ? '' : 'invisible'}`} aria-hidden="true" />
                    <span className="flex-1 truncate">{named(s.name)}</span>
                    <span className="text-xs text-slate-600 tabular-nums">{!offered ? (s.prices?.[garment.itemId]?.notSet ? 'Price not set' : 'Not offered') : price !== null && !garment.priceEdited ? shortMoney(paise(price)) : ''}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </>
  );
}

/** "Tag #1048-01". On a small laptop the word goes (the icon says it), so the number is never cut off. */
const tagLine = (garment) => {
  const tag = garment.tag || (garment.pending ? `#…-${String(garment.seq).padStart(2, '0')}` : null);
  return tag ? <><span className="lg:max-xl:sr-only">Tag </span>{tag}</> : 'Tag number when saved';
};

const PRICE_BOX = 'flex items-center h-9 flex-shrink-0 rounded-lg border bg-white text-sm font-bold text-secondary tabular-nums';
const PRICE_WIDTH = 'w-[6.5rem] lg:max-xl:w-[5.5rem]';
// Wider for a price like ₹1,250.50: an amount is never cut off, the garment's name gives way
const PRICE_MIN_WIDTH = 'min-w-[6.5rem] lg:max-xl:min-w-[5.5rem]';
const CHOSEN = 'border-primary ring-1 ring-primary';

/** The price while it is being changed. Enter or leaving the box keeps it, Esc doesn't. onBad: is it not an amount? */
function PriceInput({ price, label, onBad, onSave, onClose }) {
  const [text, setText] = useState(String(price));
  const [bad, setBad] = useState(false);
  const ref = useRef(null);
  // Selected, so the new price is simply typed over the old one
  useEffect(() => { ref.current.focus(); ref.current.select(); }, []);
  useEffect(() => () => onBad(false), []); // closed: nothing wrong any more

  const mark = (wrong) => { setBad(wrong); onBad(wrong); };
  const commit = () => {
    if (!isAmount(text)) { mark(true); return; }
    onSave(text);
    onClose();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  return (
    <span className={`${PRICE_BOX} ${PRICE_WIDTH} pl-2.5 ${bad ? 'border-red-500 ring-1 ring-red-500' : CHOSEN}`}>
      ₹
      <input
        ref={ref}
        value={text}
        inputMode="decimal"
        aria-label={label}
        aria-invalid={bad || undefined}
        title={bad ? `Enter a price from 0 to ${MAX_PRICE.toLocaleString('en-IN')}` : undefined}
        onChange={(e) => { setText(cleanAmount(e.target.value)); if (bad) mark(false); }}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className="w-full min-w-0 h-full pr-2 bg-transparent focus:outline-none"
      />
    </span>
  );
}

/**
 * One garment on the bill: picture, name, its tag number, its price (click to change it), Copy and the ⋮ menu.
 * note: the small line under the tag (service, colour, size, remark); serviceGone: its service was switched off.
 * A price that isn't an amount keeps the box open and is reported through onBadPrice, so the bill isn't paid with it.
 */
function BillLine({ garment, item, note, serviceGone, selected, editing, services, priceOf, onSelect, onEdit, onPrice, onBadPrice, onCopy, onMenu }) {
  const key = garment.key;
  const price = shortMoney(paise(garment.price));
  const lineName = `${named(garment.name)}${garment.tag ? `, tag ${garment.tag}` : ''}`;

  return (
    <li
      data-line={key}
      aria-current={selected ? 'true' : undefined}
      onMouseDown={() => onSelect(key)}
      // The keys (E, +, −) work on the selected line, so Tab selects the line it reaches. Only Tab: after a click on
      // Copy the focus stays on this line while the copy is the selected one.
      onFocus={(e) => { if (e.target.matches(':focus-visible')) onSelect(key); }}
      className="flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 min-[1580px]:gap-x-4 gap-y-1.5 px-2.5 py-1.5 min-h-[3.5rem] border-b border-[#E3E9F1] last:border-b-0"
    >
      <GarmentPicture item={item} className="w-10 h-10" />
      {/* As wide as the tag line at least; the name and the note (w-0 min-w-full) are cut to what there is */}
      <div className="flex-1 min-w-min">
        <p className="w-0 min-w-full font-bold text-secondary text-sm leading-tight truncate" title={named(garment.name)}>{named(garment.name)}</p>
        <p className="flex items-center gap-1.5 text-[13px] leading-snug text-slate-700 min-w-0">
          {garment.printedSeq
            ? <HiTag className="w-4 h-4 flex-shrink-0 text-primary" aria-hidden="true" />
            : <TbTag className="w-4 h-4 flex-shrink-0 text-primary" aria-hidden="true" />}
          <span className={`${garment.tag || garment.pending ? 'whitespace-nowrap' : ''} tabular-nums`} title={garment.printedSeq ? 'Tag printed' : undefined}>{tagLine(garment)}</span>
          {garment.printedSeq && <span className="sr-only">Tag printed</span>}
        </p>
        {(note || serviceGone || garment.discount > 0) && (
          <p className="w-0 min-w-full text-xs leading-snug text-slate-600 truncate" title={note || undefined}>
            {serviceGone && <span className="font-semibold text-amber-800">Service not offered any more{note || garment.discount > 0 ? ' · ' : ''}</span>}
            {garment.discount > 0 && <span className="font-semibold text-primary-dark">{shortMoney(paise(garment.discount))} off{note ? ' · ' : ''}</span>}
            {note}
          </p>
        )}
      </div>

      <div className="order-last sm:order-none w-full sm:w-auto pl-[3.125rem] sm:pl-0 flex items-center gap-2 min-[1580px]:gap-3 flex-shrink-0">
        {editing ? (
          <PriceInput price={garment.price} label={`Price of ${lineName}`} onBad={(bad) => onBadPrice(key, bad)} onSave={(value) => onPrice(key, value)} onClose={() => onEdit(null)} />
        ) : (
          <button type="button" onClick={() => onEdit(key)} aria-label={`Price ${price}. Change the price of ${lineName}`} title="Change the price (E)" className={`${PRICE_BOX} ${PRICE_MIN_WIDTH} ${selected ? CHOSEN : 'border-[#D9E1EC] hover:border-primary/60'} ${FOCUS}`}>
            <span className="flex-1 pl-2.5 pr-2 text-left whitespace-nowrap">{price}</span>
            <span aria-hidden="true" className="h-full px-2 flex items-center border-l border-[#E3E9F1]"><TbPencil className="w-4 h-4" strokeWidth={1.75} /></span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onCopy(key)}
          aria-label={`Copy ${lineName}`}
          title="Copy: the same garment again (+)"
          className={`flex items-center justify-center gap-2 h-9 min-w-[2.25rem] px-2 rounded-lg border border-[#D9E1EC] bg-white text-[13px] font-medium text-secondary hover:border-primary/60 hover:bg-slate-50 ${FOCUS}`}
        >
          <TbCopy className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
          {/* A price like ₹1,250.50 needs its room */}
          <span className={`lg:hidden ${price.length > 5 ? 'min-[1800px]:inline' : '2xl:inline'}`}>Copy</span>
        </button>
      </div>
      <LineMenu garment={garment} services={services} priceOf={priceOf} onPick={(action, value) => onMenu(key, action, value)} />
    </li>
  );
}

export default memo(BillLine);

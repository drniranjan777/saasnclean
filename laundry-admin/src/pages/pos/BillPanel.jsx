import { country, tServer, named } from '../../i18n';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TbAlertTriangle, TbHanger, TbNote, TbPencil, TbPlayerPause, TbPrinter, TbTag, TbX } from 'react-icons/tb';
import BillLine from './BillLine';
import CustomerBox from './CustomerBox';
import GarmentDialog, { AddSeveralDialog } from './GarmentDialog';
import WeightDialog from './WeightDialog';
import PaymentPicker from './PaymentPicker';
import ReadyBy from './ReadyBy';
import SavedPanel from './SavedPanel';
import { heldText } from './HeldBills';
import { MAX_GARMENTS, cleanAmount, discountLabel, gstLabel, money, paise, shortMoney, weightText } from './billMath';
import { ConfirmDialog, FOCUS, INPUT, Kbd, countOf } from './billParts';
import { isElsewhere } from './useBill';

const link = `inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:text-primary-dark hover:underline rounded ${FOCUS}`;

/** ₹ or % off the whole bill */
function DiscountEditor({ discount, inputRef, onChange, onDone, onRemove }) {
  const tooMuch = discount.type === 'percent' && Number(discount.value) > 100;
  const onKeyDown = (e) => {
    if (!['Enter', 'Escape'].includes(e.key) || e.ctrlKey || e.metaKey || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    onDone();
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700" onKeyDown={onKeyDown}>
      <span id="pos-discount">Discount</span>
      <span role="group" aria-label="Discount in" className="inline-flex rounded-lg border border-[#C9D4E2] overflow-hidden">
        {[['amount', '₹', 'Rupees'], ['percent', '%', 'Percent']].map(([type, sign, name]) => (
          <button
            key={type}
            type="button"
            aria-label={name}
            aria-pressed={discount.type === type}
            onClick={() => { onChange({ ...discount, type }); inputRef.current?.focus(); }}
            className={`w-9 h-9 font-bold ${discount.type === type ? 'bg-primary text-white' : 'bg-white text-slate-700 hover:bg-slate-50'} focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary`}
          >
            {sign}
          </button>
        ))}
      </span>
      <input
        ref={inputRef}
        autoFocus
        value={discount.value}
        inputMode="decimal"
        placeholder="0"
        aria-labelledby="pos-discount"
        aria-invalid={tooMuch || undefined}
        onChange={(e) => onChange({ ...discount, value: cleanAmount(e.target.value) })}
        className={`w-24 h-9 px-2.5 text-sm tabular-nums ${INPUT} ${tooMuch ? '!border-red-500' : ''}`}
      />
      <button type="button" onClick={onDone} className={`h-9 px-3 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark ${FOCUS}`}>Done</button>
      <button type="button" onClick={onRemove} className={`h-9 px-2 font-medium text-red-600 hover:underline rounded ${FOCUS}`}>Remove</button>
      {tooMuch && <span role="alert" className="text-red-600">At most 100%</span>}
    </div>
  );
}

/** What happened to the bill: saved or taken over on another screen, or moved to a new number */
function Notice({ notice, onNewBill, onDismiss }) {
  const done = isElsewhere(notice);
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm text-amber-900">
      <TbAlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        {done ? (
          <>
            <p>{notice.type === 'taken' ? `${notice.message}. It can't be changed or saved here any more.` : notice.sent
              ? `Order #${notice.orderNumber} was saved before your last changes, with ${countOf(notice.sent.count, 'garment')} for ${money(notice.sent.total)}. Open the order to add the rest there.`
              : `This bill is already saved as order #${notice.orderNumber}. Anything changed here after that is not on the order.`}</p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
              {notice.orderId && <Link to={`/billing/${notice.orderId}`} className={`underline rounded ${FOCUS}`}>Open order #{notice.orderNumber}</Link>}
              <button type="button" onClick={onNewBill} className={`underline rounded ${FOCUS}`}>Start a new bill</button>
            </p>
          </>
        ) : <p>This bill is now #{notice.to}. The tags printed with #{notice.from} no longer match: take them off and print the tags again.</p>}
      </div>
      {!done && <button type="button" onClick={onDismiss} aria-label="Close this message" className={`p-0.5 rounded ${FOCUS}`}><TbX className="w-4 h-4" aria-hidden="true" /></button>}
    </div>
  );
}

const Row = ({ label, value, title }) => (
  <div className="flex items-baseline justify-between gap-3 text-sm leading-6 text-secondary" title={title}>
    <dt>{label}</dt><dd className="tabular-nums">{value}</dd>
  </div>
);

/**
 * The right card: the current bill, or the order just saved. Everything it changes goes through bill.actions.
 * onPay, onHold and onPrintTags(keys?) are the page's, as the keyboard uses them too (they check the bill first).
 * Ref: focusCustomer(), focusProblem(problem), editPrice(key), copy(key), remove(key), hasBadPrice(), undecided().
 */
const BillPanel = forwardRef(function BillPanel({
  bill, catalogue, storeId, held, labelSize, onLabelSize, paperSize, onPaperSize, onPay, onHold, onPrintTags, onPrintInvoice, onOpenHeld, onSay, className = '',
}, ref) {
  const { actions, garments, totals, customer, busy, locked } = bill;
  const { services, itemById, priceFor, config } = catalogue;
  const [editing, setEditing] = useState(null); // key of the garment whose price is being changed
  const [dialog, setDialog] = useState(null); // { type: 'details' | 'several' | 'remove' | 'clear', key?, focus? }
  const [noteOpen, setNoteOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const badPrices = useRef(new Set()); // price boxes holding something that isn't a price
  const pointed = useRef(null); // the line just chosen with the mouse
  const customerRef = useRef(null);
  const listRef = useRef(null);
  const advanceRef = useRef(null);
  const discountRef = useRef(null);
  const readyRef = useRef(null);
  const latest = useRef(bill);
  latest.current = bill;
  const printTags = useRef(null);
  printTags.current = onPrintTags;
  const count = garments.length;

  // A new bill starts with nothing open
  useEffect(() => { setEditing(null); setDialog(null); setNoteOpen(false); setDiscountOpen(false); }, [bill.billNo]);

  // Keep the selected line in view, moving only the list (never the page: on a phone the items are above the bill)
  useEffect(() => {
    const byMouse = pointed.current === bill.selectedKey;
    pointed.current = null;
    if (byMouse) return; // it is under the mouse already: moving it would make the click miss its button
    const list = listRef.current;
    const line = list?.querySelector(`[data-line="${bill.selectedKey}"]`);
    if (!line) return;
    if (line.offsetTop < list.scrollTop) list.scrollTop = line.offsetTop;
    else if (line.offsetTop + line.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = line.offsetTop + line.offsetHeight - list.clientHeight;
  }, [bill.selectedKey, count]);

  // What the lines call: the same functions on every render, so only the lines that changed are drawn again
  const onBadPrice = useCallback((key, bad) => { if (bad) badPrices.current.add(key); else badPrices.current.delete(key); }, []);
  const onSelect = useCallback((key) => {
    if (key === latest.current.selectedKey) return;
    pointed.current = key;
    latest.current.actions.select(key);
  }, []);
  const onPrice = useCallback((key, price) => latest.current.actions.setPrice(key, price), []);
  const find = (key) => latest.current.garments.find(g => g.key === key);
  /** The price box; for clothes by weight (also an item that became one while the bill was on hold) the weight */
  const itemsRef = useRef(itemById);
  itemsRef.current = itemById;
  const editPrice = useCallback((key) => {
    const g = find(key);
    if (g && (g.kg || itemsRef.current.get(g.itemId)?.perKg)) setDialog({ type: 'weight', key });
    else setEditing(key);
  }, []);
  const remove = useCallback((key) => {
    const g = find(key);
    if (!g) return;
    if (g.printedSeq) { setDialog({ type: 'remove', key }); return; } // the tag is on the garment: ask first
    if (latest.current.actions.remove(key)) onSay(`Removed ${named(g.name)}`);
  }, [onSay]);
  const copy = useCallback((key) => {
    const g = find(key);
    if (g && latest.current.actions.copy(key)) onSay(`Added another ${named(g.name)}`);
  }, [onSay]);
  const onMenu = useCallback((key, action, value) => {
    const { actions: act } = latest.current;
    if (action === 'details') setDialog({ type: 'details', key, focus: 'color' });
    else if (action === 'discount') setDialog({ type: 'details', key, focus: 'discount' });
    else if (action === 'several') setDialog({ type: 'several', key });
    else if (action === 'service') act.setService(key, value);
    else if (action === 'tag') printTags.current([key]);
    else if (action === 'remove') remove(key);
  }, [remove]);

  useImperativeHandle(ref, () => ({
    focusCustomer: () => customerRef.current?.focus(),
    editPrice: (key) => { if (find(key)) editPrice(key); },
    copy,
    remove,
    /** Is a price box holding something that isn't a price? Then the cursor goes there. */
    hasBadPrice: () => {
      const [key] = badPrices.current;
      if (key === undefined) return false;
      listRef.current?.querySelector(`[data-line="${key}"] input`)?.focus();
      return true;
    },
    /** The customer on the bill, when somebody else is being searched for */
    undecided: () => customerRef.current?.undecided() || null,
    focusProblem: ({ field, key }) => {
      if (['customer', 'name', 'phone'].includes(field)) customerRef.current?.focusField(field);
      else if (field === 'advance') advanceRef.current?.focus();
      else if (field === 'discount') { setDiscountOpen(true); setTimeout(() => discountRef.current?.focus(), 0); }
      else if (field === 'ready') readyRef.current?.open();
      else if (field === 'service') actions.select(key);
    },
  }));

  const defaultService = services.find(s => s.isDefault)?.id || services[0]?.id || null;
  const mixed = useMemo(() => new Set(garments.map(g => g.serviceId)).size > 1, [garments]);
  /** "Dry Cleaning · Blue · L · stain on collar"; the service only when it isn't the obvious one */
  const noteOf = (g) => [
    g.kg > 0 && (g.kgRate === null ? weightText(g) : `${weightText(g)} × ${shortMoney(paise(g.kgRate))}`),
    (mixed || g.serviceId !== defaultService) && named(services.find(s => s.id === g.serviceId)?.name), tServer(g.color), g.size, g.remarks,
  ].filter(Boolean).join(' · ');

  const card = `flex flex-col min-w-0 lg:min-h-0 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 [@media(max-height:800px)]:pt-3 ${className}`;
  const strip = held.held + held.open > 0 && (
    <div className="flex-shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-slate-100 text-sm text-slate-700">
      <span className="flex items-center gap-2 min-w-0"><TbPlayerPause className="w-4 h-4 flex-shrink-0" aria-hidden="true" /><span className="truncate">{heldText(held)}</span></span>
      <button type="button" onClick={onOpenHeld} className={`font-semibold text-primary-dark hover:underline rounded ${FOCUS}`}>View</button>
    </div>
  );

  if (bill.saved) {
    return (
      <section aria-label="Saved bill" className={card}>
        {strip}
        <SavedPanel
          order={bill.saved}
          busy={busy}
          paperSize={paperSize}
          onPaperSize={onPaperSize}
          labelSize={labelSize}
          onLabelSize={onLabelSize}
          onPrintInvoice={onPrintInvoice}
          onPrintTags={() => actions.printSavedTags(labelSize)}
          onNewBill={actions.newBill}
        />
      </section>
    );
  }

  const target = dialog?.key === undefined ? null : garments.find(g => g.key === dialog.key);
  const closeDialog = () => setDialog(null);
  const hasDiscount = totals.discount > 0;
  const done = isElsewhere(bill.notice); // nothing more can be done with it here
  const printedCount = garments.filter(g => g.printedSeq).length;
  // The header keeps to one row: its sizes follow the width of the card (@container), not of the window
  const headButton = 'inline-flex items-center gap-1.5 h-9 px-2 [@container(min-width:34rem)]:px-3 rounded-lg border bg-white text-[13px] whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <section aria-labelledby="pos-bill-title" className={card}>
      {/* While the bill is being sent nothing on it can change: what was on screen is what is saved */}
      <fieldset disabled={locked} className="contents">
        <header className="flex-shrink-0 flex flex-wrap items-center gap-x-2 gap-y-2 [container-type:inline-size]">
          <h2 id="pos-bill-title" className="text-lg [@container(min-width:34rem)]:text-[22px] leading-tight font-extrabold tracking-tight text-secondary whitespace-nowrap">Current bill</h2>
          <span className="px-2 py-1 rounded-lg bg-[#CDF2E7] text-primary-dark text-xs font-semibold whitespace-nowrap">{countOf(count, 'item')}</span>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" disabled={!count || done} onClick={onHold} title={count ? 'Hold this bill and start another (F6)' : 'Add a garment first'} className={`${headButton} border-[#D9E1EC] font-medium text-secondary hover:bg-slate-50 ${FOCUS}`}>
              <TbPlayerPause className="w-4 h-4 fill-current" aria-hidden="true" />{busy === 'hold' ? 'Holding…' : <span>Hold<span className="[@container(max-width:28rem)]:sr-only"> bill</span></span>}
            </button>
            <button type="button" disabled={!count || done || busy === 'tags'} onClick={() => onPrintTags()} title={count ? 'Print the tags now, before payment (F8)' : 'Add a garment first'} className={`${headButton} border-primary font-bold text-primary hover:bg-[#E2F7F2] ${FOCUS}`}>
              <TbPrinter className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />{count ? `Print ${countOf(count, 'tag')}` : 'Print tags'}
            </button>
          </div>
        </header>

        {/* On a short screen this part scrolls; the total, the payment method and Pay & print below it never do */}
        <div className="flex-1 min-h-0 mt-3 [@media(max-height:800px)]:mt-2.5 flex flex-col gap-2 lg:overflow-y-auto lg:-mx-1 lg:px-1 [scrollbar-width:thin]">
          {strip}
          {bill.notice && <div className="flex-shrink-0"><Notice notice={bill.notice} onNewBill={actions.clear} onDismiss={actions.dismissNotice} /></div>}
          <div className="flex-shrink-0">
            {/* key: the box forgets its search with the bill it was for */}
            <CustomerBox key={bill.billNo} ref={customerRef} customer={customer} storeId={storeId} onChange={(c) => actions.set({ customer: c })} />
          </div>

          {count > 0 ? (
            <ul
              ref={listRef}
              aria-label="Garments on this bill"
              // At least two lines stay visible when a longer list has to shrink
              className={`relative rounded-xl border border-[#E3E9F1] lg:overflow-y-auto [scrollbar-width:thin] ${count > 2 ? 'lg:min-h-[8.1rem]' : 'lg:flex-shrink-0'}`}
            >
              {garments.map(g => (
                <BillLine
                  key={g.key}
                  garment={bill.draft.status === 'loading' ? { ...g, pending: true } : g}
                  item={itemById.get(g.itemId) || g}
                  note={noteOf(g)}
                  serviceGone={Boolean(g.serviceId) && services.length > 0 && !services.some(s => s.id === g.serviceId)}
                  selected={g.key === bill.selectedKey}
                  editing={g.key === editing}
                  services={services}
                  priceOf={priceFor}
                  onSelect={onSelect}
                  onEdit={editPrice}
                  onPrice={onPrice}
                  onBadPrice={onBadPrice}
                  onCopy={copy}
                  onMenu={onMenu}
                />
              ))}
            </ul>
          ) : (
            <div className="flex-1 min-h-[8rem] flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-[#C9D4E2] px-4 py-4">
              <TbHanger className="w-9 h-9 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-1.5 text-sm font-semibold text-secondary">No garments yet</p>
              <p className="text-[13px] text-slate-600">Tap an item to add it<span className="hidden lg:inline">, or press <Kbd>1</Kbd> to <Kbd>9</Kbd></span></p>
            </div>
          )}

          <div className="flex-shrink-0 mt-auto space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
              <button type="button" onClick={() => setNoteOpen(true)} className={link}>
                <TbPencil className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />{bill.note ? 'Edit care notes' : 'Add care notes'}
              </button>
              <span aria-hidden="true" className="w-px h-5 bg-slate-300" />
              <button type="button" onClick={() => setDiscountOpen(true)} className={link}>
                <TbTag className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />{hasDiscount ? 'Edit discount' : 'Add discount'}
              </button>
              {count > 0 && !done && <button type="button" onClick={() => setDialog({ type: 'clear' })} title="Remove everything from this bill" className={`ml-auto text-[13px] text-slate-600 hover:text-red-600 hover:underline rounded ${FOCUS}`}>Clear</button>}
            </div>
            {noteOpen ? (
              <div className="flex items-start gap-2">
                <textarea
                  autoFocus
                  rows={2}
                  maxLength={500}
                  value={bill.note}
                  aria-label="Care notes for this order"
                  placeholder="For the whole order, e.g. no starch, hang the shirts"
                  onChange={(e) => actions.set({ note: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setNoteOpen(false); } }}
                  className={`flex-1 min-w-0 px-3 py-2 text-sm resize-none ${INPUT}`}
                />
                <button type="button" onClick={() => setNoteOpen(false)} className={`h-9 px-3 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark ${FOCUS}`}>Done</button>
              </div>
            ) : bill.note.trim() && (
              <p className="flex items-start gap-2 px-3 py-2 rounded-lg bg-slate-50 text-sm text-slate-700"><TbNote className="w-5 h-5 flex-shrink-0 text-slate-500" aria-hidden="true" /><span className="line-clamp-2 break-words min-w-0" title={bill.note}>{bill.note}</span></p>
            )}
            {discountOpen && (
              <DiscountEditor
                discount={bill.discount}
                inputRef={discountRef}
                onChange={(discount) => actions.set({ discount })}
                onDone={() => setDiscountOpen(false)}
                onRemove={() => { actions.set({ discount: { type: 'amount', value: '' } }); setDiscountOpen(false); }}
              />
            )}
            <ReadyBy ref={readyRef} ready={bill.ready} onChange={(ready) => actions.set({ ready })} />

            <dl className="px-1">
              <Row label="Subtotal" value={money(totals.subtotal)} />
              {hasDiscount && <Row label={discountLabel(bill.discount)} value={money(-totals.discount)} />}
              {totals.rate > 0 && <Row label={gstLabel(totals)} value={money(totals.tax)} title={country.tax.split ? `CGST ${money(totals.cgst)} + SGST ${money(totals.sgst)}` : undefined} />}
              {(!config || config.fallback) && <Row label="GST" value={config ? 'Not loaded' : 'Loading…'} />}
              {totals.roundOff !== 0 && <Row label="Round off" value={money(totals.roundOff)} />}
            </dl>
          </div>
        </div>

        {/* Always in view: nobody should take a UPI payment as Cash because the choice was below the edge */}
        <div className="flex-shrink-0">
          <dl className="mt-1 mb-2 pt-1 mx-1 border-t border-[#E3E9F1] flex items-center justify-between gap-3 text-secondary">
            <dt className="text-[15px] font-bold">Total</dt>
            <dd className="text-[22px] leading-tight font-bold tabular-nums">{money(totals.total)}</dd>
          </dl>
          <PaymentPicker key={bill.billNo} ref={advanceRef} payment={bill.payment} totalP={totals.total} onChange={(payment) => actions.set({ payment })} />
        </div>

        <button
          type="button"
          onClick={onPay}
          disabled={!count || done}
          title={count ? undefined : 'Add a garment first'}
          className={`relative flex-shrink-0 mt-3 w-full h-11 flex items-center justify-center gap-2 rounded-xl bg-primary text-white text-[15px] font-bold hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS} focus-visible:ring-offset-2`}
        >
          <TbPrinter className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          {busy === 'save' ? 'Saving…' : bill.payment.method === 'wallet' ? 'Save & print' : 'Pay & print'}
          <Kbd dark className="!hidden lg:!inline-flex absolute right-4 top-1/2 -translate-y-1/2">F9</Kbd>
        </button>
      </fieldset>

      {dialog?.type === 'details' && target && <GarmentDialog garment={target} focus={dialog.focus} onSave={(changes) => actions.updateGarment(target.key, changes)} onClose={closeDialog} />}
      {dialog?.type === 'weight' && target && <WeightDialog name={target.name} kg={target.kg} pieces={target.pieces} rate={target.kgRate ?? target.price} onSave={(w) => actions.setWeight(target.key, w)} onClose={closeDialog} />}
      {dialog?.type === 'several' && target && (
        <AddSeveralDialog garment={target} room={MAX_GARMENTS - count} onAdd={(n) => { if (actions.copy(target.key, n)) onSay(`Added ${n} more ${named(target.name)}`); }} onClose={closeDialog} />
      )}
      {dialog?.type === 'remove' && target && (
        <ConfirmDialog title={`Remove ${named(target.name)}?`} confirmLabel="Remove" onClose={closeDialog} onConfirm={() => { if (actions.remove(target.key)) onSay(`Removed ${named(target.name)}`); }}>
          <p>Tag {target.tag || 'of this garment'} is already printed. Remove it from the garment too.</p>
        </ConfirmDialog>
      )}
      {dialog?.type === 'clear' && (
        <ConfirmDialog title="Clear this bill?" confirmLabel="Clear bill" onClose={closeDialog} onConfirm={actions.clear}>
          <p>{countOf(count, 'garment')}, the customer and the notes are removed. To keep the bill for later, use Hold bill instead.</p>
          {printedCount > 0 && <p className="font-semibold">{countOf(printedCount, 'tag')} already printed: take {printedCount === 1 ? 'it' : 'them'} off the garments.</p>}
        </ConfirmDialog>
      )}
    </section>
  );
});

export default BillPanel;

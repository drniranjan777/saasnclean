import { named } from '../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { HiOutlineBuildingStorefront } from 'react-icons/hi2';
import { useLocations } from '../context/LocationContext';
import { can } from '../utils/roles';
import BillPanel from './pos/BillPanel';
import CataloguePanel from './pos/CataloguePanel';
import HeldBills, { useHeldBills } from './pos/HeldBills';
import ShortcutsDialog from './pos/ShortcutsDialog';
import TagLookupDialog from './pos/TagLookupDialog';
import WeightDialog from './pos/WeightDialog';
import { money, tagText } from './pos/billMath';
import { FOCUS, countOf, METHODS } from './pos/billParts';
import { isElsewhere, useBill } from './pos/useBill';
import { tagFromScan, useCatalogue } from './pos/useCatalogue';

const isTypingIn = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

// The whole area under the top bar is the page: the layout's padding is taken back for the pale blue background
const PAGE = '-m-4 lg:-m-6 p-4 lg:p-[18px] min-h-[calc(100%+2rem)] lg:min-h-[calc(100%+3rem)] bg-[#F0F5FB]';

/** The owner is on All stores: a bill needs one */
function StorePicker() {
  const { locations, setSelectedId } = useLocations();
  const active = locations.filter(l => l.isActive);
  return (
    <div className={PAGE}>
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h1 className="text-xl sm:text-[22px] font-extrabold tracking-tight text-secondary">Which store are you billing for?</h1>
        <p className="text-sm text-slate-600 mt-1">The bill uses that store's prices and invoice numbers. You can change the store in the top bar at any time.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
          {active.map(l => (
            <button
              key={l.id}
              type="button"
              onClick={() => setSelectedId(l.id)}
              className={`flex items-center gap-3 text-left p-4 border border-[#D9E1EC] rounded-xl hover:border-primary hover:shadow-md ${FOCUS}`}
            >
              <span className="w-11 h-11 rounded-xl bg-[#E2F7F2] text-primary-dark flex items-center justify-center flex-shrink-0"><HiOutlineBuildingStorefront className="w-6 h-6" aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block font-semibold text-secondary truncate">{l.name}</span>
                <span className="block text-xs text-slate-600 truncate">{[l.code, l.city].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          ))}
          {active.length === 0 && <p className="text-sm text-slate-600">No active stores. Add one on the Locations page.</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * The counter of one store: items on the left, the bill on the right. This component holds what both sides share
 * (the service, print sizes, dialogs) and the keyboard; the bill itself lives in useBill.
 */
function Counter({ storeId }) {
  const { role } = useLocations();
  const catalogue = useCatalogue(storeId);
  const { services, config, priceFor, priceNotSet, reload } = catalogue;
  const [picked, setPicked] = useState(null);
  const service = services.find(s => s.id === picked) || services.find(s => s.isDefault) || services[0] || null;
  const serviceId = service?.id || null;

  const bill = useBill({
    storeId,
    config: config?.fallback ? null : config, // without the store's settings the prices and the total may be wrong
    services,
    priceFor,
    serviceId,
    onServiceChange: setPicked,
  });
  const { actions } = bill;
  const held = useHeldBills(storeId, isElsewhere(bill.notice) ? null : bill.draft.id);

  const [dialog, setDialog] = useState(null); // 'shortcuts' | 'held' | { tag } | { weigh, serviceId, price }
  const [paperSize, setPaperSize] = useState(''); // '' = the store's own; kept from bill to bill
  const [labelSize, setLabelSize] = useState('');
  const [said, setSaid] = useState({ n: 0, text: '' });
  const say = useCallback((text) => setSaid(was => ({ n: was.n + 1, text })), []);
  const catalogueRef = useRef(null);
  const panelRef = useRef(null);
  const billTop = useRef(null);
  const closeDialog = () => setDialog(null);

  // On a phone the bar with the total leads to the bill, so it goes away once the bill is on screen
  const [billSeen, setBillSeen] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const watch = new IntersectionObserver(([entry]) => setBillSeen(entry.isIntersecting), { rootMargin: '0px 0px -40% 0px' });
    watch.observe(billTop.current);
    return () => watch.disconnect();
  }, []);

  const addItem = (item) => {
    const price = priceFor(item, serviceId);
    if (price === null && priceNotSet(item, serviceId)) {
      toast.error(can(role, 'catalogue')
        ? `The price of ${named(item.name)} for ${named(service?.name) || 'this service'} is not set yet. Set it in Services, under Prices.`
        : `The price of ${named(item.name)} for ${named(service?.name) || 'this service'} is not set yet. Please ask the owner to set it.`);
      return;
    }
    if (price === null) { toast.error(`${named(item.name)} is not offered for ${named(service?.name) || 'this service'}`); return; }
    if (item.perKg) { setDialog({ weigh: item, serviceId, price }); return; }
    actions.add(item, serviceId, price);
  };
  const countOnBill = (itemId) => bill.garments.filter(g => g.itemId === itemId && g.serviceId === serviceId).length;

  const onScanTag = (tag) => {
    // A tag of the bill on screen isn't an order yet, so the server wouldn't know it
    const mine = bill.draft.orderNumber && bill.garments.find(g => tagFromScan(tagText(bill.draft.orderNumber, g.seq), config || {}) === tag);
    if (!mine) { setDialog({ tag }); return; }
    setDialog(null);
    actions.select(mine.key);
    toast(`Tag ${mine.tag} is on this bill: ${mine.name}`);
  };

  const stop = (message) => { toast.error(message, { id: 'pos-problem' }); return false; };
  /** A price still being typed counts (a shortcut doesn't leave its box); false when it isn't a price */
  const pricesDone = () => {
    const at = document.activeElement;
    if (at?.closest?.('[data-line]')) at.blur();
    return !panelRef.current?.hasBadPrice() || stop('Enter a valid price first');
  };
  /** Not while another customer is being looked up: the bill would still go to the one before */
  const customerDone = () => {
    const was = panelRef.current?.undecided();
    if (!was) return true;
    panelRef.current.focusProblem({ field: 'customer' });
    return stop(`Choose the customer from the list, or press Cancel to keep ${was.name}`);
  };
  const hold = () => { if (pricesDone() && customerDone()) actions.hold(); };
  // Both open a print window, which is only allowed inside the click or key press: nothing is awaited before them
  const printTags = (keys) => { if (pricesDone()) actions.printTags({ keys, size: labelSize }); };
  const pay = async () => {
    if (!pricesDone() || !customerDone()) return;
    const problem = await actions.pay({ paperSize });
    if (!problem) return;
    stop(problem.message);
    if (problem.field === 'garments') catalogueRef.current?.focusSearch();
    else if (problem.field === 'config') reload();
    else panelRef.current?.focusProblem(problem);
  };
  const printInvoice = () => {
    if (bill.saved?.invoiceId) actions.printSavedInvoice(paperSize);
    else window.print(); // no invoice was issued: the browser receipt
  };

  // ===== Keyboard (the list for the staff is in ShortcutsDialog) =====
  const onKey = useRef(null);
  onKey.current = (e) => {
    if (e.defaultPrevented) return; // a field or menu used the key
    if (document.querySelector('[aria-modal="true"]')) {
      if (dialog === 'shortcuts' && e.key === '?') { e.preventDefault(); closeDialog(); }
      return;
    }
    const typing = isTypingIn(e.target);
    const ctrl = e.ctrlKey || e.metaKey;
    const use = (fn) => { e.preventDefault(); if (!e.repeat) fn(); }; // holding a key down does it once
    const saved = bill.saved;

    if (e.key === 'F2' || (e.key === '/' && !typing)) { use(() => catalogueRef.current?.focusSearch()); return; }
    if (e.key === 'F4') { use(() => {
        if (!saved) { panelRef.current?.focusCustomer(); return; }
        actions.newBill();
        setTimeout(() => panelRef.current?.focusCustomer(), 0); // once the new bill is drawn
      }); return; }
    if (e.key === 'F9' || (e.key === 'Enter' && ctrl)) {
      // The second press of a double F9 must not close what the first one just saved
      use(() => { if (!saved) pay(); else if (Date.now() - saved.at > 800) actions.newBill(); });
      return;
    }
    if (e.key === 'F6') { use(() => { if (!saved) hold(); }); return; }
    if (e.key === 'F8') { use(() => { if (saved) actions.printSavedTags(labelSize); else printTags(); }); return; }

    // By the key's place, not its character: Alt changes that on some keyboards (Option on a Mac)
    const method = e.altKey && !ctrl && METHODS[Number(/^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1]) - 1];
    if (method) {
      use(() => { if (!saved) actions.set({ payment: { ...bill.latest().payment, method: method.value } }); });
      return;
    }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); actions.selectStep(e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.key === 'Escape') {
      if (!catalogueRef.current?.escape() && typing) e.target.blur();
      return;
    }

    // Plain keys: not while typing, nor while a menu or the date picker has the keyboard
    if (typing || ctrl || e.altKey || document.querySelector('[data-pos-float]')) return;
    if (e.key === '?') { use(() => setDialog('shortcuts')); return; }
    if (e.key === '[' || e.key === ']') { e.preventDefault(); catalogueRef.current?.stepCategory(e.key === '[' ? -1 : 1); return; }
    if (e.key === '{' || e.key === '}') { e.preventDefault(); catalogueRef.current?.stepService(e.key === '{' ? -1 : 1); return; }
    if (/^[1-9]$/.test(e.key)) { use(() => catalogueRef.current?.addNth(Number(e.key))); return; }

    const letter = e.key.toLowerCase();
    if (saved) {
      // Enter on a focused button or link is that one's own click
      if (e.key === 'Enter' ? !['BUTTON', 'A'].includes(e.target.tagName) : letter === 'n') use(() => { if (Date.now() - saved.at > 800) actions.newBill(); });
      else if (letter === 'p') use(printInvoice);
      else if (letter === 't') use(() => actions.printSavedTags(labelSize));
      return;
    }
    const selected = bill.latest().selectedKey;
    if (selected === null) return;
    if (e.key === '+' || e.key === '=') use(() => panelRef.current?.copy(selected));
    else if (['-', '_', 'Delete', 'Backspace'].includes(e.key)) use(() => panelRef.current?.remove(selected));
    else if (letter === 'e') use(() => panelRef.current?.editPrice(selected));
  };
  useEffect(() => {
    const listen = (e) => onKey.current?.(e);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const count = bill.garments.length;
  return (
    <div className={`${PAGE} lg:h-[calc(100%+3rem)]`}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,61fr)_minmax(420px,39fr)] lg:grid-rows-[minmax(0,1fr)] gap-3 lg:h-full">
        <CataloguePanel
          ref={catalogueRef}
          catalogue={catalogue}
          serviceId={serviceId}
          onServiceChange={setPicked}
          countOf={countOnBill}
          onAdd={addItem}
          onCustom={(garment) => actions.addCustom(garment, serviceId)}
          onOpenShortcuts={() => setDialog('shortcuts')}
          onScanTag={onScanTag}
          canAddCategory={can(role, 'catalogue')}
          className="lg:h-full"
        />
        <div ref={billTop} className="min-w-0 lg:min-h-0 scroll-mt-4">
          <BillPanel
            ref={panelRef}
            bill={bill}
            catalogue={catalogue}
            storeId={storeId}
            held={held}
            labelSize={labelSize}
            onLabelSize={setLabelSize}
            paperSize={paperSize}
            onPaperSize={setPaperSize}
            onPay={pay}
            onHold={hold}
            onPrintTags={printTags}
            onPrintInvoice={printInvoice}
            onOpenHeld={() => setDialog('held')}
            onSay={say}
            className="lg:h-full"
          />
        </div>
      </div>

      {/* Tablet / phone: the bill is below the items, so the total stays in view */}
      {count > 0 && !billSeen && (
        <div className="lg:hidden sticky -bottom-4 z-10 -mx-4 -mb-4 mt-4 px-4 py-2.5 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(6,44,90,0.08)] flex items-center gap-3 text-secondary">
          <p className="flex-1 min-w-0 truncate text-sm">{countOf(count, 'item')} · <b className="text-lg font-bold tabular-nums">{money(bill.totals.total)}</b></p>
          <button type="button" onClick={() => billTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className={`h-10 px-4 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark ${FOCUS}`}>View bill</button>
        </div>
      )}

      {/* A new element each time, so the same words twice are read out twice (the items side says what was added) */}
      <div aria-live="polite" className="sr-only"><span key={said.n}>{said.text}</span></div>

      {dialog === 'shortcuts' && <ShortcutsDialog onClose={closeDialog} />}
      {dialog === 'held' && <HeldBills list={held} currentCount={isElsewhere(bill.notice) ? 0 : count} onResume={actions.resume} onClose={closeDialog} />}
      {dialog?.weigh && <WeightDialog adding name={dialog.weigh.name} rate={dialog.price} onSave={(w) => { if (actions.addWeighed(dialog.weigh, dialog.serviceId, w, dialog.price)) say(`Added ${named(dialog.weigh.name)}`); }} onClose={closeDialog} />}
      {dialog?.tag && <TagLookupDialog tag={dialog.tag} bills={held.bills} onScan={(text) => onScanTag(tagFromScan(text, config || {}) || text.toUpperCase())} onOpenHeld={() => setDialog('held')} onClose={closeDialog} />}
    </div>
  );
}

/** New bill for a walk-in customer. Bills belong to a store: the branch's own, or the one the owner picked. */
export default function PosPage() {
  const { selectedId: storeId } = useLocations();
  return storeId ? <Counter key={storeId} storeId={storeId} /> : <StorePicker />;
}

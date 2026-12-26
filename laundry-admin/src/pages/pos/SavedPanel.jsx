import { country, ltr, tServer, named } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TbAlertTriangle, TbCheck, TbPrinter, TbTag } from 'react-icons/tb';
import api from '../../api/axios';
import InvoicePrint from '../../components/InvoicePrint';
import { LABEL_SIZES, PAPER_SIZES } from '../../utils/billing';
import { money, paise } from './billMath';
import { FOCUS, INPUT, Kbd, countOf } from './billParts';

/** Receipt header: the store's own address, phone and GSTIN over the business-wide GST settings */
const receiptSettings = (gst, store) => {
  if (!store) return gst;
  const address = (country.regions ? [store.addressLine, store.pincode, store.city] : [store.addressLine, store.city, store.pincode]).filter(Boolean).join(', ');
  return {
    ...gst,
    businessName: gst?.businessName ? `${gst.businessName} - ${store.name}` : store.name,
    businessAddress: address || gst?.businessAddress,
    businessPhone: store.phone || gst?.businessPhone,
    gstin: store.gstin || gst?.gstin,
  };
};

const Warning = ({ children }) => (
  <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm text-amber-900">
    <TbAlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" /><span>{children}</span>
  </p>
);

/** A print button with the size it prints in */
function PrintRow({ primary = false, icon: Icon, label, keyCap, disabled = false, onPrint, size, onSize, sizes, storeDefault, sizeLabel }) {
  const tone = primary ? 'bg-primary text-white hover:bg-primary-dark' : 'border border-[#C9D4E2] bg-white text-secondary hover:bg-slate-50';
  return (
    <div className="flex gap-2">
      <button type="button" disabled={disabled} onClick={onPrint} className={`flex-1 min-w-0 h-10 flex items-center justify-center gap-2.5 rounded-xl text-sm font-bold disabled:opacity-50 ${tone} ${FOCUS}`}>
        <Icon className="w-5 h-5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />{label}<Kbd dark={primary} className="hidden lg:inline-flex">{keyCap}</Kbd>
      </button>
      <select value={size} onChange={(e) => onSize(e.target.value)} aria-label={sizeLabel} className={`w-32 px-2 text-[13px] !rounded-xl ${INPUT}`}>
        <option value="">{storeDefault}</option>
        {sizes.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/**
 * Shown in place of the bill once it is saved: what was saved, the prints, and the way to the next bill.
 * order: the create-order answer plus count, tagsPrinted, tagNote and printNote (see useBill).
 */
export default function SavedPanel({ order, busy, paperSize, onPaperSize, labelSize, onLabelSize, onPrintInvoice, onPrintTags, onNewBill }) {
  const { booking = {}, payment } = order;
  const boxRef = useRef(null);
  const [gst, setGst] = useState(null); // only the browser receipt needs the business details
  const noInvoice = !order.invoiceId;
  // The server never invoices a total of nothing; the number it set aside for the order would point to no invoice
  const neverInvoiced = noInvoice && !(Number(booking.total) > 0);
  const invoiceNumber = neverInvoiced ? null : booking.invoiceNumber || order.invoiceNumber;
  const tags = order.garments?.length || 0;

  useEffect(() => {
    // The button that was pressed is gone: the focus goes to the result, so it is read out and Enter starts a new bill
    if (!document.activeElement || document.activeElement === document.body) boxRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!noInvoice) return undefined;
    let live = true;
    api.get('/admin/gst').then((res) => { if (live) setGst(res.data || null); }).catch(() => {});
    return () => { live = false; };
  }, [noInvoice]);

  const due = Number(payment?.balanceDue) || 0;
  return (
    <div ref={boxRef} tabIndex={-1} role="region" aria-label="Bill saved" className="flex-1 min-h-0 flex flex-col focus:outline-none">
      <div className="flex-1 min-h-0 lg:overflow-y-auto flex flex-col gap-4 py-4">
        <div className="my-auto text-center">
          <span aria-hidden="true" className="mx-auto w-14 h-14 rounded-full bg-[#CDF2E7] text-primary flex items-center justify-center"><TbCheck className="w-8 h-8" strokeWidth={3} /></span>
          <h2 className="mt-2.5 text-xl font-extrabold tracking-tight text-secondary">Bill saved</h2>
          <p className="mt-1 text-sm text-slate-700">Order <b className="font-bold text-secondary">{ltr(`#${booking.orderNumber}`)}</b>{invoiceNumber ? <> · Invoice <b className="font-bold text-secondary">{invoiceNumber}</b></> : null}</p>
          <p className="text-[13px] text-slate-700">{booking.customerName} · {countOf(order.count, 'garment')}</p>
          <p className="mt-2.5 text-2xl font-bold text-secondary tabular-nums">{money(paise(booking.total))}</p>
          {due > 0 ? (
            <p className="mt-2 inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[13px] font-semibold tabular-nums">
              {Number(payment.amountPaid) > 0 ? `${money(paise(payment.amountPaid))} received · ` : ''}{money(paise(due))} due
            </p>
          ) : (
            <p className="mt-2 inline-block px-3 py-1 rounded-full bg-[#CDF2E7] text-primary-dark text-[13px] font-semibold">Paid{booking.paymentMethodDetail ? ` · ${tServer(booking.paymentMethodDetail)}` : ''}</p>
          )}
        </div>
        {order.tagNote && <Warning>{order.tagNote}</Warning>}
        {order.printNote && <Warning>{order.printNote}</Warning>}
        {tags > 0 && !order.tagsPrinted && (
          <section aria-label="Garment tags" className="rounded-xl border border-[#E3E9F1]">
            <ul className="max-h-40 overflow-y-auto divide-y divide-slate-100 px-3 text-sm [scrollbar-width:thin]">
              {order.garments.map(g => (
                <li key={g.id} className="py-1.5 flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-slate-700">{[named(g.name), tServer(g.color)].filter(Boolean).join(' · ')}</span>
                  <span className="flex-shrink-0 font-semibold text-secondary tabular-nums">{g.tagNumber}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {noInvoice && (!neverInvoiced ? (
          <Warning>
            The invoice could not be issued just now. Generate it from <Link to={`/billing/${booking.id}`} className="underline font-semibold">Garments &amp; billing</Link>. The browser receipt below still works.
          </Warning>
        ) : (
          <Warning>There is no invoice, because the total is {money(0)}. You can still print a receipt below.</Warning>
        ))}
      </div>

      <div className="flex-shrink-0 space-y-2.5">
        {tags > 0 && (
          <PrintRow
            primary={!order.tagsPrinted}
            icon={TbTag}
            label={order.tagsPrinted ? `Print ${countOf(tags, 'tag')} again` : `Print ${countOf(tags, 'tag')}`}
            keyCap="T"
            disabled={busy === 'tags'}
            onPrint={onPrintTags}
            size={labelSize}
            onSize={onLabelSize}
            sizes={LABEL_SIZES}
            storeDefault="Store label"
            sizeLabel="Label size"
          />
        )}
        {noInvoice ? (
          <button type="button" onClick={onPrintInvoice} className={`w-full h-10 flex items-center justify-center gap-2.5 rounded-xl border border-[#C9D4E2] bg-white text-secondary text-sm font-bold hover:bg-slate-50 ${FOCUS}`}>
            <TbPrinter className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />Print receipt<Kbd className="hidden lg:inline-flex">P</Kbd>
          </button>
        ) : (
          <PrintRow
            icon={TbPrinter}
            label="Print invoice"
            keyCap="P"
            onPrint={onPrintInvoice}
            size={paperSize}
            onSize={onPaperSize}
            sizes={PAPER_SIZES}
            storeDefault="Store paper"
            sizeLabel="Invoice paper"
          />
        )}
        <div className="flex gap-2">
          <Link to={`/billing/${booking.id}`} className={`flex-1 h-10 flex items-center justify-center rounded-xl border border-[#C9D4E2] bg-white text-secondary text-[13px] sm:text-sm leading-tight text-center font-semibold hover:bg-slate-50 ${FOCUS}`}>Garments &amp; billing</Link>
          <button type="button" onClick={onNewBill} className={`flex-1 h-10 flex items-center justify-center gap-2.5 rounded-xl text-sm font-bold ${order.tagsPrinted ? 'bg-primary text-white hover:bg-primary-dark' : 'bg-secondary text-white hover:bg-secondary-dark'} ${FOCUS}`}>
            New bill<Kbd dark className="hidden lg:inline-flex">Enter</Kbd>
          </button>
        </div>
      </div>

      {/* Only on paper: the receipt the browser prints when there is no invoice */}
      {noInvoice && <InvoicePrint order={{ ...order, booking: { ...booking, invoiceNumber } }} gstSettings={receiptSettings(gst, order.location)} />}
    </div>
  );
}

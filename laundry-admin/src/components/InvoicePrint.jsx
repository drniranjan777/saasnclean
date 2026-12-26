import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { businessName } from '../api/company';
import { country, arabicName } from '../i18n';
import { formatPhone } from '../utils/phone';

/**
 * The receipt fills the width a thermal printer can print on: 72 mm of an 80 mm roll, 48 mm of a 58 mm roll. On a roll
 * the printer's own paper is kept; on big paper (A4, Letter, Save as PDF) the page is the receipt itself. The same
 * rules as the server's receipts (laundry-backend print.service.js, rollCss and receiptPage).
 */
const CSS = `
.print-only { position: fixed; top: 0; left: -200mm; width: 72mm; visibility: hidden; }
.print-only, .print-only * { box-sizing: border-box; color: #000; line-height: 1.3; }
@media print {
  @page { margin: 0; }
  html, body { background: #fff; }
  body > :not(.print-only) { display: none !important; }
  .print-only { position: static; width: 100%; max-width: 72mm; margin: 0 auto; visibility: visible; }
  .print-only tr, .print-only .keep { break-inside: avoid; }
}
@media print and (max-width: 70mm) { .print-only { max-width: 48mm; } }`;
const pageCss = (heightMm) => `@media print and (min-width: 101mm) { @page { size: 80mm ${heightMm}mm; } }`;

/**
 * Thermal receipt (80 mm and 58 mm rolls) for an order without an invoice.
 * Use with window.print(): only this component is printed.
 */
export default function InvoicePrint({ order, gstSettings }) {
  const boxRef = useRef(null);
  const [height, setHeight] = useState(297);
  useEffect(() => {
    // Measured while it waits off screen, where it is as wide as on paper
    if (boxRef.current) setHeight(Math.max(81, Math.ceil((boxRef.current.getBoundingClientRect().height * 25.4) / 96) + 5));
  }, [order, gstSettings]);
  if (!order) return null;

  const booking = order.booking || order;
  const items = booking.items || [];
  // Orders with garments have real tags, printed on their own
  const barcodes = order.garments?.length ? [] : (order.barcodes || items).filter(b => b.barcode);

  return createPortal(
    <div ref={boxRef} className="print-only" aria-hidden="true">
      <style>{CSS}{pageCss(height)}</style>
      {/* Receipt */}
      <div className="receipt-container" style={{ fontFamily: '"Segoe UI", Roboto, Arial, "Noto Sans Arabic", Tahoma, sans-serif', fontSize: '12px', padding: '3mm 0' }}>
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: '8px', borderBottom: '1px dashed #000', paddingBottom: '8px' }}>
          <h1 style={{ fontSize: '16px', fontWeight: 'bold', margin: '0' }}>{gstSettings?.businessName || businessName()}</h1>
          <p style={{ margin: '2px 0', fontSize: '10px' }}>{gstSettings?.businessAddress || ''}</p>
          <p style={{ margin: '2px 0', fontSize: '10px' }}>Ph: {gstSettings?.businessPhone || ''}</p>
          {gstSettings?.gstin && <p style={{ margin: '2px 0', fontSize: '10px' }}>GSTIN: {gstSettings.gstin}</p>}
        </div>

        {/* Invoice Info */}
        <div style={{ marginBottom: '8px', fontSize: '11px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{booking.invoiceNumber ? `Invoice: ${booking.invoiceNumber}` : 'Receipt'}</span>
            <span>{new Date(booking.createdAt || Date.now()).toLocaleDateString()}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Order: {booking.orderNumber}</span>
            <span>{booking.orderType === 'offline' ? 'COUNTER' : 'ONLINE'}</span>
          </div>
        </div>

        {/* Customer */}
        <div style={{ marginBottom: '8px', borderBottom: '1px dashed #000', paddingBottom: '6px', fontSize: '11px' }}>
          <p style={{ margin: '2px 0' }}>Customer: {booking.customerName || '—'}</p>
          <p style={{ margin: '2px 0' }}>Phone: {(country.code === 'IN' ? booking.customerPhone : formatPhone(booking.customerPhone)) || '—'}</p>
          {booking.estimatedDeliveryDate && <p style={{ margin: '2px 0' }}>Delivery: {booking.estimatedDeliveryDate}</p>}
        </div>

        {/* Items */}
        <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse', marginBottom: '8px' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #000' }}>
              <th style={{ textAlign: 'left', padding: '2px 0' }}>Item</th>
              <th style={{ textAlign: 'center', padding: '2px' }}>Qty</th>
              <th style={{ textAlign: 'right', padding: '2px 0' }}>Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={i}>
                <td style={{ padding: '2px 0', overflowWrap: 'anywhere' }}>
                  {item.name}{arabicName(item.name) && <> / <bdi>{arabicName(item.name)}</bdi></>}
                  {Number(item.kg) > 0 && item.pieces ? <span> ({item.pieces} clothes)</span> : null}
                  {item.garmentColor && <span style={{ fontSize: '9px' }}> ({item.garmentColor})</span>}
                </td>
                <td style={{ textAlign: 'center', padding: '2px' }}>{Number(item.kg) > 0 ? `${Number(item.kg)} kg` : item.quantity}</td>
                <td style={{ textAlign: 'right', padding: '2px 0', whiteSpace: 'nowrap' }}>₹{parseFloat(item.lineTotal || item.line_total || 0).toFixed(0)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Subtotal:</span><span>₹{parseFloat(booking.subtotal || 0).toFixed(0)}</span>
          </div>
          {parseFloat(booking.discount) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Discount:</span><span>-₹{parseFloat(booking.discount).toFixed(0)}</span>
            </div>
          )}
          {parseFloat(booking.gstAmount || booking.gst_amount || 0) > 0 && (
            country.tax.split ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                <span>CGST ({parseFloat(booking.gstRate || booking.gst_rate || 0) / 2}%):</span><span>₹{parseFloat(booking.cgst || 0).toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                <span>SGST ({parseFloat(booking.gstRate || booking.gst_rate || 0) / 2}%):</span><span>₹{parseFloat(booking.sgst || 0).toFixed(2)}</span>
              </div>
            </>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                <span>GST ({parseFloat(booking.gstRate || booking.gst_rate || 0)}%):</span><span>₹{parseFloat(booking.gstAmount || booking.gst_amount).toFixed(2)}</span>
              </div>
            )
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '14px', borderTop: '1px solid #000', marginTop: '4px', paddingTop: '4px' }}>
            <span>TOTAL:</span><span>₹{parseFloat(booking.total || 0).toFixed(0)}</span>
          </div>
        </div>

        {/* Payment */}
        <div style={{ marginTop: '8px', fontSize: '10px', borderTop: '1px dashed #000', paddingTop: '6px' }}>
          <p style={{ margin: '2px 0' }}>Payment: {booking.paymentMethodDetail || booking.payment_method_detail || booking.paymentMethod || 'Cash'}</p>
          <p style={{ margin: '2px 0' }}>Status: {booking.paymentStatus === 'paid' || booking.payment_status === 'paid' ? 'PAID' : 'PENDING'}</p>
          {country.tax.split && gstSettings?.hsnCode && <p style={{ margin: '2px 0' }}>HSN: {gstSettings.hsnCode}</p>}
        </div>

        {/* Footer */}
        <div style={{ textAlign: 'center', marginTop: '12px', borderTop: '1px dashed #000', paddingTop: '8px', fontSize: '10px' }}>
          <p style={{ margin: '2px 0' }}>Thank you for choosing {gstSettings?.businessName || businessName()}!</p>
          <p style={{ margin: '2px 0' }}>Premium Ironing, Delivered to Your Door</p>
        </div>
      </div>

      {/* Barcode Labels - separate page */}
      {barcodes.length > 0 && (
        <div style={{ pageBreakBefore: 'always', padding: '3mm 0' }}>
          <div>
            {barcodes.map((b, i) => (
              <div key={i} className="keep" style={{ border: '1px solid #000', padding: '3mm', margin: '0 auto 3mm', width: '48mm', textAlign: 'center', fontFamily: 'monospace' }}>
                <p style={{ fontSize: '9px', margin: '0 0 2px', fontWeight: 'bold' }}>{booking.customerName}</p>
                <p style={{ fontSize: '8px', margin: '0 0 4px' }}>{b.name} {b.garmentColor ? `(${b.garmentColor})` : ''}</p>
                {/* Barcode representation using CSS */}
                <div style={{ fontSize: '20px', letterSpacing: '2px', fontWeight: 'bold', margin: '4px 0' }}>
                  ||||| {b.barcode} |||||
                </div>
                <p style={{ fontSize: '8px', margin: '2px 0', fontFamily: 'monospace' }}>{b.barcode}</p>
                <p style={{ fontSize: '7px', margin: '2px 0', color: '#666' }}>{booking.orderNumber} | {new Date().toLocaleDateString()}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

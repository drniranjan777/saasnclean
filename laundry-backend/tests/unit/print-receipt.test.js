const { renderInvoiceHtml } = require('../../src/services/print.service');

const invoice = (meta = {}) => ({
  invoiceNumber: 'INV-00001', status: 'issued', revision: 1, issuedAt: '2026-12-20T09:00:00Z', totalGarments: 1, subtotal: 100, total: 100,
  lines: [{ sn: 1, name: 'Shirt', service: 'Steam Ironing', quantity: 1, unitPrice: 100, lineTotal: 100 }],
  payments: [], payment: { amountPaid: 0, balanceDue: 100 }, customer: { name: 'Asha' }, seller: { companyName: 'N Clean' },
  meta: { show: {}, ...meta },
});
const html = (size, meta, opts) => renderInvoiceHtml(invoice(meta), { size, nonce: 'n', ...opts });

describe('Thermal receipts', () => {
  test.each([['80mm', 80, 72], ['58mm', 58, 48]])('%s: fills the printable width, centred on the roll', (size, paper, text) => {
    const page = html(size);
    expect(page).toContain(`.sheet { width: 100%; max-width: ${text}mm; margin: 0 auto; padding: 3mm 0; }`);
    expect(page).toContain(`.sheet { width: ${paper}mm; padding: 3mm ${(paper - text) / 2}mm; }`); // the same height on screen
  });

  test.each([['80mm', 80], ['58mm', 58]])("%s: sets a page size on big paper only, never on the printer's own roll", (size, paper) => {
    const page = html(size);
    expect(page.match(/@page [^}]*size:/g)).toHaveLength(2); // the one in the page, and the script's with the receipt's height
    expect(page).toContain(`<style id="receipt-page">@media print and (min-width: 101mm) { @page { size: ${paper}mm 297mm; } }</style>`);
    expect(page).toContain(`@media print and (min-width: 101mm) { @page { size: ${paper}mm HEIGHTmm; } }`);
    expect(page).toContain("addEventListener('beforeprint', fitPage)");
  });

  test('prints the header note and the instructions too, with their lines', () => {
    const page = html('80mm', { header: 'Festival offer', instructions: 'Keep the bill\nCollect in 30 days' });
    expect(page).toContain('<div class="center small text">Festival offer</div>');
    expect(page).toContain('<div class="small text">Keep the bill\nCollect in 30 days</div>');
  });

  test('A4 and A5 keep their own page and margin', () => {
    for (const size of ['a4', 'a5']) {
      const page = html(size, { marginMm: 7 });
      expect(page).toContain(`@page { size: ${size.toUpperCase()}; margin: 7mm; }`);
      expect(page).not.toContain('receipt-page');
      expect(page).not.toContain('fitPage');
    }
  });

  test('without a script (no nonce) the static page size is still there', () => {
    const page = renderInvoiceHtml(invoice(), { size: '58mm' });
    expect(page).not.toContain('<script');
    expect(page).toContain('size: 58mm 297mm');
  });
});

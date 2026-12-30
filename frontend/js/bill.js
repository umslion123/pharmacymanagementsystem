// Showing one bill, and opening its PDF invoice. Used by the bill history now and by
// the selling screen in a later step.
import { api } from './api.js';
import { badge, dataTable, el, errorBlock, fmtDate, fmtDateTime, fmtMoney, fmtNumber, infoModal, loadingBlock, render, showError } from './ui.js';

export const paymentLabel = (method) => (method === 'CARD' ? 'Card' : method === 'CASH' ? 'Cash' : method);

/**
 * The invoice is a protected address, so a plain link cannot open it (the browser would
 * not send the login token). We fetch it with the token and show the downloaded file.
 */
export async function openInvoice(saleId) {
  // Open the window right now, while the click is still "fresh", or popup blockers stop it.
  const win = window.open('', '_blank');
  if (win) {
    win.document.title = 'Invoice';
    win.document.body.style.cssText = 'font-family:system-ui,sans-serif;padding:2rem;color:#475569';
    win.document.body.textContent = 'Preparing the invoice…';
  }
  try {
    const { blob, filename } = await api.blob(`/api/pharmacist/sales/${saleId}/invoice`);
    const url = URL.createObjectURL(blob);
    if (win && !win.closed) {
      win.location.href = url;
    } else {
      // Popups are blocked: download the file instead.
      const link = el('a', { href: url, download: filename ?? `invoice-${saleId}.pdf` });
      document.body.append(link);
      link.click();
      link.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  } catch (error) {
    win?.close();
    showError(error);
  }
}

function fact(label, value) {
  return el('div', { class: 'fact' }, el('span', { class: 'fact-label', text: label }), el('span', { class: 'fact-value' }, value));
}

/** Dialog with the bill header, every line, the totals, and a button for the PDF. */
export function showBillDetails(saleId) {
  const modal = infoModal({ title: 'Bill', wide: true });
  const heading = modal.dialog.querySelector('h2');
  render(modal.body, loadingBlock());

  async function load() {
    try {
      const sale = await api.get(`/api/pharmacist/sales/${saleId}`);
      heading.textContent = `Bill ${sale.invoiceNumber}`;
      render(modal.body, view(sale));
    } catch (error) {
      if (!error.redirecting) render(modal.body, errorBlock(error, load));
    }
  }

  function view(sale) {
    const discount = Number(sale.discountAmount) > 0;
    return [
      el(
        'div',
        { class: 'facts' },
        fact('Date', fmtDateTime(sale.soldAt)),
        fact('Customer', sale.customerName || 'Walk-in customer'),
        fact('Served by', sale.pharmacistName || '—'),
        fact('Payment', badge(paymentLabel(sale.paymentMethod), 'neutral')),
      ),
      dataTable({
        caption: 'Bill lines',
        rows: sale.items,
        columns: [
          { header: 'Medicine', render: (i) => i.medicineName },
          { header: 'Batch', render: (i) => el('span', { class: 'mono', text: i.batchNumber }) },
          { header: 'Expiry', render: (i) => fmtDate(i.batchExpiryDate), className: 'nowrap' },
          { header: 'Qty', render: (i) => fmtNumber(i.quantity), className: 'num' },
          { header: 'Price', render: (i) => fmtMoney(i.unitPrice), className: 'num' },
          { header: 'Total', render: (i) => fmtMoney(i.lineTotal), className: 'num' },
        ],
      }),
      el(
        'dl',
        { class: 'totals' },
        el('dt', { text: 'Subtotal' }), el('dd', { text: fmtMoney(sale.subtotal) }),
        discount ? el('dt', { text: 'Discount' }) : null, discount ? el('dd', { text: `− ${fmtMoney(sale.discountAmount)}` }) : null,
        el('dt', { class: 'totals-final', text: 'Total' }), el('dd', { class: 'totals-final', text: fmtMoney(sale.totalAmount) }),
      ),
      el(
        'div',
        { class: 'form-actions' },
        el('button', { class: 'btn btn-secondary', type: 'button', text: 'Close', onClick: modal.close }),
        el('button', { class: 'btn btn-primary', type: 'button', text: 'Invoice (PDF)', onClick: () => openInvoice(sale.id) }),
      ),
    ];
  }

  load();
}

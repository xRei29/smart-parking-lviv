// A receipt that can be printed or saved as PDF (the browser's "Print -> Save as PDF"), and the
// CSV export of the payment history. Both are built on the device: nothing is sent anywhere.
import type { Payment } from "./accountApi";
import { formatDateTime } from "./format";

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const BRAND: Record<string, string> = { visa: "Visa", mastercard: "Mastercard" };

/** What the receipt says the money was paid for. */
export interface ReceiptLabels {
  title: string;
  what: string;
  card: string;
  number: string;
  date: string;
  total: string;
  thanks: string;
  service: string;
}

/** The HTML of the receipt: one narrow column, black on white, nothing that needs the site CSS. */
export function receiptHtml(payment: Payment, what: string, labels: ReceiptLabels): string {
  const card = payment.cardLast4
    ? `${BRAND[payment.cardBrand ?? ""] ?? ""} •••• ${payment.cardLast4}`.trim()
    : "";
  const row = (name: string, value: string) =>
    `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(value)}</td></tr>`;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${escapeHtml(
    `${labels.title} ${payment.receiptNo}`,
  )}</title><style>
body{font:14px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:32px auto;max-width:420px}
h1{font-size:20px;margin:0 0 4px}p{margin:0;color:#555}
table{width:100%;border-collapse:collapse;margin-top:20px}
td{padding:8px 0;border-bottom:1px solid #ddd;vertical-align:top}td+td{text-align:right;font-weight:600}
.total td{font-size:18px;border-bottom:0}
</style></head><body>
<h1>${escapeHtml(labels.service)}</h1><p>${escapeHtml(labels.title)} ${escapeHtml(payment.receiptNo)}</p>
<table>${row(labels.what, what)}${card ? row(labels.card, card) : ""}${row(
    labels.number,
    payment.receiptNo,
  )}${row(labels.date, formatDateTime(payment.createdAt))}
<tr class="total"><td>${escapeHtml(labels.total)}</td><td>${escapeHtml(
    `${payment.amountUah.toFixed(2)} UAH`,
  )}</td></tr></table>
<p style="margin-top:24px">${escapeHtml(labels.thanks)}</p>
</body></html>`;
}

/** Opens the print dialog of the browser for the receipt (the person can save it as PDF). */
export function printReceipt(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  frame.contentWindow?.focus();
  setTimeout(() => {
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  }, 100);
}

/** The byte order mark: Excel needs it to show Cyrillic from a UTF-8 file. */
const BOM = String.fromCharCode(0xfeff);

const csvCell = (value: string | number | null): string => {
  const text = value === null ? "" : String(value);
  // a cell that starts like a formula is neutralised (spreadsheet formula injection)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The payment history as CSV (UTF-8 with BOM, so that Excel shows Cyrillic correctly). */
export function paymentsCsv(payments: Payment[]): string {
  const header = ["receipt", "date", "type", "target", "amount_uah", "status", "card"];
  const lines = payments.map((p) =>
    [
      p.receiptNo,
      p.createdAt,
      p.targetType,
      p.targetId,
      p.amountUah.toFixed(2),
      p.status,
      p.cardLast4 ? `${p.cardBrand ?? ""} ${p.cardLast4}`.trim() : "",
    ]
      .map(csvCell)
      .join(","),
  );
  return `${BOM}${[header.join(","), ...lines].join("\r\n")}\r\n`;
}

/** Saves text as a file through the browser. */
export function downloadText(
  filename: string,
  text: string,
  type = "text/csv;charset=utf-8",
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import { TIP_SETTLEMENT_LABEL, TIP_STATUS_LABEL, formatTip, type TipOrderDto, type TipStaffRowDto } from '@barbercue/shared';
import { BRAND, MARGIN, MUTED, PAGE_H, PAGE_W, PageBuilder, RULE, assemblePdf, font } from '../owner-ops/invoice-pdf';

export interface TipStatement {
  staffName: string;
  salonName: string;
  from: string | null;
  to: string | null;
  timeZone: string;
  rows: TipStaffRowDto[];
  truncated: boolean;
}

const COLUMNS = [
  { x: MARGIN, title: 'Date' },
  { x: 118, title: 'Reference' },
  { x: 205, title: 'Services' },
  { x: 335, title: 'Payment' },
  { x: 425, title: 'Bank transfer' },
] as const;

/** A person's own tips, on as many A4 pages as needed. Same font and page writer as the invoices. */
export function renderTipStatement(s: TipStatement): Buffer {
  const f = font();
  const right = PAGE_W - MARGIN;
  const pages: PageBuilder[] = [];
  let page!: PageBuilder;
  let y = 0;
  const clip = (text: string, width: number, size: number) => {
    let t = text;
    while (t && f.measure(t, size) > width) t = t.slice(0, -1);
    return t === text ? t : `${t.slice(0, -1)}…`;
  };
  const next = () => {
    page = new PageBuilder(f);
    pages.push(page);
    page.fillRect(0, 0, PAGE_W, 6, BRAND);
    y = MARGIN;
    if (pages.length === 1) {
      page.text('FastQue', MARGIN, y + 4, 22, { color: BRAND, bold: true });
      page.text('TIP STATEMENT', right, y + 6, 18, { align: 'right', bold: true });
      y += 44;
      page.text(s.staffName, MARGIN, y, 13, { bold: true });
      page.text(s.salonName, MARGIN, y + 18, 10, { color: MUTED });
      page.text(s.from || s.to ? `${s.from ?? 'Start'} to ${s.to ?? 'today'}` : 'All tips', right, y, 10, { align: 'right' });
      y += 44;
      const count = (list: TipStaffRowDto[], key: 'netPaise' | 'amountPaise') => formatTip(list.reduce((t, r) => t + r[key], 0));
      const earned = s.rows.filter((r) => r.netPaise > 0);
      const boxes: Array<[string, string]> = [
        ['Confirmed tips', count(earned, 'netPaise')],
        ['In your account', count(earned.filter((r) => r.settlementStatus === 'SETTLED'), 'netPaise')],
        ['Still on the way', count(earned.filter((r) => r.settlementStatus !== 'SETTLED'), 'netPaise')],
        ['Not verified (UPI)', count(s.rows.filter((r) => r.paymentStatus === 'UNVERIFIED'), 'amountPaise')],
      ];
      boxes.forEach(([label, value], i) => {
        const x = MARGIN + i * 128;
        page.text(label, x, y, 9, { color: MUTED });
        page.text(value, x, y + 13, 14, { bold: true });
      });
      y += 46;
    }
    for (const c of COLUMNS) page.text(c.title, c.x, y, 8, { color: MUTED, bold: true });
    page.text('Amount', right, y, 8, { color: MUTED, bold: true, align: 'right' });
    page.hLine(MARGIN, right, y + 13, RULE);
    y += 20;
  };
  next();
  if (!s.rows.length) page.text('No tips in this period.', MARGIN, y + 4, 10, { color: MUTED });
  const day = new Intl.DateTimeFormat('en-IN', { timeZone: s.timeZone, day: '2-digit', month: 'short', year: 'numeric' });
  for (const r of s.rows) {
    if (y > PAGE_H - 84) next();
    page.text(day.format(new Date(r.createdAt)), COLUMNS[0].x, y, 8.5);
    page.text(r.reference, COLUMNS[1].x, y, 8.5);
    page.text(clip(r.services.join(' + '), 122, 8.5), COLUMNS[2].x, y, 8.5);
    page.text(clip(TIP_STATUS_LABEL[r.paymentStatus].en, 84, 8.5), COLUMNS[3].x, y, 8.5);
    page.text(clip(TIP_SETTLEMENT_LABEL[r.settlementStatus].en, 70, 8.5), COLUMNS[4].x, y, 8.5);
    page.text(formatTip(r.netPaise || r.amountPaise), right, y, 8.5, { align: 'right' });
    y += 16;
  }
  pages.forEach((p, i) => {
    const top = PAGE_H - 52;
    p.hLine(MARGIN, right, top, RULE);
    p.text('Confirmed means the payment provider received the money. Payments marked “Not verified” went straight to your UPI and are not counted.', MARGIN, top + 8, 7.5, { color: MUTED });
    p.text(`${s.truncated ? 'Only the newest tips are listed. Choose a shorter period for the rest. ' : ''}Page ${i + 1} of ${pages.length}`, right, top + 21, 8, { align: 'right', color: MUTED });
  });
  return assemblePdf(f, pages);
}

/** What a customer keeps for a tip they paid. It is not a tax invoice: a tip is not a sale. */
export function renderTipReceipt(o: TipOrderDto): Buffer {
  const f = font();
  const p = new PageBuilder(f);
  const right = PAGE_W - MARGIN;
  p.fillRect(0, 0, PAGE_W, 6, BRAND);
  p.text('FastQue', MARGIN, MARGIN + 4, 22, { color: BRAND, bold: true });
  p.text('TIP RECEIPT', right, MARGIN + 6, 18, { align: 'right', bold: true });
  let y = MARGIN + 50;
  const row = (label: string, value: string | null, bold = false) => {
    if (!value) return;
    p.text(label, MARGIN, y, 10, { color: MUTED });
    p.text(value, right, y, 10, { align: 'right', bold });
    y += 18;
  };
  row('Reference', o.reference);
  row('Paid on', new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(o.confirmedAt ?? o.createdAt)));
  row('Salon', o.salonName);
  row('Invoice for the service', o.invoiceNumber);
  row('Payment reference', o.paymentReference);
  row('Status', TIP_STATUS_LABEL[o.status].en);
  y += 6;
  p.hLine(MARGIN, right, y, RULE);
  y += 12;
  if (o.billPaise) row('Service bill (paid to the salon)', formatTip(o.billPaise));
  for (const a of o.allocations) row(`Tip for ${a.staffName}: ${a.services.join(', ')}`.slice(0, 80), formatTip(a.amountPaise));
  const back = o.allocations.reduce((t, a) => t + a.refundedPaise, 0);
  p.hLine(MARGIN, right, y, RULE);
  y += 12;
  row('You paid', formatTip(o.totalPaise + o.billPaise), true);
  if (back) row('Tip given back', `-${formatTip(back)}`);
  p.text('A tip is a voluntary payment to the staff member. It is not part of the salon bill and this is not a tax invoice.', MARGIN, y + 14, 8, { color: MUTED });
  return assemblePdf(f, [p]);
}

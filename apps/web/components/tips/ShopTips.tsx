"use client";

import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DASHBOARD_PATHS, TIP_COPY, type InvoiceDetailDto, type SalonStaffDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { tipsOn, useTipsOn } from "../../lib/tips";
import { tipWhatsAppText, whatsappLink } from "../../lib/whatsapp";
import { formatMoney, formatShopDate, formatShopTime } from "../owner/format";
import ui from "../owner/owner.module.css";
import { Banner, Btn, Dialog, Skeleton } from "../owner/parts";
import s from "./tips.module.css";

export interface TipShopLink { url: string; names: string[] }
interface ShopVisit { completedAt: string; canCorrect: boolean; lines: Array<{ id: string; serviceName: string; staffId: string | null; staffName: string | null; source: string }> }
type Source = { bookingId?: string | null; queueEntryId?: string | null; invoiceId?: string };

const query = (v: Source) => new URLSearchParams(Object.entries(v).filter(([, x]) => !!x).slice(0, 1) as [string, string][]).toString();
const linkOf = (salonId: string, v: Source) => apiFetch<{ link: TipShopLink | null }>(`tips/salons/${salonId}/link?${query(v)}`).then((r) => r.link);
/** Opened at the counter while paying, so reports can tell it from the QR on a printed bill. */
export const atBill = (url: string) => url.replace("#", "?at=bill#");

function TipQr({ link, phone, customerName }: { link: TipShopLink; phone?: string | null; customerName?: string | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={s.stack} style={{ justifyItems: "center", textAlign: "center" }}>
      <p>{TIP_COPY.invite.en}</p>
      <strong>{link.names.join(", ")}</strong>
      <div className={s.qr}><QRCodeSVG value={atBill(link.url)} size={220} level="M" marginSize={2} title="Tipping page of this visit" /></div>
      <p className={ui.hint}>The customer scans this with their phone. Tipping is their choice; please do not ask twice.</p>
      <div className={ui.rowWrap}>
        <a className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSm}`} href={whatsappLink(tipWhatsAppText({ customerName, names: link.names, link: link.url }), phone)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
        <Btn small onClick={() => void navigator.clipboard?.writeText(link.url).then(() => setCopied(true), () => undefined)}>{copied ? "Link copied" : "Copy link"}</Btn>
      </div>
    </div>
  );
}

/** Right after "Complete Service". Shows nothing at all when this visit cannot be tipped. */
export function TipAfterService({ salonId, queueEntryId, onClose }: { salonId: string; queueEntryId: string; onClose: () => void }) {
  const [link, setLink] = useState<TipShopLink | null>(null);
  useEffect(() => {
    let alive = true;
    void tipsOn().then((on) => (on ? linkOf(salonId, { queueEntryId }) : null)).then((l) => alive && setLink(l), () => undefined);
    return () => {
      alive = false;
    };
  }, [salonId, queueEntryId]);
  if (!link) return null;
  return (
    <Dialog title="Service completed" onClose={onClose}>
      <TipQr link={link} />
      <div className={ui.dialogActions}><Btn variant="primary" onClick={onClose}>Done</Btn></div>
    </Dialog>
  );
}

/** On a finished visit: the tipping QR, and who did each service. */
export function VisitTipsButton({ salonId, bookingId, queueEntryId, small }: { salonId: string; bookingId?: string | null; queueEntryId?: string | null; small?: boolean }) {
  const on = useTipsOn();
  const [open, setOpen] = useState(false);
  if (!on) return null;
  return (
    <>
      <Btn small={small} icon="qr" onClick={() => setOpen(true)}>Tip QR</Btn>
      {open && <VisitTipsDialog salonId={salonId} source={bookingId ? { bookingId } : { queueEntryId }} onClose={() => setOpen(false)} />}
    </>
  );
}

function VisitTipsDialog({ salonId, source, onClose }: { salonId: string; source: Source; onClose: () => void }) {
  const [data, setData] = useState<{ link: TipShopLink | null; visit: ShopVisit | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = query(source);
  const load = useCallback(
    () => Promise.all([apiFetch<{ link: TipShopLink | null }>(`tips/salons/${salonId}/link?${q}`), apiFetch<ShopVisit>(`tips/salons/${salonId}/visit?${q}`)]).then(([l, visit]) => setData({ link: l.link, visit }), (e) => setError(e instanceof ApiError ? e.message : "Could not load this visit.")),
    [salonId, q],
  );
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  return (
    <Dialog title="Digital tip for this visit" onClose={onClose}>
      {error && <Banner tone="error">{error}</Banner>}
      {!data && !error && <Skeleton height={200} />}
      {data && (data.link ? <TipQr link={data.link} /> : <Banner tone="info">This visit cannot be tipped now. The staff member must have tips switched on with a verified account, the salon must take tips and print the QR, and somebody must be recorded for the service.</Banner>)}
      {data?.visit && <Performers salonId={salonId} visit={data.visit} onChanged={() => void load()} />}
    </Dialog>
  );
}

/** Tips follow this record, so an owner fills in what is missing; the server guards every change. */
function Performers({ salonId, visit, onChanged }: { salonId: string; visit: ShopVisit; onChanged: () => void }) {
  const [staff, setStaff] = useState<SalonStaffDto[] | null>(null);
  const [edit, setEdit] = useState<{ id: string; staffId: string; reason: string; needsReason: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async (line: ShopVisit["lines"][number]) => {
    setError(null);
    setEdit({ id: line.id, staffId: "", reason: "", needsReason: !!line.staffId });
    if (!staff) setStaff(await apiFetch<SalonStaffDto[]>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.staff}`).catch(() => []));
  };
  const save = async () => {
    if (!edit) return;
    try {
      await apiFetch(`tips/salons/${salonId}/visit/services/${edit.id}/staff`, { method: "PUT", body: JSON.stringify({ staffId: edit.staffId, ...(edit.reason.trim() ? { reason: edit.reason.trim() } : {}) }) });
      setEdit(null);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save this.");
    }
  };
  return (
    <div className={ui.stackSm} style={{ marginTop: 16 }}>
      <h3 className={ui.cardTitle}>Who did the work</h3>
      <ul className={ui.list}>
        {visit.lines.map((l) => (
          <li key={l.id} className={ui.listRow}>
            <div className={ui.listMain}>
              <div className={ui.listTitle}>{l.serviceName}</div>
              <div className={ui.listSub}>{l.staffName ?? "Not recorded"}</div>
            </div>
            {(!l.staffId || visit.canCorrect) && <Btn small variant="quiet" onClick={() => void start(l)}>{l.staffId ? "Correct" : "Choose"}</Btn>}
          </li>
        ))}
      </ul>
      {edit && (
        <div className={ui.stackSm}>
          <label className={ui.label} htmlFor="tip-performer">Staff member</label>
          <select id="tip-performer" className={ui.select} value={edit.staffId} onChange={(e) => setEdit({ ...edit, staffId: e.target.value })}>
            <option value="">{staff ? "Choose" : "Loading…"}</option>
            {staff?.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </select>
          {edit.needsReason && (
            <>
              <label className={ui.label} htmlFor="tip-performer-why">Why is this changed? Both people are told.</label>
              <input id="tip-performer-why" className={ui.input} maxLength={200} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
            </>
          )}
          <div className={ui.rowWrap}>
            <Btn small variant="primary" disabled={!edit.staffId || (edit.needsReason && edit.reason.trim().length < 3)} onClick={() => void save()}>Save</Btn>
            <Btn small variant="quiet" onClick={() => setEdit(null)}>Cancel</Btn>
          </div>
        </div>
      )}
      {error && <Banner tone="error">{error}</Banner>}
    </div>
  );
}

// ---------------------------------------------------------------- thermal receipt

/** Printable width of the two common rolls, and a QR size that keeps each dot at 0.8 mm or more. */
export const RECEIPT_WIDTHS = { "58": { page: 58, qr: 34 }, "80": { page: 80, qr: 42 } } as const;
type Width = keyof typeof RECEIPT_WIDTHS;

const RECEIPT_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#000;font:11px/1.35 "Courier New",ui-monospace,monospace}
.r{padding:2mm;margin:0 auto}
p,h1{margin:0}h1{font-size:14px}
.c{text-align:center}.row{display:flex;justify-content:space-between;gap:6px}.row span:first-child{overflow-wrap:anywhere}
hr{border:0;border-top:1px dashed #000;margin:2mm 0}.b{font-weight:700}.q{display:grid;justify-items:center;gap:1mm}
`;

/** The receipt lives in its own small page, so printing it prints nothing else of the dashboard. */
export function ReceiptButton({ salonId, invoice, timeZone }: { salonId: string; invoice: InvoiceDetailDto; timeZone: string | null }) {
  const on = useTipsOn();
  const [open, setOpen] = useState(false);
  if (!on) return null;
  return (
    <>
      <Btn small icon="receipt" onClick={() => setOpen(true)}>Receipt</Btn>
      {open && <ReceiptDialog salonId={salonId} invoice={invoice} timeZone={timeZone} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReceiptDialog({ salonId, invoice, timeZone, onClose }: { salonId: string; invoice: InvoiceDetailDto; timeZone: string | null; onClose: () => void }) {
  const [width, setWidth] = useState<Width>("80");
  const [link, setLink] = useState<TipShopLink | null>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let alive = true;
    linkOf(salonId, { invoiceId: invoice.id }).then((l) => alive && setLink(l), () => undefined);
    return () => {
      alive = false;
    };
  }, [salonId, invoice.id]);
  const mm = RECEIPT_WIDTHS[width];
  return (
    <Dialog title={`Receipt ${invoice.number}`} onClose={onClose}>
      <div className={ui.rowWrap} role="group" aria-label="Paper width">
        {(Object.keys(RECEIPT_WIDTHS) as Width[]).map((w) => <Btn key={w} small variant={w === width ? "primary" : "quiet"} aria-pressed={w === width} onClick={() => setWidth(w)}>{w} mm</Btn>)}
        <Btn small icon="receipt" variant="primary" onClick={() => frame.current?.contentWindow?.print()}>Print</Btn>
        {link && <a className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSm}`} href={whatsappLink(tipWhatsAppText({ customerName: invoice.customerName, names: link.names, link: link.url, invoiceNumber: invoice.number }), invoice.customerPhone)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}
      </div>
      <div className={s.receiptPreview}>
        <iframe
          ref={(el) => {
            frame.current = el;
            // An empty frame has its document at once; the receipt is drawn into it by React.
            setBody(el?.contentDocument?.body ?? null);
          }}
          onLoad={() => setBody(frame.current?.contentDocument?.body ?? null)}
          title={`Receipt ${invoice.number}`}
          style={{ width: `${mm.page + 2}mm`, height: 460, border: 0, background: "#fff", display: "block", margin: "0 auto" }}
        />
      </div>
      {body && createPortal(<Receipt invoice={invoice} link={link} width={width} timeZone={timeZone} />, body)}
    </Dialog>
  );
}

export function Receipt({ invoice: inv, link, width, timeZone }: { invoice: InvoiceDetailDto; link: TipShopLink | null; width: Width; timeZone: string | null }) {
  const mm = RECEIPT_WIDTHS[width];
  const money = (n: number) => formatMoney(n, inv.currency);
  const row = (a: string, b: string, bold = false) => <div className={`row${bold ? " b" : ""}`}><span>{a}</span><span>{b}</span></div>;
  return (
    <>
      <style>{`${RECEIPT_CSS}@page{size:${mm.page}mm auto;margin:0}.r{width:${mm.page}mm}`}</style>
      <div className="r">
        <div className="c">
          <h1>{inv.seller.legalName || inv.salonName}</h1>
          {inv.seller.address && <p>{inv.seller.address}</p>}
          {inv.seller.gstin && <p>GSTIN {inv.seller.gstin}</p>}
        </div>
        <hr />
        {row("Invoice", inv.number)}
        {row(formatShopDate(inv.issuedAt, timeZone, true), formatShopTime(inv.issuedAt, timeZone))}
        {inv.staffName && row("Served by", inv.staffName)}
        <hr />
        {inv.lines.map((l) => <div key={l.id}>{row(`${l.description}${l.quantity > 1 ? ` x${l.quantity}` : ""}`, money(l.lineTotal))}</div>)}
        <hr />
        {inv.discountTotal > 0 && row("Discount", `-${money(inv.discountTotal)}`)}
        {inv.taxLabel && inv.taxTotal > 0 && row(`${inv.taxLabel} ${inv.taxRatePercent}%${inv.taxMode === "INCLUSIVE" ? " (included)" : ""}`, money(inv.taxTotal))}
        {row("TOTAL", money(inv.total), true)}
        {row("Received", money(inv.amountPaid))}
        {inv.balanceDue > 0 && row("Balance due", money(inv.balanceDue), true)}
        {link && (
          <>
            <hr />
            <div className="q c">
              <p className="b">{TIP_COPY.invite.en}</p>
              <p>{link.names.join(", ")}</p>
              <QRCodeSVG value={link.url} size={256} level="M" marginSize={2} style={{ width: `${mm.qr}mm`, height: `${mm.qr}mm` }} />
              <p>Tipping is optional and goes to the staff, not the salon.</p>
            </div>
          </>
        )}
        <hr />
        <p className="c">Thank you! fastque.com</p>
      </div>
    </>
  );
}

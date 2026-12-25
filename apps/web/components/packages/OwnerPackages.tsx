"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DASHBOARD_PATHS,
  PACKAGE_CARD_PATH,
  PACKAGE_MAX_SERVICES,
  PACKAGE_MAX_TIMES,
  PACKAGE_PAYMENT_METHODS,
  packageFullPrice,
  packageWhatsAppText,
  type OwnerPackagesDto,
  type PackagePaymentMethod,
  type SalonServiceDto,
  type ShopPackageDto,
  type SoldPackageDto,
  type SoldPackagesPageDto,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { whatsappLink } from "../../lib/whatsapp";
import { formatMoney } from "../owner/format";
import { Button } from "../ui/Button";
import dash from "../dashboard/dashboard.module.css";
import card from "../dashboard/invite.module.css";
import { PACKAGE_STATE, packageDay } from "./MyPackages";
import styles from "./packages.module.css";

const PAID_BY: Record<PackagePaymentMethod, string> = { CASH: "Cash", UPI: "UPI", CARD: "Card", OTHER: "Other" };
const reason = (err: unknown) => (err instanceof ApiError ? err.message : "That did not work. Please try again.");
const send = <T,>(path: string, method: string, body?: unknown) =>
  apiFetch<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export function OwnerPackages({ salonId }: { salonId: string }) {
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}`;
  const packagesPath = `${base}/${DASHBOARD_PATHS.packages}`;
  const soldPath = `${base}/${DASHBOARD_PATHS.soldPackages}`;
  const [data, setData] = useState<OwnerPackagesDto | null>(null);
  const [services, setServices] = useState<SalonServiceDto[]>([]);
  const [sold, setSold] = useState<SoldPackagesPageDto | null>(null);
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [creating, setCreating] = useState(false);
  const [selling, setSelling] = useState<ShopPackageDto | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPackages = useCallback(() => apiFetch<OwnerPackagesDto>(packagesPath).then(setData), [packagesPath]);
  const loadSold = useCallback((search: string, offset = 0) => {
    const p = new URLSearchParams({ offset: String(offset), ...(search ? { q: search } : {}) });
    return apiFetch<SoldPackagesPageDto>(`${soldPath}?${p}`).then((page) =>
      setSold((cur) => (offset && cur ? { ...page, items: [...cur.items, ...page.items] } : page)));
  }, [soldPath]);

  useEffect(() => {
    Promise.all([
      loadPackages(),
      loadSold(""),
      apiFetch<SalonServiceDto[]>(`${base}/${DASHBOARD_PATHS.services}`).then((list) => setServices(list.filter((s) => s.isActive))),
    ]).catch((err) => setError(reason(err)));
  }, [base, loadPackages, loadSold]);

  async function setActive(p: ShopPackageDto, active: boolean) {
    setError(null);
    try {
      await send(`${packagesPath}/${p.id}`, "PATCH", { active });
      await loadPackages();
    } catch (err) {
      setError(reason(err));
    }
  }

  if (!data) return error ? <p className={`${dash.banner} ${dash.bannerError}`} role="alert">{error}</p> : <p className={dash.loadingText}>Loading…</p>;
  return (
    <>
      {error && <p className={`${dash.banner} ${dash.bannerError}`} role="alert">{error}</p>}
      <p role="status" aria-live="polite" className={card.done}>{done}</p>

      <section className={card.card} aria-labelledby="offer-title">
        <h2 id="offer-title" className={card.title}>Packages you sell</h2>
        {data.packages.length === 0 && !creating && <p className={dash.rowMeta}>You have no packages yet. Example: 5 haircuts for the price of 4.</p>}
        <ul className={card.list}>
          {data.packages.map((p) => (
            <li key={p.id} className={card.person} style={{ flexWrap: "wrap" }}>
              <span className={card.who}>
                <span className={dash.rowTitle}>{p.name}</span>
                <span className={styles.price}>
                  <strong>{formatMoney(p.price, data.currency)}</strong>
                  {p.fullPrice > p.price && <s>{formatMoney(p.fullPrice, data.currency)}</s>}
                </span>
                {p.items.map((i) => <span key={i.serviceId} className={dash.rowMeta}>{`${i.times} × ${i.name}`}</span>)}
                {!p.active && <span className={dash.rowMeta}>Not on sale. Packages already sold stay valid.</span>}
              </span>
              <span className={card.actions}>
                <Button type="button" variant="outline" onClick={() => void setActive(p, !p.active)}>{p.active ? "Stop selling" : "Sell again"}</Button>
                {p.active && <Button type="button" onClick={() => { setDone(null); setSelling(p); }}>Sell</Button>}
              </span>
              {selling?.id === p.id && (
                <SellForm
                  key={p.id}
                  path={soldPath}
                  offer={p}
                  currency={data.currency}
                  onCancel={() => setSelling(null)}
                  onSold={(s) => {
                    setSelling(null);
                    setDone(`Package sold. It is valid until ${packageDay(s.expiresAt)}.`);
                    setQ("");
                    setAsked("");
                    loadSold("").catch((err) => setError(reason(err)));
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        {creating ? (
          <CreateForm
            path={packagesPath}
            services={services}
            currency={data.currency}
            onCancel={() => setCreating(false)}
            onCreated={() => { setCreating(false); setDone("Package created. Customers can see it on your shop page."); loadPackages().catch((err) => setError(reason(err))); }}
          />
        ) : services.length === 0 ? (
          <p className={dash.rowMeta}>Add your services first. Then you can make a package.</p>
        ) : (
          <Button type="button" onClick={() => { setDone(null); setCreating(true); }}>Make a package</Button>
        )}
      </section>

      <section className={card.card} aria-labelledby="sold-title">
        <h2 id="sold-title" className={card.title}>Sold packages</h2>
        <form
          className={card.add}
          onSubmit={(e) => { e.preventDefault(); setAsked(q.trim()); loadSold(q.trim()).catch((err) => setError(reason(err))); }}
        >
          <label className={styles.field}>
            <span>Customer name or phone number</span>
            <input className={dash.input} type="search" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
          </label>
          <Button type="submit" variant="outline">Search</Button>
        </form>
        {sold?.items.length === 0 && <p className={dash.rowMeta}>{asked ? "No sold package found." : "You have not sold a package yet."}</p>}
        {sold?.items.map((s) => (
          <SoldCard
            key={s.id}
            sold={s}
            path={`${soldPath}/${s.id}`}
            onChange={(next) => { setDone(null); setSold((cur) => cur && { ...cur, items: cur.items.map((x) => (x.id === next.id ? next : x)) }); }}
          />
        ))}
        {sold?.nextOffset != null && (
          <Button type="button" variant="outline" onClick={() => { loadSold(asked, sold.nextOffset ?? 0).catch((err) => setError(reason(err))); }}>Show more</Button>
        )}
      </section>
    </>
  );
}

function CreateForm({ path, services, currency, onCancel, onCreated }: {
  path: string;
  services: SalonServiceDto[];
  currency: string;
  onCancel: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [rows, setRows] = useState([{ serviceId: "", times: "5" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = rows.map((r) => ({ serviceId: r.serviceId, times: Number(r.times) }));
  const ready = items.every((i) => i.serviceId && Number.isInteger(i.times) && i.times >= 1 && i.times <= PACKAGE_MAX_TIMES);
  const full = ready
    ? packageFullPrice(items.map((i) => ({ times: i.times, fullPrice: services.find((s) => s.id === i.serviceId)?.price ?? 0 })))
    : null;
  const amount = Number(price);
  const change = (at: number, patch: Partial<(typeof rows)[number]>) => setRows((cur) => cur.map((r, n) => (n === at ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (full !== null && amount > full) {
      setError("The package costs more than the same services one by one. Lower the price.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await send(path, "POST", { name: name.trim(), price: amount, items });
      onCreated();
    } catch (err) {
      setError(reason(err));
      setBusy(false);
    }
  }

  return (
    <form className={`${styles.form} ${styles.box}`} onSubmit={(e) => void submit(e)}>
      <label className={styles.field}>
        <span>Package name</span>
        <input className={dash.input} value={name} minLength={2} maxLength={80} required onChange={(e) => setName(e.target.value)} />
      </label>
      {rows.map((r, n) => (
        <div key={n} className={styles.service}>
          <label className={styles.field}>
            <span>Service</span>
            <select className={dash.select} value={r.serviceId} required onChange={(e) => change(n, { serviceId: e.target.value })}>
              <option value="">Choose a service</option>
              {services.filter((s) => s.id === r.serviceId || !rows.some((x) => x.serviceId === s.id)).map((s) => (
                <option key={s.id} value={s.id}>{`${s.name} (${formatMoney(s.price ?? 0, currency)})`}</option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Times</span>
            <input className={dash.input} type="number" inputMode="numeric" min={1} max={PACKAGE_MAX_TIMES} required value={r.times} onChange={(e) => change(n, { times: e.target.value })} />
          </label>
          {rows.length > 1 && <Button type="button" variant="outline" onClick={() => setRows((cur) => cur.filter((_, x) => x !== n))}>Remove</Button>}
        </div>
      ))}
      {rows.length < Math.min(PACKAGE_MAX_SERVICES, services.length) && (
        <div><Button type="button" variant="outline" onClick={() => setRows((cur) => [...cur, { serviceId: "", times: "1" }])}>Add another service</Button></div>
      )}
      {full !== null && <p className={dash.rowMeta}>{`Price one by one: ${formatMoney(full, currency)}`}</p>}
      <label className={styles.field}>
        <span>Package price</span>
        <input className={dash.input} type="number" inputMode="decimal" min={1} step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      {error && <p className={`${dash.banner} ${dash.bannerError}`} role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button type="submit" disabled={busy || !ready}>{busy ? "Saving…" : "Save package"}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function SellForm({ path, offer, currency, onCancel, onSold }: {
  path: string;
  offer: ShopPackageDto;
  currency: string;
  onCancel: () => void;
  onSold: (sold: SoldPackageDto) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [paidBy, setPaidBy] = useState<PackagePaymentMethod>("CASH");
  const [requestKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSold(await send<SoldPackageDto>(path, "POST", {
        packageId: offer.id, price: offer.price, phone, paidBy, requestKey, ...(name.trim() ? { name: name.trim() } : {}),
      }));
    } catch (err) {
      setError(reason(err));
      setBusy(false);
    }
  }

  return (
    <form className={`${styles.form} ${styles.box}`} style={{ flexBasis: "100%" }} onSubmit={(e) => void submit(e)}>
      <div className={styles.two}>
        <label className={styles.field}>
          <span>Customer phone number</span>
          <input className={dash.input} type="tel" inputMode="tel" autoComplete="off" required maxLength={32} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span>Customer name</span>
          <input className={dash.input} autoComplete="off" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span>Paid by</span>
          <select className={dash.select} value={paidBy} onChange={(e) => setPaidBy(e.target.value as PackagePaymentMethod)}>
            {PACKAGE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAID_BY[m]}</option>)}
          </select>
        </label>
      </div>
      <p className={dash.rowMeta}>Take the money first. The customer sees the package in FastQue when signed in with this phone number.</p>
      {error && <p className={`${dash.banner} ${dash.bannerError}`} role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : `I received ${formatMoney(offer.price, currency)}`}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function SoldCard({ sold, path, onChange }: { sold: SoldPackageDto; path: string; onChange: (next: SoldPackageDto) => void }) {
  const { language } = useSiteLanguage();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (n: number) => formatMoney(n, sold.currency);

  async function run(work: () => Promise<SoldPackageDto>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await work());
      setLeaving(false);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={styles.box}>
      <div className={styles.item}>
        <span className={card.who}>
          <span className={dash.rowTitle}>{sold.customerName ?? sold.customerPhone ?? "Customer"}</span>
          {sold.customerName && sold.customerPhone && <span className={dash.rowMeta}>{sold.customerPhone}</span>}
          <span className={dash.rowMeta}><span>{sold.packageName}</span>{" · "}<span>{money(sold.paid)}</span></span>
          <span className={dash.rowMeta}>{`Valid until ${packageDay(sold.expiresAt)}`}</span>
        </span>
        <strong>{PACKAGE_STATE[sold.state]}</strong>
      </div>
      <ul className={styles.items}>
        {sold.items.map((i) => (
          <li key={i.serviceId} className={styles.item}>
            <span><span>{i.name}</span>{" · "}<span>{`${i.left} of ${i.times} left`}</span></span>
            {sold.state === "ACTIVE" && i.left > 0 && (
              <Button
                type="button"
                disabled={busy || leaving}
                aria-label={`Use 1 ${i.name}`}
                onClick={() => void run(() => send(`${path}/uses`, "POST", { serviceId: i.serviceId, requestKey: crypto.randomUUID() }))}
              >
                Use 1
              </Button>
            )}
          </li>
        ))}
      </ul>
      {sold.uses.length > 0 && (
        <details>
          <summary>Used services</summary>
          <ul className={styles.items}>
            {sold.uses.map((u) => (
              <li key={u.id} className={styles.item}>
                <span><span>{u.name}</span>{" · "}<span>{packageDay(u.usedAt)}</span></span>
                {u.canUndo && <Button type="button" variant="outline" disabled={busy || leaving} onClick={() => void run(() => send(`${path}/uses/${u.id}`, "DELETE"))}>Take back</Button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {sold.refunded !== null && <p className={dash.rowMeta}>{`You paid back ${money(sold.refunded)}`}</p>}
      {sold.state === "ACTIVE" && !leaving && (
        <div className={styles.actions}>
          {sold.customerPhone && (
            <a
              className={card.whatsapp}
              href={whatsappLink(packageWhatsAppText(language, { customerName: sold.customerName, shopName: sold.shopName, packageName: sold.packageName, url: `${window.location.origin}${PACKAGE_CARD_PATH}/${sold.id}` }), sold.customerPhone)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Send on WhatsApp
            </a>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={() => setLeaving(true)}>Customer wants to leave</Button>
        </div>
      )}
      {sold.refundNow !== null && leaving && (
        <div className={styles.box}>
          <p>{`Paid: ${money(sold.paid)}`}</p>
          <p>{`Used services at full price: ${money(packageFullPrice(sold.items.map((i) => ({ times: i.used, fullPrice: i.fullPrice }))))}`}</p>
          <p><strong>{`Pay back to the customer: ${money(sold.refundNow)}`}</strong></p>
          <p className={dash.rowMeta}>Pay this amount yourself. The package then closes and cannot be opened again.</p>
          <div className={styles.actions}>
            <Button type="button" disabled={busy} onClick={() => void run(() => send(`${path}/leave`, "POST", { refund: sold.refundNow }))}>{sold.refundNow > 0 ? "I paid it back, close" : "Close the package"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setLeaving(false)}>Keep the package</Button>
          </div>
        </div>
      )}
      {error && <p className={`${dash.banner} ${dash.bannerError}`} role="alert">{error}</p>}
    </article>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { DASHBOARD_PATHS, KNOWN_CUSTOMERS_MAX_PER_REQUEST, joinWhatsAppText, parseKnownCustomerLines } from "@barbercue/shared";
import type { KnownCustomersImportInput, KnownCustomersImportResultDto, KnownCustomersPageDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { MAX_FILE_BYTES, contactFileToList, hasAcceptedExtension } from "../../lib/contact-file";
import { canPickContacts, pickContacts } from "../../lib/contact-picker";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { whatsappLink } from "../../lib/whatsapp";
import { Button } from "../ui/Button";
import type { ShopLink } from "./use-shop-link";
import styles from "./dashboard.module.css";
import filterStyles from "./customer-filter.module.css";
import invite from "./invite.module.css";

const people = (n: number) => `${n} number${n === 1 ? "" : "s"}`;

/** What a check found or a save did, in one sentence per fact. */
export function importSummary(r: KnownCustomersImportResultDto): string {
  const parts = [r.saved ? `${people(r.added)} saved.` : `${people(r.added)} will be added.`];
  if (r.alreadyOnList > 0) parts.push(`${people(r.alreadyOnList)} already on your list.`);
  if (r.repeatedInList > 0) parts.push(`${people(r.repeatedInList)} repeated.`);
  if (r.invalid.length > 0) {
    const lines = r.invalid.slice(0, 10).map((i) => i + 1).join(", ");
    parts.push(`${people(r.invalid.length)} not valid, so left out (entry ${lines}${r.invalid.length > 10 ? " and more" : ""}).`);
  }
  return parts.join(" ");
}

/**
 * Issue DropBox #11: the owner adds the customers the shop already had, so the directory can show who is an existing
 * customer and who is new from FastQue. One person at a time, from the phone's contacts, or a whole list (check first,
 * then save). FastQue contacts nobody; the shop can open a ready WhatsApp invitation for each person.
 */
export function KnownCustomersPanel({ salonId, shop = null, onChanged }: { salonId: string; shop?: ShopLink | null; onChanged: () => void }) {
  const { language } = useSiteLanguage();
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.knownCustomers}`;
  const [page, setPage] = useState<KnownCustomersPageDto | null>(null);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KnownCustomersImportResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [one, setOne] = useState({ phone: "", name: "" });

  const load = useCallback(
    async (q: string, offset = 0) => {
      const params = new URLSearchParams({ offset: String(offset) });
      if (q.trim()) params.set("q", q.trim());
      try {
        const next = await apiFetch<KnownCustomersPageDto>(`${base}?${params}`);
        setPage((old) => (offset > 0 && old ? { ...next, items: [...old.items, ...next.items] } : next));
      } catch (err) {
        // An older server without this list: show nothing rather than an error on the Customers page.
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(err instanceof ApiError ? err.message : "Could not load your list.");
      }
    },
    [base],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(search), search ? 400 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  async function send(contacts: KnownCustomersImportInput["contacts"], save: boolean): Promise<KnownCustomersImportResultDto | null> {
    setError(null);
    setNote(null);
    setResult(null);
    if (contacts.length === 0 || contacts.length > KNOWN_CUSTOMERS_MAX_PER_REQUEST) {
      setError(contacts.length === 0 ? "Add at least one phone number." : `Add at most ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} numbers at a time.`);
      return null;
    }
    setBusy(true);
    try {
      const answer = await apiFetch<KnownCustomersImportResultDto>(base, { method: "POST", body: JSON.stringify({ contacts, save }) });
      setResult(answer);
      if (answer.saved) {
        setSearch("");
        await load("");
        onChanged();
      }
      return answer;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submit(save: boolean) {
    if ((await send(parseKnownCustomerLines(text), save))?.saved) setText("");
  }

  async function addOne(event: React.FormEvent) {
    event.preventDefault();
    const name = one.name.trim();
    const answer = await send(one.phone.trim() ? [{ phone: one.phone.trim(), ...(name ? { name } : {}) }] : [], true);
    if (answer && answer.invalid.length === 0) setOne({ phone: "", name: "" });
  }

  async function addFromPhone() {
    const contacts = await pickContacts().catch(() => []);
    if (contacts.length > 0) await send(contacts.slice(0, KNOWN_CUSTOMERS_MAX_PER_REQUEST), true);
  }

  function markInvited(id: string) {
    const invitedAt = new Date().toISOString();
    setPage((p) => p && { ...p, items: p.items.map((k) => (k.id === id ? { ...k, invitedAt } : k)) });
    apiFetch(`${base}/${id}/${DASHBOARD_PATHS.invited}`, { method: "POST" }).catch(() => undefined);
  }

  async function remove(id: string, phone: string) {
    if (!window.confirm(`Remove ${phone} from your existing customers list?`)) return;
    setError(null);
    try {
      await apiFetch(`${base}/${id}`, { method: "DELETE" });
      await load(search);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove this number.");
    }
  }

  async function readFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setResult(null);
    if (!hasAcceptedExtension(file.name)) return setError("Use a .csv, .txt or .vcf contacts file.");
    if (file.size > MAX_FILE_BYTES) return setError("That file is larger than 512 KB.");
    const read = contactFileToList(await file.text(), file.name);
    if (read.found === 0) return setError(`No phone numbers could be read from ${file.name}.`);
    setText(read.text);
    const notes = read.problems.slice(0, 3).map((p) => `${p.where}: ${p.message}`).join(" ");
    setNote(`Read ${people(read.found)} from ${file.name}. Review the list, then press Check.${notes ? ` ${notes}` : ""}`);
  }

  if (missing) return null;
  const ready = result !== null && !result.saved && result.added > 0;
  return (
    <details className={filterStyles.bar}>
      <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center" }}>
        Your existing customers{page && !search.trim() ? ` (${page.total})` : ""}
      </summary>
      <p className={styles.rowMeta}>
        Add the customers your shop had before FastQue. They are then marked as existing, and everyone else who books or joins the
        queue is shown as new. Only you can see this list. FastQue contacts nobody on it; you can invite each person from your own
        WhatsApp.
      </p>
      <form className={invite.add} onSubmit={(e) => void addOne(e)}>
        <div className={filterStyles.field}>
          <label className={filterStyles.label} htmlFor="known-customer-phone">Phone number</label>
          <input id="known-customer-phone" type="tel" inputMode="tel" autoComplete="off" maxLength={32} className={filterStyles.input} value={one.phone} onChange={(e) => setOne({ ...one, phone: e.target.value })} />
        </div>
        <div className={filterStyles.field}>
          <label className={filterStyles.label} htmlFor="known-customer-name">Name (optional)</label>
          <input id="known-customer-name" autoComplete="off" maxLength={60} className={filterStyles.input} value={one.name} onChange={(e) => setOne({ ...one, name: e.target.value })} />
        </div>
        <Button type="submit" disabled={busy || !one.phone.trim()}>Add</Button>
      </form>
      {canPickContacts() && <Button type="button" variant="outline" disabled={busy} onClick={() => void addFromPhone()}>Choose from phone contacts</Button>}
      <details>
        <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Add many at once</summary>
      <div className={filterStyles.field}>
        <label className={filterStyles.label} htmlFor="known-customers-text">
          One person per line: phone number, then a comma and the name if you want. Up to {KNOWN_CUSTOMERS_MAX_PER_REQUEST} at a time.
        </label>
        <textarea
          id="known-customers-text"
          className={filterStyles.input}
          rows={5}
          value={text}
          onChange={(e) => { setText(e.target.value); setResult(null); }}
          placeholder="98765 43210, Asha Rao"
          spellCheck={false}
          autoComplete="off"
        />
        <label className={filterStyles.label} htmlFor="known-customers-file">Or read the numbers from a .csv, .txt or .vcf file</label>
        <input id="known-customers-file" type="file" accept=".csv,.txt,.vcf,.vcard,text/csv,text/plain,text/vcard,text/x-vcard" onChange={(e) => void readFile(e)} />
      </div>
      <div className={filterStyles.chips}>
        <Button type="button" variant="outline" onClick={() => void submit(false)} disabled={busy || !text.trim()}>Check</Button>
        {ready && <Button type="button" onClick={() => void submit(true)} disabled={busy}>Save {people(result.added)}</Button>}
      </div>
      </details>
      <div role="status" aria-live="polite">
        {note && <p className={styles.rowMeta}>{note}</p>}
        {result && <p className={styles.rowMeta}>{importSummary(result)}</p>}
      </div>
      {error && <p className={`${styles.banner} ${styles.bannerError}`} role="alert">{error}</p>}

      {page && (page.total > 0 || search) && (
        <>
          <div className={filterStyles.field}>
            <label className={filterStyles.label} htmlFor="known-customers-search">Search your list</label>
            <input id="known-customers-search" type="search" className={filterStyles.input} value={search} maxLength={60} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
          </div>
          {page.items.length === 0 && <p className={styles.rowMeta}>No one on your list matches.</p>}
          <ul className={styles.rowList} style={{ margin: "12px 0" }}>
            {page.items.map((k) => (
              <li key={k.id} className={styles.row}>
                <span style={{ minWidth: 0, flex: "1 1 160px" }}>
                  <span className={styles.rowTitle}>{k.name ?? k.phone}</span>
                  {k.name && <span className={styles.rowMeta}> · {k.phone}</span>}
                  {k.invitedAt && <span className={invite.done}>Invited</span>}
                </span>
                <span className={invite.actions}>
                  {shop && (
                    <a
                      className={k.invitedAt ? `${invite.whatsapp} ${invite.again}` : invite.whatsapp}
                      href={whatsappLink(joinWhatsAppText(language, { customerName: k.name, shopName: shop.name, url: shop.url }), k.phone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Invite ${k.name ?? k.phone} on WhatsApp`}
                      onClick={() => markInvited(k.id)}
                    >
                      Invite
                    </a>
                  )}
                  <button type="button" className={filterStyles.clear} aria-label={`Remove ${k.name ?? k.phone}`} onClick={() => void remove(k.id, k.phone)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
          {page.nextOffset !== null && <Button type="button" variant="outline" onClick={() => void load(search, page.nextOffset ?? 0)}>Show more</Button>}
        </>
      )}
    </details>
  );
}

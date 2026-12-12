"use client";

import { useCallback, useEffect, useState } from "react";
import { DASHBOARD_PATHS, KNOWN_CUSTOMERS_MAX_PER_REQUEST, parseKnownCustomerLines } from "@barbercue/shared";
import type { KnownCustomersImportResultDto, KnownCustomersPageDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { MAX_FILE_BYTES, contactFileToList, hasAcceptedExtension } from "../../lib/contact-file";
import { Button } from "../ui/Button";
import styles from "./dashboard.module.css";
import filterStyles from "./customer-filter.module.css";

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
 * customer and who is new from FastQue. Check first, then save. Nobody on the list is contacted.
 */
export function KnownCustomersPanel({ salonId, onChanged }: { salonId: string; onChanged: () => void }) {
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.knownCustomers}`;
  const [page, setPage] = useState<KnownCustomersPageDto | null>(null);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KnownCustomersImportResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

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

  async function submit(save: boolean) {
    const contacts = parseKnownCustomerLines(text);
    setError(null);
    setNote(null);
    setResult(null);
    if (contacts.length === 0) return setError("Add at least one phone number.");
    if (contacts.length > KNOWN_CUSTOMERS_MAX_PER_REQUEST) return setError(`Add at most ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} numbers at a time.`);
    setBusy(true);
    try {
      const answer = await apiFetch<KnownCustomersImportResultDto>(base, { method: "POST", body: JSON.stringify({ contacts, save }) });
      setResult(answer);
      if (answer.saved) {
        setText("");
        setSearch("");
        await load("");
        onChanged();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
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
        queue is shown as new. Only you can see this list, and nobody on it is contacted.
      </p>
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
                </span>
                <button type="button" className={filterStyles.clear} aria-label={`Remove ${k.name ?? k.phone}`} onClick={() => void remove(k.id, k.phone)}>Remove</button>
              </li>
            ))}
          </ul>
          {page.nextOffset !== null && <Button type="button" variant="outline" onClick={() => void load(search, page.nextOffset ?? 0)}>Show more</Button>}
        </>
      )}
    </details>
  );
}

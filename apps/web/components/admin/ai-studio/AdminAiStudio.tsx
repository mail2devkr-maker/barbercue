"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ADMIN_PATHS,
  AI_STUDIO_PATHS as P,
  type AdminSalonOptionDto,
  type AiStudioAdminDto,
  type AiStudioRollout,
  type UpdateAiStudioAdminSettingsInput,
} from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../lib/api";
import { SearchCombobox } from "../filters/SearchCombobox";
import { salonText } from "../filters/scope";
import s from "../video-studio/video-studio.module.css";

const ROLLOUT: Record<AiStudioRollout, string> = { OFF: "Off for everyone", PILOT: "Only chosen shops", ALL: "On for all shops" };
const NUMBERS = [
  ["freeMonthlyCredits", "Free credits for each shop every month", 0, 1000],
  ["maxDailyRendersPerSalon", "Most videos a shop can make in one day", 1, 200],
  ["retentionDays", "Delete unused projects after (days)", 7, 730],
] as const;
const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
const size = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);

function ShopSearch({ label, value, onChange }: { label: string; value: AdminSalonOptionDto | null; onChange: (s: AdminSalonOptionDto | null) => void }) {
  const find = useCallback(
    (q: string) => apiFetch<AdminSalonOptionDto[]>(`${ADMIN_PATHS.admin}/${ADMIN_PATHS.analytics}/${ADMIN_PATHS.salonOptions}?${new URLSearchParams({ q })}`),
    [],
  );
  return (
    <SearchCombobox
      label={label}
      icon="store"
      placeholder="Type a salon name or Shop ID"
      value={value}
      onChange={onChange}
      search={find}
      keyOf={(x) => x.id}
      textOf={salonText}
      render={(x) => ({ title: x.name, sub: [x.publicId, x.area, x.city].filter(Boolean).join(" · ") })}
      emptyText="No salon matches."
    />
  );
}

/** FastQue's controls for the owners' AI Marketing Studio: who may use it, limits, templates, credits and numbers. */
export function AdminAiStudio() {
  const [data, setData] = useState<AiStudioAdminDto | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shop, setShop] = useState<AdminSalonOptionDto | null>(null);
  const [amount, setAmount] = useState("5");
  const [reason, setReason] = useState("");
  // Stays the same until a grant succeeds, so pressing the button again after an error never gives twice.
  const [grantKey, setGrantKey] = useState(() => crypto.randomUUID());

  const run = useCallback(async (fn: () => Promise<AiStudioAdminDto>, message: string | null) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setData(await fn());
      setDone(message);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void run(() => apiFetch<AiStudioAdminDto>(P.admin), null), 0);
    return () => clearTimeout(t);
  }, [run]);

  const save = (body: UpdateAiStudioAdminSettingsInput, message = "Saved.") =>
    run(() => apiFetch<AiStudioAdminDto>(P.admin, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), message);

  async function saveNumbers(e: React.FormEvent) {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)]));
    if (await save(body)) setDraft({});
  }
  async function grant(e: React.FormEvent) {
    e.preventDefault();
    if (!shop) return;
    const body = JSON.stringify({ salonId: shop.id, amount: Number(amount), reason, grantKey });
    const ok = await run(
      () => apiFetch<AiStudioAdminDto>(`${P.admin}/${P.credits}`, { method: "POST", headers: { "Content-Type": "application/json" }, body }),
      `Gave ${amount} credits to ${shop.name}.`,
    );
    if (ok) {
      setShop(null);
      setReason("");
      setGrantKey(crypto.randomUUID());
    }
  }

  const settings = data?.settings;
  const st = data?.stats;
  const templateName = (id: string) => data?.templates.find((t) => t.id === id)?.name ?? id;
  return (
    <main className={s.page}>
      <header>
        <h1 className={s.title}>AI Marketing Studio</h1>
        <p className={s.lead}>Shop owners turn their photos and clips into reels and posts in the FastQue app. It runs on our own server and uses no paid AI service.</p>
      </header>
      {error && <p className={s.error} role="alert">{error}</p>}
      {done && <p className={s.ok} role="status">{done}</p>}
      {!data && !error && <p className={s.muted}>Loading…</p>}
      {data && settings && st && (
        <>
          {!data.ready && (
            <section className={s.notice} role="status">
              <strong>This server cannot make videos yet.</strong>
              <ul>{data.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>
          )}
          <section className={s.budget} aria-label="Numbers">
            {(
              [
                ["Made today", st.videosToday],
                ["Made this month", st.videosThisMonth],
                ["Made in total", st.videosTotal],
                ["Shops using it this month", st.activeShopsThisMonth],
                ["Finished without a problem", st.successRate === null ? "No videos yet" : `${st.successRate}%`],
                ["Average time to make a video", st.averageRenderSeconds === null ? "No videos yet" : `${st.averageRenderSeconds} sec`],
                ["Waiting now", st.waiting],
                ["Files stored", size(st.storageBytes)],
                ["Extra credits given", st.creditsGranted],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <span className={s.muted}>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </section>

          <section className={s.card}>
            <fieldset className={s.fieldset} disabled={busy}>
              <legend className={s.label}>Who can use it</legend>
              <div className={s.chips}>
                {(Object.keys(ROLLOUT) as AiStudioRollout[]).map((r) => (
                  <label key={r} className={settings.rollout === r ? `${s.chip} ${s.chipOn}` : s.chip}>
                    <input type="radio" name="rollout" checked={settings.rollout === r} onChange={() => void save({ rollout: r }, `${ROLLOUT[r]}. Saved.`)} />
                    {ROLLOUT[r]}
                  </label>
                ))}
              </div>
            </fieldset>
            {settings.rollout === "PILOT" && (
              <>
                <ShopSearch
                  label="Add a shop"
                  value={null}
                  onChange={(x) => {
                    if (x && !settings.pilotSalonIds.includes(x.id)) void save({ pilotSalonIds: [...settings.pilotSalonIds, x.id] }, `${x.name} added.`);
                  }}
                />
                {data.pilotShops.length === 0 && <p className={s.muted}>No shops chosen yet.</p>}
                {data.pilotShops.map((x) => (
                  <div key={x.id} className={s.row}>
                    <span>{x.name}</span>
                    <button type="button" className={s.btnGhost} disabled={busy} aria-label={`Remove ${x.name}`} onClick={() => void save({ pilotSalonIds: settings.pilotSalonIds.filter((id) => id !== x.id) }, `${x.name} removed.`)}>
                      Remove
                    </button>
                  </div>
                ))}
              </>
            )}
          </section>

          <form className={s.card} onSubmit={(e) => void saveNumbers(e)}>
            <h2 className={s.subtitle}>Credits and limits</h2>
            <p className={s.muted}>One finished video or post uses one credit. A failed or cancelled one uses none.</p>
            <div className={s.grid}>
              {NUMBERS.map(([key, label, min, max]) => (
                <label key={key} className={s.field}>
                  <span className={s.label}>{label}</span>
                  <input className={s.input} type="number" required min={min} max={max} step={1} value={draft[key] ?? String(settings[key])} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
                </label>
              ))}
            </div>
            <button type="submit" className={s.btn} disabled={busy || Object.keys(draft).length === 0}>Save limits</button>
          </form>

          <form className={s.card} onSubmit={(e) => void grant(e)}>
            <h2 className={s.subtitle}>Give extra credits</h2>
            <ShopSearch label="Shop" value={shop} onChange={setShop} />
            <div className={s.grid}>
              <label className={s.field}>
                <span className={s.label}>Credits</span>
                <input className={s.input} type="number" required min={1} max={500} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label className={s.field}>
                <span className={s.label}>Reason</span>
                <input className={s.input} required minLength={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Festival reward" />
              </label>
            </div>
            <button type="submit" className={s.btn} disabled={busy || !shop}>Give credits</button>
          </form>

          <section className={s.card}>
            <h2 className={s.subtitle}>Templates</h2>
            <p className={s.muted}>Unticked templates disappear from the app at once. No app update is needed.</p>
            <div className={s.grid}>
              {data.templates.map((t) => {
                const on = !settings.disabledTemplateIds.includes(t.id);
                return (
                  <label key={t.id} className={s.confirm}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={busy}
                      onChange={() => void save({ disabledTemplateIds: on ? [...settings.disabledTemplateIds, t.id] : settings.disabledTemplateIds.filter((x) => x !== t.id) }, `${t.name} is ${on ? "off" : "on"}.`)}
                    />
                    {t.name}
                  </label>
                );
              })}
            </div>
          </section>

          {(st.byTemplate.length > 0 || st.byCity.length > 0) && (
            <section className={s.budget} aria-label="This month">
              <div>
                <span className={s.label}>Most used templates this month</span>
                {st.byTemplate.map((x) => <span key={x.templateId}>{templateName(x.templateId)}: {x.count}</span>)}
              </div>
              <div>
                <span className={s.label}>Cities this month</span>
                {st.byCity.map((x) => <span key={x.city}>{x.city}: {x.count}</span>)}
              </div>
            </section>
          )}
          {st.recentFailures.length > 0 && (
            <section className={s.card}>
              <h2 className={s.subtitle}>Recent problems</h2>
              {st.recentFailures.map((f) => (
                <p key={f.id} className={s.muted}>{new Date(f.createdAt).toLocaleString("en-IN")} · {f.salonName} · {f.errorMessage}</p>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}

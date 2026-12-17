"use client";

import { useEffect, useState } from "react";
import { cancellationChargeSettingsSchema, type CancellationChargeSettingsDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";

/** The owner decides whether late cancellations and no-shows are charged. Off unless turned on. */
export function CancellationChargeSettings({ salonId }: { salonId: string }) {
  const path = `dashboard/salons/${salonId}/cancellation-charges`;
  const [enabled, setEnabled] = useState(false);
  const [chargeType, setChargeType] = useState<CancellationChargeSettingsDto["chargeType"] | null>(null);
  const [late, setLate] = useState("0");
  const [noShow, setNoShow] = useState("0");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<CancellationChargeSettingsDto>(path)
      .then((s) => {
        if (!active || !s?.chargeType) return;
        setEnabled(s.enabled);
        setChargeType(s.chargeType);
        setLate(String(s.lateCancellationValue));
        setNoShow(String(s.noShowValue));
      })
      .catch((err) => { if (active) setMessage(err instanceof ApiError ? err.message : "Could not load this setting."); });
    return () => { active = false; };
  }, [path]);

  async function save() {
    const parsed = cancellationChargeSettingsSchema.safeParse({ enabled, chargeType, lateCancellationValue: Number(late), noShowValue: Number(noShow) });
    if (!parsed.success) return setMessage("Enter amounts of 0 or more (a percentage cannot be more than 100).");
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch(path, { method: "PUT", body: JSON.stringify(parsed.data) });
      setMessage("Saved.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section style={{ marginTop: 24 }}>
      <h2>Cancellation charges</h2>
      {chargeType === null ? (
        <p role="status">{message ?? "Loading…"}</p>
      ) : (
        <>
          <label>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Charge for late cancellation and no-show
          </label>
          {!enabled && <p>Customers are not charged anything.</p>}
          {enabled && (
            <p>
              <label>
                Charge in{" "}
                <select value={chargeType} onChange={(e) => setChargeType(e.target.value as CancellationChargeSettingsDto["chargeType"])}>
                  <option value="PERCENTAGE">percent of price</option>
                  <option value="FLAT">rupees</option>
                </select>
              </label>{" "}
              <label>Late cancellation <input inputMode="decimal" value={late} onChange={(e) => setLate(e.target.value)} size={6} /></label>{" "}
              <label>No-show <input inputMode="decimal" value={noShow} onChange={(e) => setNoShow(e.target.value)} size={6} /></label>
            </p>
          )}
          <p>
            <button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save cancellation charges"}</button>
          </p>
          {message && <p role="status">{message}</p>}
        </>
      )}
    </section>
  );
}

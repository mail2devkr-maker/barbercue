"use client";

import { useState } from "react";
import { EMPLOYEE_PATHS, ONBOARDING_MEDIA_LIMITS, type AdminOnboardingApplicationDto, type OnboardingReviewUploadCategory } from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../lib/api";
import { ADMIN_ONBOARDING } from "../../../lib/onboarding";
import local from "../../../app/(dashboard)/dashboard/admin/onboarding-review/onboarding-admin.module.css";

const SHOP_PHOTO_KINDS: ReadonlyArray<{ value: OnboardingReviewUploadCategory; label: string }> = [
  { value: "EXTERIOR", label: "Shop front" },
  { value: "INTERIOR", label: "Inside" },
  { value: "STATIONS", label: "Chairs" },
  { value: "RECEPTION", label: "Reception" },
  { value: "LOGO", label: "Logo" },
  { value: "OTHER", label: "Other" },
];

/**
 * Issue DropBox #15: adds a missing menu card or shop photo from the review page. The server checks the file, keeps it
 * private and writes who added it to the review trail. It does not make a photo public.
 */
export function ReviewPhotoUpload({ applicationId, kind, disabled, onUploaded }: { applicationId: string; kind: "menu" | "shop"; disabled?: boolean; onUploaded: () => void | Promise<void> }) {
  const [category, setCategory] = useState<OnboardingReviewUploadCategory>("EXTERIOR");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const inputId = `review-upload-${kind}`;

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setDone(false);
    if (file.size > ONBOARDING_MEDIA_LIMITS.maxBytes) return setError("That photo is larger than 10 MB. Choose a smaller photo.");
    const body = new FormData();
    body.append("category", kind === "menu" ? "MENU" : category);
    body.append("image", file);
    setBusy(true);
    try {
      await apiFetch<AdminOnboardingApplicationDto>(`${ADMIN_ONBOARDING}/${applicationId}/${EMPLOYEE_PATHS.media}`, { method: "POST", body });
      setDone(true);
      await onUploaded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The photo could not be uploaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "end", margin: "8px 0" }}>
      {kind === "shop" && (
        <label className={local.formField}>
          Photo of
          <select value={category} disabled={busy} onChange={(e) => setCategory(e.target.value as OnboardingReviewUploadCategory)}>
            {SHOP_PHOTO_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
      )}
      <label className={local.formField} htmlFor={inputId}>
        {kind === "menu" ? "Upload menu card" : "Upload shop photo"}
        <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || disabled} onChange={(e) => void upload(e)} />
      </label>
      <span role="status" aria-live="polite" style={{ fontSize: ".8rem" }}>{busy ? "Uploading…" : done ? "Photo added." : ""}</span>
      {error && <p className={local.warn} role="alert" style={{ margin: 0, flexBasis: "100%" }}>{error}</p>}
    </div>
  );
}

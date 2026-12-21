"use client";

import { useCallback, useEffect, useState } from "react";
import { USER_AVATAR_MAX_BYTES, USER_GENDERS } from "@barbercue/shared";
import type { UserProfileDto } from "@barbercue/shared";
import { apiFetch, apiFetchBlob, ApiError } from "../../lib/api";
import { Button } from "../ui/Button";

const PATH = "users/me/profile";
const GENDER_LABEL: Record<(typeof USER_GENDERS)[number], string> = {
  MALE: "Male",
  FEMALE: "Female",
  OTHER: "Other",
  PREFER_NOT_TO_SAY: "Prefer not to say",
};

const field: React.CSSProperties = { display: "grid", gap: 4, marginBottom: 12 };
const input: React.CSSProperties = { padding: "8px 10px", border: "1px solid var(--bc-border, #ccc)", borderRadius: 8, font: "inherit", width: "100%" };

/**
 * My Profile for any signed-in account (customer, owner, staff): name, gender, contact email, address and a picture.
 * The sign-in email and phone are shown read-only; the contact email here does not change how the person signs in.
 */
export function MyProfileCard() {
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [form, setForm] = useState({ displayName: "", gender: "", contactEmail: "", addressLine: "", city: "", postalCode: "" });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAvatar = useCallback(async (has: boolean) => {
    if (!has) { setAvatarUrl(null); return; }
    try {
      const { blob } = await apiFetchBlob(`${PATH}/avatar`);
      setAvatarUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
    } catch { setAvatarUrl(null); }
  }, []);

  const apply = useCallback((p: UserProfileDto) => {
    setProfile(p);
    setForm({
      displayName: p.displayName ?? "", gender: p.gender ?? "", contactEmail: p.contactEmail ?? "",
      addressLine: p.addressLine ?? "", city: p.city ?? "", postalCode: p.postalCode ?? "",
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<UserProfileDto>(PATH)
      .then((p) => { if (!cancelled) { apply(p); void loadAvatar(p.hasAvatar); } })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof ApiError ? e.message : "Could not load your profile."); });
    return () => { cancelled = true; };
  }, [apply, loadAvatar]);

  async function save() {
    setBusy(true); setError(null); setNote(null);
    try {
      const p = await apiFetch<UserProfileDto>(PATH, {
        method: "PUT",
        body: JSON.stringify({
          displayName: form.displayName, gender: form.gender || null, contactEmail: form.contactEmail,
          addressLine: form.addressLine, city: form.city, postalCode: form.postalCode,
        }),
      });
      apply(p); setNote("Profile saved.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save your profile.");
    } finally { setBusy(false); }
  }

  async function pickAvatar(file: File | undefined) {
    if (!file) return;
    if (file.size > USER_AVATAR_MAX_BYTES) { setError("That picture is larger than 2 MB."); return; }
    setBusy(true); setError(null); setNote(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const p = await apiFetch<UserProfileDto>(`${PATH}/avatar`, { method: "POST", body });
      setProfile(p); await loadAvatar(p.hasAvatar); setNote("Picture updated.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not upload that picture.");
    } finally { setBusy(false); }
  }

  async function removeAvatar() {
    setBusy(true); setError(null); setNote(null);
    try {
      const p = await apiFetch<UserProfileDto>(`${PATH}/avatar`, { method: "DELETE" });
      setProfile(p); setAvatarUrl(null); setNote("Picture removed.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove the picture.");
    } finally { setBusy(false); }
  }

  if (!profile && !error) return <p>Loading…</p>;
  if (!profile) return <p role="alert">{error}</p>;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <section aria-label="My Profile" style={{ maxWidth: 520 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt="Your profile picture" width={72} height={72} style={{ borderRadius: "50%", objectFit: "cover" }} />
        ) : (
          <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: "50%", background: "var(--bc-surface, #eee)", display: "grid", placeItems: "center", fontSize: 28 }}>
            {(form.displayName || "?").slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: "grid", gap: 6 }}>
          <label style={{ cursor: "pointer", textDecoration: "underline" }}>
            {avatarUrl ? "Change picture" : "Add a picture"}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => { void pickAvatar(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {avatarUrl && <button type="button" onClick={() => void removeAvatar()} disabled={busy} style={{ all: "unset", cursor: "pointer", textDecoration: "underline" }}>Remove picture</button>}
          <small>JPEG, PNG or WebP, up to 2 MB. Only you can see it.</small>
        </div>
      </div>

      <div style={field}><label htmlFor="mp-name">Name</label><input id="mp-name" style={input} value={form.displayName} maxLength={80} onChange={set("displayName")} /></div>
      <div style={field}>
        <label htmlFor="mp-gender">Gender</label>
        <select id="mp-gender" style={input} value={form.gender} onChange={set("gender")}>
          <option value="">Not set</option>
          {USER_GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
        </select>
      </div>
      <div style={field}>
        <label htmlFor="mp-email">Contact email</label>
        <input id="mp-email" type="email" style={input} value={form.contactEmail} maxLength={254} onChange={set("contactEmail")} />
        <small>Used for your profile only. It does not change how you sign in{profile.signInEmail ? ` (sign-in email: ${profile.signInEmail})` : ""}.</small>
      </div>
      {profile.signInPhone && <div style={field}><label>Sign-in phone</label><input style={input} value={profile.signInPhone} readOnly /></div>}
      <div style={field}><label htmlFor="mp-addr">Address</label><input id="mp-addr" style={input} value={form.addressLine} maxLength={200} onChange={set("addressLine")} /></div>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
        <div style={field}><label htmlFor="mp-city">City</label><input id="mp-city" style={input} value={form.city} maxLength={80} onChange={set("city")} /></div>
        <div style={field}><label htmlFor="mp-pin">PIN code</label><input id="mp-pin" style={input} value={form.postalCode} maxLength={12} onChange={set("postalCode")} /></div>
      </div>

      <Button type="button" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save profile"}</Button>
      {note && <p role="status">{note}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

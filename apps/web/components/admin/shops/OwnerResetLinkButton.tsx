"use client";

import { useState } from "react";
import { ADMIN_PATHS } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";
import { Button } from "../../ui/Button";
import s from "./owner-reset-link.module.css";

type Result = { url: string; expiresAt: string; ownerPhone: string | null; ownerEmail: string | null; whatsappUrl: string | null };

/**
 * Issue DropBox #7: onboarded owners often have a placeholder email, so "Forgot password" cannot
 * reach them. A platform admin issues a single-use, 60-minute reset LINK (fresh authenticator code
 * required) and sends it on WhatsApp. The admin never sets or sees the password.
 */
export function OwnerResetLinkButton({ shopId, shopName }: { shopId: string; shopName: string }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);

  function close() {
    setOpen(false);
    setCode("");
    setError(null);
    setResult(null);
    setCopied(false);
  }

  async function issue() {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await apiFetch<Result>(`${ADMIN_PATHS.admin}/${ADMIN_PATHS.shops}/${shopId}/owner-password-link`, {
          method: "POST",
          body: JSON.stringify({ totpCode: code }),
        }),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Owner reset link
      </Button>
      {open && (
        <div className={s.backdrop} role="presentation" onClick={close}>
          <div className={s.dialog} role="dialog" aria-modal="true" aria-labelledby={`orl-${shopId}`} onClick={(e) => e.stopPropagation()}>
            <h3 id={`orl-${shopId}`} className={s.title}>Owner password reset link</h3>
            <p className={s.muted}>{shopName}</p>
            {!result ? (
              <>
                <p className={s.text}>
                  Creates a one-time link (valid 60 minutes) for the shop owner to choose a new password. You never see the
                  password. Any older link stops working, all of the owner&apos;s sessions sign out after the reset, and this is
                  recorded in the audit log.
                </p>
                <label className={s.label} htmlFor={`orl-code-${shopId}`}>Your authenticator code</label>
                <input
                  id={`orl-code-${shopId}`}
                  className={s.input}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="6-digit code"
                />
                {error && <p className={s.error} role="alert">{error}</p>}
                <div className={s.actions}>
                  <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
                  <Button type="button" onClick={() => void issue()} disabled={busy || code.length !== 6}>
                    {busy ? "Creating…" : "Create link"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className={s.ok}>Link created. It works once and expires at {new Date(result.expiresAt).toLocaleTimeString()}.</p>
                {result.ownerEmail && (
                  <p className={s.text}>The owner signs in with <strong>{result.ownerEmail}</strong> after choosing the new password.</p>
                )}
                <div className={s.actions}>
                  {result.whatsappUrl ? (
                    <a className={s.whatsapp} href={result.whatsappUrl} target="_blank" rel="noopener noreferrer">
                      Send on WhatsApp{result.ownerPhone ? ` (${result.ownerPhone})` : ""}
                    </a>
                  ) : (
                    <p className={s.muted}>No phone number on file. Copy the link and share it securely.</p>
                  )}
                  <Button type="button" variant="secondary" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Button>
                  <Button type="button" variant="outline" onClick={close}>Done</Button>
                </div>
                <p className={s.muted}>Do not open this link yourself: it is the owner&apos;s.</p>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

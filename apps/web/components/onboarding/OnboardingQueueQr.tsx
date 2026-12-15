"use client";

import { BrandedQueueQr } from "../dashboard/BrandedQueueQr";

/**
 * The shop's customer queue QR, reserved when the employee submits the onboarding application.
 * The same link is copied onto the salon at approval, so a QR printed now keeps working; until the
 * shop is live it opens a "coming soon" page. Uses the same branded card as the owner's QR panel.
 */
export function OnboardingQueueQr({ url, salonName, address }: { url: string; salonName: string; address?: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong>Customer queue QR</strong>
      <BrandedQueueQr url={url} salonName={salonName} address={address || null} />
      <p style={{ margin: 0, overflowWrap: "anywhere" }}>
        <a href={url} target="_blank" rel="noreferrer">{url}</a>
      </p>
      <small>Shows &quot;coming soon&quot; until the shop is live. It stays the same after approval.</small>
    </div>
  );
}

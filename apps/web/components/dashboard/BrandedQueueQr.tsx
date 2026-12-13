"use client";

import type { Ref } from "react";
import { QRCodeSVG } from "qrcode.react";
import styles from "./dashboard.module.css";

export const FASTQUE_QR_MARK_SRC = "/brand/fastque-clean-mark.png";
export const FASTQUE_LOGO_SRC = "/brand/fastque-clean-lockup-transparent.png";
const QR_GOLD = "#FFE15C";
const QR_MAGENTA = "#F20A83";
const QR_BG = "#000000";

/**
 * The FastQue-branded "Scan to join the live queue" card (gold QR on black, salon name, tagline).
 * One design for every place a salon's queue QR is shown: the owner's Customer Queue QR panel and
 * the field-onboarding screens, so the QR an employee shows at submit matches the one the owner prints.
 */
export function BrandedQueueQr({
  url,
  salonName,
  address,
  containerRef,
}: {
  url: string;
  salonName: string;
  address?: string | null;
  containerRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={containerRef}
      className={styles.qrBox}
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        boxSizing: "border-box", width: "min(100%, 400px)", padding: "16px 18px 14px",
        borderRadius: 22, border: `2px solid ${QR_GOLD}`, backgroundColor: QR_BG, gap: 12,
      }}
    >
      <img src={FASTQUE_LOGO_SRC} alt="FastQue" width={180} height={53} style={{ objectFit: "contain", maxWidth: "100%" }} />
      <p style={{ margin: 0, fontSize: "clamp(16px, 3vw, 27px)", fontWeight: 800, lineHeight: 1.2, textAlign: "center",
        overflowWrap: "anywhere", background: `linear-gradient(90deg, ${QR_GOLD}, #FF3E57, ${QR_MAGENTA})`,
        WebkitBackgroundClip: "text", backgroundClip: "text", WebkitTextFillColor: "transparent", color: QR_GOLD,
      }}>{salonName}</p>
      <p style={{ margin: 0, fontSize: 15, color: "#F7F5F4", textAlign: "center" }}>Scan to join the live queue</p>
      <div style={{ width: "100%", padding: 10, border: `4px solid ${QR_MAGENTA}`, backgroundColor: QR_BG, borderRadius: 16, boxSizing: "border-box" }}>
        <QRCodeSVG
          aria-label={`Join ${salonName} Live Queue QR code`}
          value={url}
          size={200}
          style={{ display: "block", width: "100%", height: "auto" }}
          level="H"
          marginSize={4}
          fgColor={QR_GOLD}
          bgColor={QR_BG}
          imageSettings={{
            src: FASTQUE_QR_MARK_SRC, width: 46, height: 34, excavate: true, opacity: 1,
          }}
        />
      </div>
      <p style={{ margin: 0, fontSize: "clamp(12px, 2.5vw, 17px)", fontWeight: 800, color: QR_MAGENTA, textAlign: "center" }}>SCAN • JOIN • GET YOUR TURN</p>
      <p style={{ margin: 0, color: "#C9C3C4", fontSize: 12 }}>Powered by FastQue</p>
      {address && (
        <p style={{ margin: 0, maxWidth: "100%", color: "#C9C3C4", fontSize: 11, lineHeight: 1.35, textAlign: "center", overflowWrap: "anywhere" }}>
          {address}
        </p>
      )}
    </div>
  );
}

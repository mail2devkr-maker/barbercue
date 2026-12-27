"use client";

import { useSyncExternalStore } from "react";
import { Role } from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { useTipWords } from "../../lib/tips";
import dash from "../customer-dashboard/dash.module.css";
import { LanguageSwitcher } from "../language/LanguageSwitcher";
import { BrandLockup } from "../ui/BrandLockup";
import { TipFlow } from "./TipFlow";
import s from "./tips.module.css";

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/** Where an invoice QR leads. The code is after "#", so it never reaches a server log or another site. */
export function TipLinkPage() {
  const { t } = useTipWords();
  const { user, status } = useAuth();
  const link = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => null);
  const atBill = useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).get("at") === "bill", () => false);
  // Someone signed in as shop staff or as FastQue is a guest here: only customer accounts keep tips.
  const signedIn = !!user?.roles.includes(Role.CUSTOMER);
  return (
    <main className={s.page}>
      <div className={s.pageTop}>
        <BrandLockup compact canonicalArtwork />
        <LanguageSwitcher />
      </div>
      {link === null || status === "loading" ? (
        <p className={s.muted}>{t("loading")}</p>
      ) : link?.startsWith("pay:") ? (
        <TipFlow key={link} entry={{ kind: "order", orderId: link.split(":")[1] ?? "", key: link.split(":")[2] ?? "" }} />
      ) : link ? (
        <TipFlow key={`${link}:${signedIn}`} entry={{ kind: "link", link, signedIn, channel: atBill ? "CHECKOUT" : "INVOICE_QR" }} />
      ) : (
        <div className={dash.card} role="alert">{t("linkInvalid")}</div>
      )}
    </main>
  );
}

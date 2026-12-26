"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { isCustomerActivityType } from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { LanguageSwitcher } from "../language/LanguageSwitcher";
import { NotificationBell } from "../layout/NotificationBell";
import { ThemeSwitcher } from "../theme/ThemeSwitcher";
import { BrandLockup } from "../ui/BrandLockup";
import b from "./employee-portal-bar.module.css";

/** FastQue logo inside the employee portal. It always leads to the employee dashboard, never the public site. */
export function EmployeeLogo({ className = "", onClick, children }: { className?: string; onClick?: () => void; children?: ReactNode }) {
  return (
    <Link href="/employee" className={`${b.logo} ${className}`} aria-label="FastQue employee dashboard" onClick={onClick} data-keep-colors>
      <BrandLockup compact canonicalArtwork />
      {children}
    </Link>
  );
}

/**
 * Logo plus the controls the public site header used to supply (notifications, language, theme).
 * `inShell`: inside CrmShell the sidebar already has the logo on wide screens, so there only the
 * controls remain, at the top right of the page heading. Other portal pages show the full bar.
 */
export function EmployeePortalBar({ inShell = false, menu }: { inShell?: boolean; menu?: ReactNode }) {
  const { status } = useAuth();
  return (
    <div className={`${b.bar} ${inShell ? b.inShell : ""}`}>
      {menu}
      <EmployeeLogo className={b.barLogo} />
      <div className={b.controls}>
        {status === "authenticated" && <NotificationBell onlyTypes={isCustomerActivityType} />}
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>
    </div>
  );
}

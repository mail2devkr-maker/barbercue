"use client";

import { CONNECT_INBOX_CATEGORY_LABEL } from "@barbercue/shared";
import s from "../connect.module.css";

const SALON = ["ALL", "CUSTOMERS", "RECRUITMENT", "JOB_APPLICATIONS", "PART_TIME", "INSTANT_HIRING", "EMPLOYEES", "FREELANCERS", "PARTNERS", "SUPPORT", "ARCHIVED"] as const;
// A professional's inbox: the same categories, named from their side.
const PRO_LABEL: Partial<Record<string, string>> = { CUSTOMERS: "My bookings", JOB_APPLICATIONS: "My applications", EMPLOYEES: "Where I work" };

/** Unified inbox categories, each with its unread count (from the server). */
export function InboxCategories({ value, onChange, counts, professional = false }: { value: string; onChange: (v: string) => void; counts?: Record<string, { total: number; unread: number }>; professional?: boolean }) {
  return (
    <nav className={s.tabs} aria-label="Inbox categories">
      {SALON.map((k) => {
        const label = (professional && PRO_LABEL[k]) || CONNECT_INBOX_CATEGORY_LABEL[k];
        const n = counts?.[k];
        return (
          <button key={k} type="button" className={s.tab} aria-pressed={value === k} onClick={() => onChange(k)}>
            <span>{label}</span>
            {n && n.unread > 0 ? <span className={s.unread} aria-label={`${n.unread} unread`}>{n.unread}</span> : n ? <span className={s.count}>{n.total}</span> : null}
          </button>
        );
      })}
    </nav>
  );
}

"use client";

import { useEffect, useState } from "react";
import { DASHBOARD_PATHS, cardTasks, morningLines, morningTaskText } from "@barbercue/shared";
import type { MorningReportDto, MorningTask } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { formatShopTime } from "./format";
import { BtnLink, Card } from "./parts";
import ui from "./owner.module.css";

const PAGE: Record<MorningTask, string> = {
  visit_checks: "bookings",
  location: "location",
  unpaid: "invoices",
  win_back: "customers",
  photos: "photos-videos",
  offer: "offers",
  share: "marketing",
};

/** Yesterday, today and up to three things to do, each one tap away. The same numbers go to the owner's phone at 8. */
export function MorningReport({ salonId }: { salonId: string }) {
  const { language } = useSiteLanguage();
  const [report, setReport] = useState<MorningReportDto | null>(null);

  useEffect(() => {
    let left = false;
    apiFetch<MorningReportDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.morningReport}`)
      .then((r) => { if (!left) setReport(r); })
      .catch(() => { if (!left) setReport(null); }); // the dashboard works without it
    return () => { left = true; };
  }, [salonId]);

  if (!report) return null;
  const lines = morningLines(language, report, report.today.firstAt ? formatShopTime(report.today.firstAt, report.today.timezone) : null);
  const tasks = cardTasks(report);
  return (
    <div style={{ marginBottom: 16 }}>
      <Card title={lines.title} sub={`${lines.today} ${lines.yesterday}`}>
        {tasks.length > 0 && (
          <div className={ui.rowWrap} translate="no">
            {tasks.map((t) => (
              <BtnLink key={t.task} small href={`/dashboard/salons/${salonId}/${PAGE[t.task]}`}>
                {morningTaskText(language, t)}
              </BtnLink>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

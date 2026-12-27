"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { rememberJoin } from "../../lib/join-token";
import styles from "./seo-guides.module.css";

/** Where an owner lands from the link the AI Sales Agent sent: their shop's name and one button. */
export function JoinSalon({ token }: { token: string }) {
  const [shop, setShop] = useState<{ salon: string; city: string | null } | null | "gone">(null);
  useEffect(() => {
    let on = true;
    apiFetch<{ salon: string; city: string | null }>("sales-agent/join/open", { method: "POST", body: JSON.stringify({ token }) })
      .then((r) => {
        if (!on) return;
        rememberJoin(token);
        setShop(r);
      })
      .catch(() => on && setShop("gone"));
    return () => {
      on = false;
    };
  }, [token]);
  const known = shop && shop !== "gone" ? shop : null;
  return (
    <header aria-busy={!shop}>
      <p className={styles.eyebrow}>For salon owners · सैलून मालिकों के लिए</p>
      <h1>{known ? `Put ${known.salon} on FastQue` : "Put your shop on FastQue"}</h1>
      <p className={styles.lead}>
        {shop === "gone" ? "This link is no longer valid, but you can still register your shop." : "Create your owner account, add your services and prices, and turn on bookings or the live queue. It takes about 10 minutes."}
      </p>
      <p>अपना खाता बनाइए, सर्विस और दाम जोड़िए, फिर बुकिंग या लाइव क्यू शुरू कीजिए। लगभग 10 मिनट लगते हैं।</p>
      <nav className={styles.links} aria-label="Register">
        <Link href="/owner/register" className={styles.joinButton} data-keep-colors>Register my shop · दुकान जोड़ें</Link>
        <Link href="/contact-us">I need help · मदद चाहिए</Link>
      </nav>
    </header>
  );
}

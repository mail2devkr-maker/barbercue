"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { ApiError, apiFetch } from "../../../../../../../lib/api";
import { Button } from "../../../../../../../components/ui/Button";
import styles from "../../../admin.module.css";

/** Where ChatGPT sends the browser (GET chatgpt/authorize) to ask a platform admin for permission. */
export default function ApproveChatGptPage() {
  const { request } = useParams<{ request: string }>();
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  async function decide(approve: boolean) {
    setWorking(true);
    setError(null);
    try {
      const { redirectTo } = await apiFetch<{ redirectTo: string }>("admin/chatgpt/decision", {
        method: "POST",
        body: JSON.stringify({ request, approve }),
      });
      if (new URL(redirectTo).origin !== "https://chatgpt.com") throw new Error("Unexpected address");
      window.location.assign(redirectTo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not finish. Start again from ChatGPT.");
      setWorking(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>ChatGPT connection</p>
          <h1>Let ChatGPT read FastQue reports?</h1>
        </div>
      </header>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <section className={styles.section} style={{ display: "grid", gap: 12 }}>
        <p><strong>ChatGPT will be able to read:</strong> business totals and service value, trends, bookings without customer details, live queues, shop status and new shop onboarding.</p>
        <p><strong>It cannot:</strong> change anything, or see customer or staff names, phones or emails.</p>
        <p>The reports it reads are sent to OpenAI. You can disconnect at any time in Settings, ChatGPT Connection.</p>
        <p><strong>Approve only if you started this in ChatGPT just now.</strong></p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <Button disabled={working} onClick={() => void decide(true)}>Approve</Button>
          <Button variant="outline" disabled={working} onClick={() => void decide(false)}>Decline</Button>
        </div>
      </section>
    </main>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { apiFetch } from "../../lib/api";
import { errText } from "../../lib/use-api";
import form from "../discovery/salon-enquiry.module.css";
import s from "./salon-requests.module.css";

/** The salon asks to be taken off. `path` is where the request is sent. */
export function RemoveSalon({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "done") return <p role="status">Thank you. The salon is not shown any more.</p>;
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim() || null;
    setState("busy");
    setError(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify({ reason }) });
      setState("done");
    } catch (x) {
      setError(errText(x));
      setState("idle");
    }
  };
  return (
    <form className={form.form} onSubmit={(e) => void send(e)}>
      <label className={form.wide}>Do not want to be shown? Tell us why (optional)<input name="reason" maxLength={300} /></label>
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.row}><button type="submit" disabled={state === "busy"}>Remove this salon</button></div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { connectApi, connectErrorText, connectLinksEnabled } from "../../lib/connect";
import styles from "./chat-button.module.css";

/**
 * "Chat with Salon" for a booking, live queue visit or home booking. Renders nothing while
 * FastQue Connect is off. The server checks the booking belongs to the signed-in customer.
 */
type Props = {
  bookingId?: string;
  queueEntryId?: string;
  homeBookingId?: string;
  homeBookingCode?: string;
  className?: string;
  label?: string;
};

/** Nothing (not even a router hook) is mounted while FastQue Connect is off. */
export function ChatWithSalonButton(props: Props) {
  if (!connectLinksEnabled() || !(props.bookingId || props.queueEntryId || props.homeBookingId || props.homeBookingCode)) return null;
  return <ChatButton {...props} />;
}

function ChatButton({
  bookingId,
  queueEntryId,
  homeBookingId,
  homeBookingCode,
  className,
  label = "Chat with Salon",
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className={className ?? styles.pill}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await connectApi<{ id: string }>("me/conversations", "POST", bookingId ? { bookingId } : queueEntryId ? { queueEntryId } : homeBookingId ? { homeBookingId } : { homeBookingCode });
            router.push(`/account/messages?c=${r.id}`);
          } catch (e) {
            setError(connectErrorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.4L4 21.6V18a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"
          />
        </svg>
        {label}
      </button>
      {error && <span role="alert" style={{ fontSize: "0.8rem", color: "#b3261e" }}>{error}</span>}
    </>
  );
}

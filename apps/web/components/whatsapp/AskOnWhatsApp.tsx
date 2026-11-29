import { whatsappLink, whatsappNumber } from "../../lib/whatsapp";
import styles from "./ask-on-whatsapp.module.css";

/**
 * "ASK ON WHATSAPP": a free wa.me link that opens a chat with `phone` and the question already
 * started. Renders nothing when the number can't be read, so it never opens a chat to nobody.
 * Works in server and client components (a plain link, no state).
 */
export function AskOnWhatsApp({
  phone,
  text,
  label = "ASK ON WHATSAPP",
  compact = false,
  className,
}: {
  phone: string | null | undefined;
  text: string;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  if (!whatsappNumber(phone)) return null;
  return (
    <a
      className={`${styles.ask} ${compact ? styles.compact : ""} ${className ?? ""}`}
      href={whatsappLink(text, phone)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (opens WhatsApp)`}
    >
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"
        />
      </svg>
      {label}
    </a>
  );
}

/** FastQue's own support WhatsApp (NEXT_PUBLIC_FASTQUE_WHATSAPP, build-time). Hidden until it is set. */
export const FASTQUE_WHATSAPP = process.env.NEXT_PUBLIC_FASTQUE_WHATSAPP ?? null;

export function AskFastQueOnWhatsApp({ topic, compact, className }: { topic?: string; compact?: boolean; className?: string }) {
  const text = topic ? `Namaste FastQue team, mera sawaal ${topic} ke baare mein hai: ` : "Namaste FastQue team, mera sawaal hai: ";
  return <AskOnWhatsApp phone={FASTQUE_WHATSAPP} text={text} compact={compact} className={className} />;
}

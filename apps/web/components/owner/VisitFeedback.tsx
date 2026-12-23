import type { VisitFeedbackDto } from "@barbercue/shared";
import { feedbackWhatsAppText, whatsappLink } from "../../lib/whatsapp";
import ui from "./owner.module.css";

/** A finished visit: the customer's rating, or a button to ask for it on WhatsApp. */
export function VisitFeedback({ feedback, phone, customerName }: {
  feedback: VisitFeedbackDto | undefined;
  phone?: string | null;
  customerName?: string | null;
}) {
  if (!feedback) return null;
  if (feedback.rating !== null) {
    return (
      <div className={ui.cardSub} data-testid="visit-rating">
        <span role="img" aria-label={`Rated ${feedback.rating} out of 5`}>{"★".repeat(feedback.rating)}{"☆".repeat(5 - feedback.rating)}</span>
        {feedback.comment ? ` “${feedback.comment}”` : ""}
      </div>
    );
  }
  if (!feedback.link) return null;
  return (
    <a
      className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSm}`}
      href={whatsappLink(feedbackWhatsAppText({ customerName, link: feedback.link }), phone)}
      target="_blank"
      rel="noopener noreferrer"
    >
      Ask for feedback
    </a>
  );
}

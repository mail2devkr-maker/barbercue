// Free WhatsApp updates: every helper here builds an ordinary wa.me link. Opening it starts WhatsApp
// (app or web) with the message already typed; the person reviews it and presses Send themselves.
// Nothing is sent automatically and no WhatsApp Business API account is used — see ARCHITECTURE.md's
// communication-channel notes. Same as apps/web/lib/whatsapp.ts — keep the two in step.

/**
 * Turns a stored phone number into the digits wa.me expects (country code + number, no "+").
 * Indian 10-digit mobiles get the 91 prefix; anything we cannot read safely returns null, and the
 * caller falls back to a link that lets the sender pick the contact.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (trimmed.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? digits : null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  return null;
}

/** wa.me link with the message pre-filled; addressed to `phone` when it can be read, otherwise open. */
export function whatsappLink(text: string, phone?: string | null): string {
  const number = whatsappNumber(phone);
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(text)}`;
}

function hello(name: string | null | undefined): string {
  const n = name?.trim();
  return n ? `Namaste ${n},` : "Namaste,";
}

export type BookingWhatsAppKind = "confirmed" | "reminder" | "cancelled" | "completed";

/** Shop → customer message about one appointment. `when` is already formatted in the shop's timezone. */
export function bookingWhatsAppText(
  kind: BookingWhatsAppKind,
  b: { customerName?: string | null; serviceName: string; when: string },
): string {
  const head = hello(b.customerName);
  switch (kind) {
    case "confirmed":
      return `${head} aapki booking confirm hai: ${b.serviceName}, ${b.when}. Time par aa jaaiye. Dhanyavaad!`;
    case "reminder":
      return `${head} yaad dila rahe hain: aapki booking ${b.serviceName} ke liye ${b.when} par hai. Hum aapka intezaar karenge.`;
    case "cancelled":
      return `${head} aapki booking (${b.serviceName}, ${b.when}) cancel ho gayi hai. Naya time chahiye to FastQue par dobara book kar lijiye.`;
    case "completed":
      return `${head} aane ke liye dhanyavaad! Aapki ${b.serviceName} service kaisi lagi? FastQue par review zaroor dijiye.`;
  }
}

/** Which booking message fits a booking's current status (null: nothing useful to send). */
export function bookingWhatsAppKind(status: string): BookingWhatsAppKind | null {
  if (status === "CONFIRMED" || status === "PENDING_PAYMENT") return "reminder";
  if (status === "CANCELLED") return "cancelled";
  if (status === "COMPLETED") return "completed";
  return null;
}

/** Shop → customer: their Live Queue turn is close. */
export function queueTurnWhatsAppText(q: { customerName?: string | null; tokenNumber: number; position?: number | null }): string {
  const where = q.position && q.position > 1 ? ` Aapse pehle ${q.position - 1} log hain.` : "";
  return `${hello(q.customerName)} aapki baari aane wali hai (token #${q.tokenNumber}).${where} Kripya shop par aa jaaiye.`;
}

/** Customer → friend/family: "this is where I am in the queue". */
export function queueShareWhatsAppText(q: {
  salonName?: string | null;
  tokenNumber: number;
  position?: number | null;
  waitMin?: number | null;
  waitMax?: number | null;
}): string {
  const shop = q.salonName?.trim() ? ` ${q.salonName.trim()} par` : "";
  const pos = q.position ? `, line mein number ${q.position}` : "";
  const wait = q.waitMin != null && q.waitMax != null ? ` Lagbhag ${q.waitMin}–${q.waitMax} min ka wait hai.` : "";
  return `Main${shop} FastQue Live Queue mein hoon: token #${q.tokenNumber}${pos}.${wait}`;
}

/** Customer → shop: open a WhatsApp chat with the shop's public number. */
export function shopChatWhatsAppText(salonName?: string | null): string {
  const shop = salonName?.trim();
  return shop ? `Namaste ${shop}, maine aapki shop FastQue par dekhi. ` : "Namaste, maine aapki shop FastQue par dekhi. ";
}

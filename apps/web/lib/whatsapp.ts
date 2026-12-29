// Free WhatsApp updates: every helper here builds an ordinary wa.me link. Opening it starts WhatsApp
// (app or web) with the message already typed; the person reviews it and presses Send themselves.
// Nothing is sent automatically and no WhatsApp Business API account is used — see ARCHITECTURE.md's
// communication-channel notes.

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
  return n ? `Hello ${n},` : "Hello,";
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
      return `${head} your booking is confirmed: ${b.serviceName}, ${b.when}. Please arrive on time. Thank you!`;
    case "reminder":
      return `${head} a reminder: your ${b.serviceName} booking is on ${b.when}. We look forward to seeing you.`;
    case "cancelled":
      return `${head} your booking (${b.serviceName}, ${b.when}) has been cancelled. To choose a new time, please book again on FastQue.`;
    case "completed":
      return `${head} thank you for visiting! How was your ${b.serviceName}? Please leave a review on FastQue.`;
  }
}

/** Which booking message fits a booking's current status (null: nothing useful to send). */
export function bookingWhatsAppKind(status: string): BookingWhatsAppKind | null {
  if (status === "CONFIRMED" || status === "PENDING_PAYMENT") return "reminder";
  if (status === "CANCELLED") return "cancelled";
  if (status === "COMPLETED") return "completed";
  return null;
}

/** Shop → customer: please rate the visit that just finished. */
export function feedbackWhatsAppText(f: { customerName?: string | null; link: string }): string {
  return `${hello(f.customerName)} thank you for visiting! How was your visit? Please rate it here: ${f.link}`;
}

/** Shop → customer: the tipping page of one visit. Sent only when the shop presses the button. */
export function tipWhatsAppText(f: { customerName?: string | null; names: string[]; link: string; invoiceNumber?: string | null }): string {
  const who = f.names.length ? ` ${f.names.join(" & ")}` : " your stylist";
  return `${hello(f.customerName)} thank you for visiting!${f.invoiceNumber ? ` Your invoice: ${f.invoiceNumber}.` : ""} Happy with your service? If you wish, you can tip${who} here: ${f.link}`;
}

/** Shop → customer: their Live Queue turn is close. */
export function queueTurnWhatsAppText(q: { customerName?: string | null; tokenNumber: number; position?: number | null }): string {
  const where = q.position && q.position > 1 ? ` ${q.position - 1} ${q.position === 2 ? "person is" : "people are"} ahead of you.` : "";
  return `${hello(q.customerName)} your turn is coming up (token #${q.tokenNumber}).${where} Please come to the shop.`;
}

/** Customer → friend/family: "this is where I am in the queue". */
export function queueShareWhatsAppText(q: {
  salonName?: string | null;
  tokenNumber: number;
  position?: number | null;
  waitMin?: number | null;
  waitMax?: number | null;
}): string {
  const shop = q.salonName?.trim() ? ` at ${q.salonName.trim()}` : "";
  const pos = q.position ? `, number ${q.position} in line` : "";
  const wait = q.waitMin != null && q.waitMax != null ? ` The wait is about ${q.waitMin}–${q.waitMax} min.` : "";
  return `I am in the FastQue Live Queue${shop}: token #${q.tokenNumber}${pos}.${wait}`;
}

/** Customer → shop: open a WhatsApp chat with the shop's public number. */
export function shopChatWhatsAppText(salonName?: string | null): string {
  const shop = salonName?.trim();
  return shop ? `Hello ${shop}, I found your shop on FastQue. ` : "Hello, I found your shop on FastQue. ";
}

export const SALON_INVITE_LANGUAGES = { hi: "हिंदी", hinglish: "Hinglish", en: "English" } as const;
export type SalonInviteLanguage = keyof typeof SALON_INVITE_LANGUAGES;

/** Our team → a salon that has not joined: who we are, what the salon gets, and what we need from it. */
export function salonInviteWhatsAppText(salonName: string, language: SalonInviteLanguage): string {
  const name = `*${salonName.replace(/[*\s]+/g, " ").trim()}*`;
  if (language === "hi")
    return `नमस्ते, हम *FastQue* (https://fastque.com) से हैं।

FastQue पर ग्राहक आसपास का सलून ढूँढते हैं, इंतज़ार का समय देखते हैं और बुकिंग करते हैं। इससे आपको नए ग्राहक मिल सकते हैं, और बुकिंग व लाइन फ़ोन से ही संभलती है।

${name} को जोड़ना मुफ़्त है। पहली सर्विस के बाद 45 दिन का फ़्री ट्रायल मिलता है।

बस यह भेज दीजिए:
1. कितनी कुर्सियाँ हैं
2. कितना स्टाफ़ है
3. सर्विस मेन्यू और दाम
4. सलून की 4-5 फ़ोटो (एक बाहर की)

इन्हें भेजकर आप FastQue पर अपना सलून और फ़ोटो दिखाने की इजाज़त देते हैं। आगे मैसेज नहीं चाहिए तो "नहीं" लिख दीजिए।`;
  if (language === "hinglish")
    return `Namaste, hum *FastQue* (https://fastque.com) se hain.

FastQue par customers aas-paas ka salon dhoondhte hain, waiting time dekhte hain aur booking karte hain. Isse aapko naye customers mil sakte hain, aur booking aur line phone se hi manage hoti hai.

${name} ko jodna free hai. Pehli service ke baad 45 din ka free trial milta hai.

Bas yeh bhej dijiye:
1. Kitni chairs hain
2. Kitna staff hai
3. Service menu aur rates
4. Salon ki 4-5 photos (ek bahar ki)

Inhe bhejkar aap FastQue par apna salon aur photos dikhane ki permission dete hain. Aage message nahin chahiye to "Nahin" likh dijiye.`;
  return `Hello, we are from *FastQue* (https://fastque.com).

On FastQue, customers find a salon nearby, see the waiting time and book. It can bring you new customers, and you manage bookings and the queue from your phone.

Adding ${name} is free. After the first service you get a 45-day free trial.

Please send us:
1. How many chairs you have
2. How many staff you have
3. Your service menu with prices
4. 4-5 photos of the salon (one from outside)

By sending them you allow us to show your salon and photos on FastQue. If you do not want more messages, reply "No".`;
}

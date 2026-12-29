import {
  bookingWhatsAppKind,
  bookingWhatsAppText,
  queueShareWhatsAppText,
  queueTurnWhatsAppText,
  salonInviteWhatsAppText,
  shopChatWhatsAppText,
  whatsappLink,
  whatsappNumber,
} from "../whatsapp";

describe("whatsappNumber", () => {
  it("reads Indian mobiles in the usual formats", () => {
    for (const p of ["9876543210", "098765 43210", "+91 98765 43210", "91-98765-43210", "0091 9876543210"]) {
      expect(whatsappNumber(p)).toBe("919876543210");
    }
  });
  it("keeps explicit international numbers and rejects anything unclear", () => {
    expect(whatsappNumber("+1 (415) 555-0100")).toBe("14155550100");
    for (const bad of [null, undefined, "", "   ", "12345", "1234567890", "call me", "+12"]) expect(whatsappNumber(bad)).toBeNull();
  });
});

describe("whatsappLink", () => {
  it("addresses the chat when the number is readable and encodes the text", () => {
    expect(whatsappLink("Hi & bye?", "9876543210")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye%3F");
  });
  it("falls back to an open share link (sender picks the contact)", () => {
    expect(whatsappLink("Hello", null)).toBe("https://wa.me/?text=Hello");
    expect(whatsappLink("Hello", "12")).toBe("https://wa.me/?text=Hello");
  });
});

describe("message text", () => {
  const b = { customerName: "Ravi", serviceName: "Haircut", when: "30 Nov, 5:00 PM" };
  it("has a message for each booking state and picks it from the status", () => {
    expect(bookingWhatsAppText("confirmed", b)).toContain("confirmed: Haircut, 30 Nov, 5:00 PM");
    expect(bookingWhatsAppText("reminder", b)).toMatch(/^Hello Ravi,/);
    expect(bookingWhatsAppText("cancelled", { ...b, customerName: " " })).toMatch(/^Hello, your booking/);
    expect(bookingWhatsAppText("completed", b)).toContain("review");
    expect(bookingWhatsAppKind("CONFIRMED")).toBe("reminder");
    expect(bookingWhatsAppKind("PENDING_PAYMENT")).toBe("reminder");
    expect(bookingWhatsAppKind("CANCELLED")).toBe("cancelled");
    expect(bookingWhatsAppKind("COMPLETED")).toBe("completed");
    expect(bookingWhatsAppKind("NO_SHOW")).toBeNull();
  });
  it("queue messages mention the token, people ahead and the wait", () => {
    expect(queueTurnWhatsAppText({ customerName: "Asha", tokenNumber: 12, position: 3 })).toBe(
      "Hello Asha, your turn is coming up (token #12). 2 people are ahead of you. Please come to the shop.",
    );
    expect(queueTurnWhatsAppText({ tokenNumber: 4, position: 1 })).not.toContain("ahead of you");
    expect(queueShareWhatsAppText({ salonName: "Style Hub", tokenNumber: 7, position: 2, waitMin: 10, waitMax: 20 })).toBe(
      "I am in the FastQue Live Queue at Style Hub: token #7, number 2 in line. The wait is about 10–20 min.",
    );
    expect(queueShareWhatsAppText({ tokenNumber: 7 })).toBe("I am in the FastQue Live Queue: token #7.");
    expect(shopChatWhatsAppText("Style Hub")).toContain("Hello Style Hub");
  });
});

describe("the invitation for a salon that has not joined", () => {
  it.each(["hi", "hinglish", "en"])("names the salon, asks for the same four things and offers a way out (%s)", (language) => {
    const text = salonInviteWhatsAppText("Style*  Hub\nNoida", language);
    expect(text).toContain("*Style Hub Noida*");
    expect(text).toContain("https://fastque.com");
    expect(text.match(/^[1-4]\. /gm)).toHaveLength(4);
    expect(text).toMatch(/"(नहीं|Nahin|No)"/);
    expect(text.length).toBeLessThan(700);
    expect(new URL(whatsappLink(text, "+919876543210")).searchParams.get("text")).toBe(text);
  });
});

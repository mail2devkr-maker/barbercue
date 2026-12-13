// Premium by UPI (9 Dec): the UPI app link carries the plan price and FastQue's UPI ID.
import { upiPayLink } from "../../components/premium/UpiBuyPanel";

describe("upiPayLink", () => {
  it("fills payee, amount and note", () => {
    const link = upiPayLink({ upiId: "fastque@ybl", payeeName: "FastQue" }, { name: "Pro", priceInr: 299 });
    expect(link.startsWith("upi://pay?")).toBe(true);
    const q = new URLSearchParams(link.slice("upi://pay?".length));
    expect(q.get("pa")).toBe("fastque@ybl");
    expect(q.get("am")).toBe("299.00");
    expect(q.get("cu")).toBe("INR");
    expect(q.get("tn")).toBe("FastQue Premium Pro");
  });
});

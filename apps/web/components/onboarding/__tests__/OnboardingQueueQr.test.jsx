import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { QRCodeSVG } from "qrcode.react";
import { OnboardingQueueQr } from "../OnboardingQueueQr";

const collect = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collect).join(" ");
  return collect(node.children);
};

// Issue #12: the onboarding screen showed a plain black-and-white QR instead of the branded
// FastQue poster owners already print. It must be the same gold-on-black branded card.
describe("OnboardingQueueQr", () => {
  it("renders the branded FastQue queue QR for the reserved link", async () => {
    let r;
    await act(async () => {
      r = TestRenderer.create(<OnboardingQueueQr url="https://fastque.com/q/abc123" salonName="Dn Unisex Salon" />);
    });
    const text = collect(r.toJSON()).replace(/\s+/g, " ");
    expect(text).toContain("Dn Unisex Salon");
    expect(text).toContain("Scan to join the live queue");
    expect(text).toContain("SCAN • JOIN • GET YOUR TURN");
    expect(text).toContain("https://fastque.com/q/abc123");

    const qr = r.root.findByType(QRCodeSVG);
    expect(qr.props.value).toBe("https://fastque.com/q/abc123");
    expect(qr.props.fgColor).toBe("#FFE15C");
    expect(qr.props.bgColor).toBe("#000000");
    expect(qr.props.level).toBe("H");
    expect(qr.props.imageSettings.src).toBe("/brand/fastque-clean-mark.png");
    expect(r.root.findByProps({ alt: "FastQue" }).type).toBe("img");
  });
});

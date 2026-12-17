// Owner (17 Dec): the footer offers the iPhone app with its own QR, next to the Android one.
import React from "react";
import TestRenderer from "react-test-renderer";
import { AppStoreQr, FASTQUE_APP_STORE_URL, FASTQUE_GOOGLE_PLAY_URL, PlayStoreQr } from "../../components/layout/PlayStoreQr";

jest.mock("qrcode.react", () => ({ QRCodeSVG: ({ value }) => <svg data-value={value} /> }));

const qrValue = (el) => TestRenderer.create(el).root.findByType("svg").props["data-value"];

it("each store QR points at its own store", () => {
  expect(FASTQUE_APP_STORE_URL).toMatch(/^https:\/\/apps\.apple\.com\/in\/app\/id6828133352$/);
  expect(qrValue(<AppStoreQr size={116} />)).toBe(FASTQUE_APP_STORE_URL);
  expect(qrValue(<PlayStoreQr size={116} />)).toBe(FASTQUE_GOOGLE_PLAY_URL);
});

it("the footer file renders both the App Store QR and the pill", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../components/layout/SiteFooter.tsx"), "utf8");
  expect(src).toMatch(/<AppStoreQr size=\{116\} \/>/);
  expect((src.match(/<AppStoreLink \/>/g) ?? []).length).toBeGreaterThanOrEqual(2); // short and full footer
});

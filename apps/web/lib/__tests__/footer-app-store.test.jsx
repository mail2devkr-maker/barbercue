// Owner (17 Dec): the footer offers the iPhone app with its own QR, next to the Android one.
import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { AppStoreQr, FASTQUE_APP_STORE_URL, FASTQUE_GOOGLE_PLAY_URL, PlayStoreQr } from "../../components/layout/PlayStoreQr";

jest.mock("qrcode.react", () => ({ QRCodeSVG: ({ value }) => <svg data-value={value} /> }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const qrValue = async (el) => {
  let view;
  await act(async () => { view = TestRenderer.create(el); });
  return view.root.findByType("svg").props["data-value"];
};

it("each store QR points at its own store", async () => {
  expect(FASTQUE_APP_STORE_URL).toMatch(/^https:\/\/apps\.apple\.com\/in\/app\/id6828133352$/);
  expect(await qrValue(<AppStoreQr size={116} />)).toBe(FASTQUE_APP_STORE_URL);
  expect(await qrValue(<PlayStoreQr size={116} />)).toBe(FASTQUE_GOOGLE_PLAY_URL);
});

it("the footer file renders both the App Store QR and the pill", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../components/layout/SiteFooter.tsx"), "utf8");
  expect(src).toMatch(/<AppStoreQr size=\{116\} \/>/);
  expect((src.match(/<AppStoreLink \/>/g) ?? []).length).toBeGreaterThanOrEqual(2); // short and full footer
});

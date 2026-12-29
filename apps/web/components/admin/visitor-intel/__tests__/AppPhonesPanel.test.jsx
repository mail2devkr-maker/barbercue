import React, { act } from "react";
import TestRenderer from "react-test-renderer";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let mockRes;
jest.mock("../vi-api", () => ({ useVi: () => mockRes }));
import { AppPhonesPanel } from "../AppPhonesPanel";

const text = async (res) => {
  mockRes = { data: null, error: null, ...res };
  let tree;
  await act(async () => { tree = TestRenderer.create(<AppPhonesPanel />); });
  return JSON.stringify(tree.toJSON());
};
const days = Array.from({ length: 28 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, android: i === 27 ? 2 : 0, ios: i === 27 ? 1 : 0 }));

describe("phones with the app on the admin dashboard", () => {
  it("shows Android and iPhone apart, with the new ones of each day", async () => {
    const t = await text({ data: { since: "2026-12-28", android: 45, ios: 7, today: 3, week: 6, byDay: days } });
    for (const x of ["Android", "45", "iPhone", "7", "New today", "3", "28 Dec: 2 Android, 1 iPhone"]) expect(t).toContain(x);
  });
  it("shows no empty chart before the first phone, and the message when loading fails", async () => {
    expect(await text({ data: { since: null, android: 0, ios: 0, today: 0, week: 0, byDay: days } })).not.toContain("New phones each day");
    expect(await text({ error: "Something went wrong." })).toContain("Something went wrong.");
  });
});

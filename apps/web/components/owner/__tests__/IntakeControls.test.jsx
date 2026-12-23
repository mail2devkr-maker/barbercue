import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { IntakeControls } from "../IntakeControls";
import { queueClosedMessage } from "../../../lib/queue-closure";
import { apiFetch } from "../../../lib/api";

jest.mock("../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));

const open = { queuePaused: false, queueClosedToday: false, bookingsPaused: false, noShowEnabled: false };
const textOf = (node) => (typeof node === "string" ? node : (node.children ?? []).map(textOf).join(""));
let saved;

async function render(state) {
  let current = state;
  saved = [];
  apiFetch.mockImplementation((_url, init) => {
    if (init) {
      saved.push(JSON.parse(init.body));
      current = { ...current, ...JSON.parse(init.body) };
    }
    return Promise.resolve(current);
  });
  let tree;
  await act(async () => {
    tree = TestRenderer.create(<IntakeControls salonId="s1" />);
  });
  return tree;
}
const queueSwitch = (tree) => tree.root.findByProps({ "aria-label": "Live queue open for customers" });
const click = (node) => act(async () => node.props.onClick());

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

describe("live queue switch", () => {
  it("switching off closes the queue for today only, and switching on reopens it", async () => {
    const tree = await render(open);
    expect(queueSwitch(tree).props["aria-checked"]).toBe(true);
    await click(queueSwitch(tree));
    expect(saved).toEqual([{ queuePaused: false, queueClosedToday: true }]);
    expect(queueSwitch(tree).props["aria-checked"]).toBe(false);
    expect(textOf(tree.root)).toContain("Closed for today");
    expect(textOf(tree.root)).toContain("opens again by itself");
    await click(queueSwitch(tree));
    expect(saved[1]).toEqual({ queuePaused: false, queueClosedToday: false });
    expect(queueSwitch(tree).props["aria-checked"]).toBe(true);
  });

  it("can still be closed for longer than today", async () => {
    const tree = await render(open);
    await click(tree.root.findAllByType("button").find((b) => textOf(b) === "Close until I reopen it"));
    expect(saved).toEqual([{ queuePaused: true, queueClosedToday: false }]);
    expect(textOf(tree.root)).toContain("Closed until you reopen it");
  });

  it("leaves the booking switch working as before", async () => {
    const tree = await render(open);
    await click(tree.root.findByProps({ "aria-label": "Online booking open for customers" }));
    expect(saved).toEqual([{ bookingsPaused: true }]);
  });
});

it("tells customers whether the queue is closed for today or for longer", () => {
  expect(queueClosedMessage({})).toBeNull();
  expect(queueClosedMessage({ queuePaused: true, queueClosedToday: true })).toMatch(/closed its live queue for today/);
  expect(queueClosedMessage({ queuePaused: true })).toMatch(/not taking new live queue entries/);
  expect(queueClosedMessage({ isClosedForToday: true })).toMatch(/closed for today/);
});

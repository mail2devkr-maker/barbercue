import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { BookingActionsBar } from "../BookingActionsBar";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...props }) => <a href={href} {...props}>{children}</a>,
}));
jest.mock("../../connect/ChatWithSalonButton", () => ({
  ChatWithSalonButton: ({ className }) => <button type="button" className={className}>Chat with Salon</button>,
}));
jest.mock("../CancelBookingButton", () => ({
  CancelBookingButton: ({ label, onClick }) => <button type="button" onClick={onClick}>{label}</button>,
}));
jest.mock("../../ui/Button", () => ({
  Button: ({ children, ...props }) => <button {...props}>{children}</button>,
}));
jest.mock("@barbercue/shared", () => ({
  isCustomerBookingActionable: jest.fn(() => true),
  telHrefFor: (phone) => phone ? `tel:${phone}` : null,
}));
jest.mock("../../../lib/booking-actions", () => ({
  directionsUrl: () => "/directions",
  rebookUrl: () => "/rebook",
  salonPageUrl: () => "/salon",
  shareOrCopy: jest.fn(async () => "shared"),
  whatsappShareUrl: () => "https://wa.me/",
}));

const baseBooking = {
  id: "booking-123",
  salonName: "Handsome Center",
  shopPhone: "+911234567890",
  status: "CONFIRMED",
};

function renderActions({ booking = baseBooking, showChat = true, onCancel = jest.fn(), onReschedule = jest.fn() } = {}) {
  let tree;
  act(() => {
    tree = TestRenderer.create(
      <BookingActionsBar
        booking={booking}
        onReschedule={onReschedule}
        confirmation={{ showChat, onBookAnother: jest.fn(), ...(onCancel ? { onCancel } : {}) }}
      />,
    );
  });
  return tree;
}

function actionOrder(tree) {
  return tree.root
    .findAll((node) => typeof node.props?.["data-action"] === "string")
    .map((node) => node.props["data-action"]);
}

afterEach(() => {
  jest.clearAllMocks();
});

it("renders the requested confirmation action order and keeps Chat beside Call", () => {
  const tree = renderActions();
  expect(actionOrder(tree)).toEqual([
    "directions",
    "chat",
    "call",
    "book-another",
    "view-bookings",
    "share",
    "whatsapp",
    "reschedule",
    "cancel",
    "book-again",
  ]);

  const contactRow = tree.root.findByProps({ "data-testid": "booking-confirmation-contact-actions" });
  expect(
    contactRow.findAll((node) => ["chat", "call"].includes(node.props?.["data-action"]))
      .map((node) => node.props["data-action"]),
  ).toEqual(["chat", "call"]);

  expect(tree.root.findByProps({ "data-action": "directions" }).findByType("a").props.href).toBe("/directions");
  expect(tree.root.findByProps({ "data-action": "book-again" }).findByType("a").props.href).toBe("/rebook");
});

it("keeps Book again last when Call, Chat, Cancel and Reschedule are unavailable", () => {
  const tree = renderActions({
    booking: { ...baseBooking, shopPhone: null, status: "CANCELLED" },
    showChat: false,
    onCancel: null,
    onReschedule: null,
  });
  const order = actionOrder(tree);
  expect(order).toEqual([
    "directions",
    "book-another",
    "view-bookings",
    "share",
    "whatsapp",
    "book-again",
  ]);
  expect(order[order.length - 1]).toBe("book-again");
});

it("keeps Call in the contact row when Chat is not available", () => {
  const tree = renderActions({ showChat: false, onReschedule: undefined });
  const contactRow = tree.root.findByProps({ "data-testid": "booking-confirmation-contact-actions" });
  expect(
    contactRow.findAll((node) => ["chat", "call"].includes(node.props?.["data-action"]))
      .map((node) => node.props["data-action"]),
  ).toEqual(["call"]);
  const order = actionOrder(tree);
  expect(order[order.length - 1]).toBe("book-again");
});

it("keeps Chat in the contact row when the owner has not published a phone number", () => {
  const tree = renderActions({ booking: { ...baseBooking, shopPhone: null }, onReschedule: undefined });
  const contactRow = tree.root.findByProps({ "data-testid": "booking-confirmation-contact-actions" });
  expect(
    contactRow.findAll((node) => ["chat", "call"].includes(node.props?.["data-action"]))
      .map((node) => node.props["data-action"]),
  ).toEqual(["chat"]);
  const order = actionOrder(tree);
  expect(order[order.length - 1]).toBe("book-again");
});

it("keeps the compact responsive action grid and non-overflowing action sizing in the stylesheet", () => {
  const fs = require("fs");
  const path = require("path");
  const css = fs.readFileSync(path.join(__dirname, "../booking.module.css"), "utf8");
  // Owner (8 Dec): buttons flow side by side (2 per row on phones) instead of one full-width stack.
  expect(css).toContain("grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr))");
  expect(css).toMatch(/\.confirmationShareRow \{\s*display: contents;/);
  expect(css).toContain("overflow-wrap: anywhere");
  expect(css).toContain("@media (max-width: 360px)");
});

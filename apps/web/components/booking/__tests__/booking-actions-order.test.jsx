import TestRenderer, { act } from "react-test-renderer";

jest.mock("next/link", () => ({ __esModule: true, default: ({ href, children, ...p }) => <a href={href} {...p}>{children}</a> }));
const { BookingActionsBar } = require("../BookingActionsBar");

const textOf = (n) => (typeof n === "string" ? n : (n.children ?? []).map(textOf).join(""));

const booking = {
  id: "b1",
  salonId: "s1",
  salonName: "Handsome Center",
  salonSlug: "handsome-center",
  citySlug: "ghaziabad",
  salonCountryCode: "IN",
  salonLat: 28.6,
  salonLng: 77.4,
  salonAddress: "x",
  shopPhone: "+919800000001",
  status: "CONFIRMED",
  slotStart: new Date(Date.now() + 86_400_000).toISOString(),
  slotEnd: new Date(Date.now() + 90_000_000).toISOString(),
  services: [{ serviceId: "sv1" }],
  serviceId: "sv1",
};

// Issue DropBox #1 (owner): Directions first, Chat + Call together, Cancel second last, Book again last.
it("keeps the owner's action order", () => {
  let tree;
  act(() => {
    tree = TestRenderer.create(
      <BookingActionsBar
        booking={booking}
        onReschedule={() => {}}
        chatSlot={<button type="button">Chat with Salon</button>}
        cancelSlot={<button type="button">Cancel this booking</button>}
      />,
    );
  });
  const labels = tree.root
    .findAll((n) => (n.type === "a" || n.type === "button") && typeof n.props.className !== "undefined" || (n.type === "button" && !n.props.className))
    .map((n) => textOf(n).trim())
    .filter(Boolean);
  const order = ["Get Directions", "Chat with Salon", "Call shop", "Share", "Share on WhatsApp", "Reschedule", "Cancel this booking", "Book again"];
  expect(labels.filter((l) => order.includes(l))).toEqual(order);
});

import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { OwnerResetLinkButton } from "../OwnerResetLinkButton";
import { apiFetch } from "../../../../lib/api";

jest.mock("../../../ui/Button", () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));
jest.mock("../../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));

const text = (node) => (node.children ?? []).map((c) => (typeof c === "string" ? c : text(c))).join("");
const button = (tree, label) => tree.root.findAll((n) => n.type === "button" && text(n) === label)[0];

// Issue DropBox #7: admin issues a one-time owner reset link after a fresh authenticator code.
it("asks for an authenticator code, then offers WhatsApp and copy for the one-time link", async () => {
  apiFetch.mockResolvedValue({
    url: "https://fastque.com/reset-password?token=abc&audience=owner",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    ownerPhone: "+919876543210",
    ownerEmail: "owner@fastque.local",
    whatsappUrl: "https://wa.me/919876543210?text=x",
  });
  let tree;
  await act(async () => {
    tree = TestRenderer.create(<OwnerResetLinkButton shopId="s1" shopName="Sharp Gents" />);
  });
  await act(async () => button(tree, "Owner reset link").props.onClick());
  expect(button(tree, "Create link").props.disabled).toBe(true);
  const input = tree.root.findByType("input");
  await act(async () => input.props.onChange({ target: { value: "12a3456" } }));
  expect(button(tree, "Create link").props.disabled).toBe(false);
  await act(async () => button(tree, "Create link").props.onClick());
  expect(apiFetch).toHaveBeenCalledWith("admin/shops/s1/owner-password-link", { method: "POST", body: JSON.stringify({ totpCode: "123456" }) });
  const wa = tree.root.findAll((n) => n.type === "a" && String(n.props.href).startsWith("https://wa.me/"));
  expect(wa).toHaveLength(1);
  expect(text(tree.root)).toContain("owner@fastque.local");
});

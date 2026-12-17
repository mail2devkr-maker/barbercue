// The customer's own path: pick a suggestion, add a photo, press the button.
import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { StyleAdvisorFlow } from "../../components/style-advisor/StyleAdvisorFlow";
import { getAllowance, makeLooks } from "../style-advisor-api";

jest.mock("../style-advisor-api", () => ({
  getAllowance: jest.fn(),
  makeLooks: jest.fn(),
  keepLookForSalon: jest.fn(),
  lookError: () => "error",
  photoProblem: () => null,
}));
jest.mock("../../components/style-advisor/PhotoPicker", () => ({ PhotoPicker: () => null }));

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

it("sends the picked suggestion with the photo and needs only one free picture", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  getAllowance.mockResolvedValue({ available: true, freePerDay: 6, freeLeftToday: 1, advisorRunImages: 3 });
  makeLooks.mockResolvedValue({ results: [], freeLeftToday: 0 });
  let view;
  await act(async () => { view = TestRenderer.create(<StyleAdvisorFlow />); });
  await flush();

  const textarea = () => view.root.findByType("textarea");
  const crop = () => view.root.findAll((n) => n.type === "button" && n.findAll((c) => c.children.includes("Textured crop")).length > 0)[0];
  act(() => crop().props.onClick());
  act(() => crop().props.onClick()); // a second tap clears it again
  expect(textarea().props.value).toBe("");
  act(() => crop().props.onClick());

  const photo = { name: "me.jpg" };
  const picker = view.root.find((n) => typeof n.props.onFile === "function");
  act(() => picker.props.onFile(photo));
  const generate = view.root.find((n) => n.props.children === "Generate my look" && typeof n.props.onClick === "function");
  expect(generate.props.disabled).toBe(false);
  await act(async () => { generate.props.onClick(); });

  expect(makeLooks).toHaveBeenCalledWith(photo, undefined, expect.stringContaining("textured crop"));
});

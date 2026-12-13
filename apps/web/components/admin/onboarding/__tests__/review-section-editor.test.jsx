import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ReviewSectionEditor } from "../ReviewSectionEditor";

jest.mock("../../../ui/Button", () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));

const fields = [
  { key: "brandName", label: "Brand", type: "text" },
  { key: "chairCount", label: "Chairs", type: "number" },
  { key: "isFranchise", label: "Franchise", type: "bool" },
];

// Owner request (3 Dec 2026): section Edit saves only the changed fields, with a reason.
it("sends only changed fields, typed, and needs a reason", async () => {
  const onSave = jest.fn();
  let tree;
  await act(async () => {
    tree = TestRenderer.create(
      <ReviewSectionEditor title="Salon identity" fields={fields} values={{ brandName: "VIP SALOON", chairCount: 5, isFranchise: false }} busy={false} onSave={onSave} onCancel={() => {}} />,
    );
  });
  const submit = () => tree.root.findAll((n) => n.type === "button" && n.props.type === "submit")[0];
  expect(submit().props.disabled).toBe(true);
  await act(async () => tree.root.findByProps({ id: "edit-chairCount" }).props.onChange({ target: { value: "6" } }));
  expect(submit().props.disabled).toBe(true); // reason still missing
  await act(async () => tree.root.findByProps({ id: "edit-reason-Salon identity" }).props.onChange({ target: { value: "Owner confirmed" } }));
  expect(submit().props.disabled).toBe(false);
  await act(async () => tree.root.findByType("form").props.onSubmit({ preventDefault() {} }));
  expect(onSave).toHaveBeenCalledWith({ chairCount: 6 }, "Owner confirmed");
});

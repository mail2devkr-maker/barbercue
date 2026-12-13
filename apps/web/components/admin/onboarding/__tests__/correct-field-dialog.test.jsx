import TestRenderer, { act } from "react-test-renderer";
import { CorrectFieldDialog } from "../CorrectFieldDialog";

jest.mock("../../../ui/Button", () => ({ Button: ({ children, ...p }) => <button {...p}>{children}</button> }));

const groups = [
  { label: "Owner contact", fields: [{ key: "ownerName", label: "Owner", type: "text" }, { key: "ownerWhatsapp", label: "WhatsApp", type: "tel" }] },
  { label: "Staff, chairs and hours", fields: [{ key: "employeeCount", label: "Employees", type: "number" }, { key: "walkInsAccepted", label: "Walk-ins", type: "bool" }] },
];

describe("CorrectFieldDialog (DropBox #9)", () => {
  it("lists every section field, grouped, and saves the chosen one with the right type", async () => {
    const onSave = jest.fn();
    let tree;
    act(() => {
      tree = TestRenderer.create(
        <CorrectFieldDialog groups={groups} values={{ ownerName: "A", employeeCount: 4, walkInsAccepted: true }} busy={false} onSave={onSave} onCancel={() => {}} />,
      );
    });
    const fieldSelect = tree.root.findByProps({ "aria-label": "Field" });
    expect(tree.root.findAllByType("optgroup").map((g) => g.props.label)).toEqual(["Owner contact", "Staff, chairs and hours"]);
    expect(fieldSelect.findAllByType("option").map((o) => o.props.value)).toEqual(["ownerName", "ownerWhatsapp", "employeeCount", "walkInsAccepted"]);

    await act(async () => { fieldSelect.props.onChange({ target: { value: "employeeCount" } }); });
    const input = tree.root.findByProps({ id: "edit-employeeCount" });
    expect(input.props.type).toBe("number");
    expect(input.props.value).toBe("4");
    await act(async () => { input.props.onChange({ target: { value: "6" } }); });
    await act(async () => { tree.root.findByProps({ id: "edit-reason-Employees" }).props.onChange({ target: { value: "Owner confirmed" } }); });
    await act(async () => { tree.root.findByType("form").props.onSubmit({ preventDefault() {} }); });
    expect(onSave).toHaveBeenCalledWith({ employeeCount: 6 }, "Owner confirmed");
  });
});

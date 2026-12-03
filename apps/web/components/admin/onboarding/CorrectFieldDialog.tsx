"use client";

import { useState } from "react";
import { ReviewSectionEditor, type EditField } from "./ReviewSectionEditor";

type Values = Record<string, unknown>;

export type CorrectFieldGroup = { label: string; fields: EditField[] };

/**
 * Issue DropBox #9 (3 Dec 2026): "Correct a field" offered only 13 hard-coded fields, a plain
 * text box for every type and unstyled controls. It now offers every field the section editors
 * can change, grouped by review section, and edits the chosen one with the right input
 * (prefilled with the current value) through the same editor, so the audit trail is identical.
 */
export function CorrectFieldDialog({
  groups,
  values,
  busy,
  selectClassName,
  onSave,
  onCancel,
}: {
  groups: CorrectFieldGroup[];
  values: Values;
  busy: boolean;
  selectClassName?: string;
  onSave: (changes: Values, reason: string) => void;
  onCancel: () => void;
}) {
  const all = groups.flatMap((g) => g.fields);
  const [key, setKey] = useState(all[0]?.key ?? "");
  const field = all.find((f) => f.key === key);

  return (
    <>
      <label className={selectClassName}>
        Field to correct
        <select aria-label="Field" value={key} onChange={(e) => setKey(e.target.value)}>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {field && (
        <ReviewSectionEditor key={field.key} title={field.label} fields={[field]} values={values} busy={busy} onSave={onSave} onCancel={onCancel} />
      )}
    </>
  );
}

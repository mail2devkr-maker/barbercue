"use client";

import { useState } from "react";
import { Button } from "../../ui/Button";

export type EditField =
  | { key: string; label: string; type: "text" | "email" | "tel" | "url" | "textarea"; max?: number }
  | { key: string; label: string; type: "number"; min?: number; max?: number }
  | { key: string; label: string; type: "bool" }
  | { key: string; label: string; type: "select"; options: Array<{ value: string; label: string }> };

type Values = Record<string, unknown>;

function toInput(v: unknown, type: EditField["type"]): string {
  if (v === null || v === undefined) return "";
  if (type === "bool") return v ? "true" : "false";
  return String(v);
}

function fromInput(raw: string, field: EditField): unknown {
  if (field.type === "number") return raw.trim() === "" ? null : Number(raw);
  if (field.type === "bool") return raw === "" ? null : raw === "true";
  if (field.type === "select") return raw === "" ? null : raw;
  return raw;
}

/**
 * Owner request (3 Dec 2026): an "Edit" button on each onboarding-review section. Edits the
 * section's fields in place and saves only the CHANGED ones as one correction (with a reason),
 * so every edit lands in the review trail and audit log like "Correct a field".
 */
export function ReviewSectionEditor({
  title,
  fields,
  values,
  busy,
  onSave,
  onCancel,
}: {
  title: string;
  fields: EditField[];
  values: Values;
  busy: boolean;
  onSave: (changes: Values, reason: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, toInput(values[f.key], f.type)])),
  );
  const [reason, setReason] = useState("");

  const changes: Values = {};
  for (const f of fields) {
    if (draft[f.key] !== toInput(values[f.key], f.type)) changes[f.key] = fromInput(draft[f.key], f);
  }
  const changed = Object.keys(changes).length;

  return (
    <form
      aria-label={`Edit ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && reason.trim().length >= 3) onSave(changes, reason.trim());
      }}
      style={{ display: "grid", gap: 10 }}
    >
      {fields.map((f) => {
        const id = `edit-${f.key}`;
        const common = {
          id,
          value: draft[f.key],
          onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [f.key]: e.target.value })),
          style: { width: "100%", minHeight: 38, padding: "6px 10px", borderRadius: 8, border: "1px solid #3a3a46", background: "transparent", color: "inherit" },
        };
        return (
          <label key={f.key} htmlFor={id} style={{ display: "grid", gap: 4, fontSize: ".85rem" }}>
            <span style={{ color: "#a7a7b4" }}>{f.label}</span>
            {f.type === "textarea" ? (
              <textarea {...common} rows={3} maxLength={f.max} />
            ) : f.type === "bool" ? (
              <select {...common}>
                <option value="">Not provided</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            ) : f.type === "select" ? (
              <select {...common}>
                <option value="">Not provided</option>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === "number" ? (
              <input {...common} type="number" inputMode="numeric" min={f.min} max={f.max} />
            ) : (
              <input {...common} type={f.type} maxLength={f.max} />
            )}
          </label>
        );
      })}
      <label htmlFor={`edit-reason-${title}`} style={{ display: "grid", gap: 4, fontSize: ".85rem" }}>
        <span style={{ color: "#a7a7b4" }}>Why (saved in the review trail)</span>
        <input
          id={`edit-reason-${title}`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Owner confirmed on call"
          style={{ width: "100%", minHeight: 38, padding: "6px 10px", borderRadius: 8, border: "1px solid #3a3a46", background: "transparent", color: "inherit" }}
        />
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button type="submit" disabled={busy || !changed || reason.trim().length < 3}>
          {busy ? "Saving…" : changed ? `Save ${changed} change${changed === 1 ? "" : "s"}` : "No changes"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** Small pencil-style "Edit" trigger for a section header. */
export function EditTrigger({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Edit ${label}`}
      style={{ float: "right", minHeight: 30, padding: "2px 12px", borderRadius: 8, border: "1px solid #3a3a46", background: "transparent", color: "inherit", cursor: "pointer", fontSize: ".8rem" }}
    >
      ✎ Edit
    </button>
  );
}

"use client";

import { useState } from "react";
import { Button } from "../../ui/Button";
import { WEEK_DAYS } from "../../../lib/onboarding";

export type EditField =
  | { key: string; label: string; type: "text" | "email" | "tel" | "url" | "textarea"; max?: number }
  | { key: string; label: string; type: "number"; min?: number; max?: number }
  | { key: string; label: string; type: "bool" }
  | { key: string; label: string; type: "select"; options: Array<{ value: string; label: string }> }
  // Owner request (10 Dec 2026): staff names (comma separated) and a per-day opening-hours editor.
  | { key: string; label: string; type: "list" }
  | { key: string; label: string; type: "hours" };

type HoursRow = { dayOfWeek: number; isClosed: boolean; opensAt: string | null; closesAt: string | null };
const HOURS_SEP = "|";

/** One text box per day ("09:00-21:00" or "Closed"), held as "seg|seg|..." in WEEK_DAYS order. */
function hoursToInput(v: unknown): string {
  const rows = Array.isArray(v) ? (v as HoursRow[]) : [];
  return WEEK_DAYS.map(({ day }) => {
    const h = rows.find((r) => r.dayOfWeek === day);
    if (!h) return "";
    return h.isClosed ? "Closed" : h.opensAt && h.closesAt ? `${h.opensAt}-${h.closesAt}` : "";
  }).join(HOURS_SEP);
}

function pad(t: string): string {
  const [h, m] = t.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}

function hoursFromInput(raw: string): HoursRow[] {
  const segs = raw.split(HOURS_SEP);
  const rows: HoursRow[] = [];
  WEEK_DAYS.forEach(({ day }, i) => {
    const s = (segs[i] ?? "").trim();
    if (/^closed$/i.test(s)) rows.push({ dayOfWeek: day, isClosed: true, opensAt: null, closesAt: null });
    const m = /^(\d{1,2}:\d{2})\s*[-–to ]+\s*(\d{1,2}:\d{2})$/i.exec(s);
    if (m) rows.push({ dayOfWeek: day, isClosed: false, opensAt: pad(m[1]), closesAt: pad(m[2]) });
  });
  return rows;
}

type Values = Record<string, unknown>;

function toInput(v: unknown, type: EditField["type"]): string {
  if (v === null || v === undefined) return "";
  if (type === "bool") return v ? "true" : "false";
  if (type === "list") return Array.isArray(v) ? v.join(", ") : "";
  if (type === "hours") return hoursToInput(v);
  return String(v);
}

function fromInput(raw: string, field: EditField): unknown {
  if (field.type === "number") return raw.trim() === "" ? null : Number(raw);
  if (field.type === "bool") return raw === "" ? null : raw === "true";
  if (field.type === "select") return raw === "" ? null : raw;
  if (field.type === "list") return raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (field.type === "hours") return hoursFromInput(raw);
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
            {f.type === "hours" ? (
              <span style={{ display: "grid", gap: 6 }}>
                <small style={{ color: "#a7a7b4" }}>Each day: 09:00-21:00, or Closed. Fill all days with Monday&apos;s time:{" "}
                  <button
                    type="button"
                    style={{ border: "1px solid #3a3a46", borderRadius: 6, background: "transparent", color: "inherit", cursor: "pointer" }}
                    onClick={() => setDraft((d) => {
                      const segs = (d[f.key] ?? "").split(HOURS_SEP);
                      const first = segs[0] || "09:00-21:00";
                      return { ...d, [f.key]: WEEK_DAYS.map(() => first).join(HOURS_SEP) };
                    })}
                  >
                    Same for all days
                  </button>
                </small>
                {WEEK_DAYS.map(({ day, label }, i) => (
                  <span key={day} style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 8, alignItems: "center" }}>
                    <span>{label}</span>
                    <input
                      aria-label={`${label} hours`}
                      placeholder="09:00-21:00"
                      value={(draft[f.key] ?? "").split(HOURS_SEP)[i] ?? ""}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraft((d) => {
                          const segs = (d[f.key] ?? "").split(HOURS_SEP);
                          const next = WEEK_DAYS.map((_, j) => (j === i ? v.replace(/\|/g, "") : segs[j] ?? ""));
                          return { ...d, [f.key]: next.join(HOURS_SEP) };
                        });
                      }}
                      style={common.style}
                    />
                  </span>
                ))}
              </span>
            ) : f.type === "textarea" ? (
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
            ) : f.type === "list" ? (
              <input {...common} type="text" maxLength={1000} placeholder="e.g. Raju, Imran, Pooja" />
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

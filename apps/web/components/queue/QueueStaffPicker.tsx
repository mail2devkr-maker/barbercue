"use client";

import styles from "./queue.module.css";

export interface QueueStaffChoice {
  id: string;
  displayName: string;
}

/**
 * Optional "choose your barber" control for joining the Live Queue. Empty value = any barber.
 * It is only a request: the shop's automatic allocator honours it when that barber is free.
 */
export function QueueStaffPicker({ idPrefix, staff, value, onChange, disabled }: {
  idPrefix: string;
  staff: QueueStaffChoice[];
  value: string;
  onChange: (staffId: string) => void;
  disabled?: boolean;
}) {
  if (staff.length === 0) return null;
  return (
    <div>
      <label className={styles.fieldLabel} htmlFor={`${idPrefix}-staff`}>Choose a barber (optional)</label>
      <select id={`${idPrefix}-staff`} className={styles.select} value={value} disabled={disabled}
        onChange={(event) => onChange(event.target.value)}>
        <option value="">Any available barber</option>
        {staff.map((member) => (
          <option key={member.id} value={member.id}>{member.displayName}</option>
        ))}
      </select>
    </div>
  );
}

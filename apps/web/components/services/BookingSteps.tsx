import styles from "./booking-steps.module.css";

/** The three steps every booking goes through. `current` is 0-based; earlier steps are done. */
export function BookingSteps({ labels, current }: { labels: readonly string[]; current: number }) {
  return (
    <ol className={styles.steps} aria-label="Booking steps">
      {labels.map((label, i) => (
        <li key={label} className={styles.step} data-state={i < current ? "done" : i === current ? "current" : "next"} aria-current={i === current ? "step" : undefined}>
          <span className={styles.dot} aria-hidden="true">{i < current ? "✓" : i + 1}</span>
          <span className={styles.label}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

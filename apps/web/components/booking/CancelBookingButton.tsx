import styles from "./cancel-booking-button.module.css";

/** Red "cancel" pill with an X-circle icon, used wherever a customer cancels a booking. */
export function CancelBookingButton({ label = "Cancel", onClick, disabled }: { label?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={styles.cancel} onClick={onClick} disabled={disabled}>
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm3.5 3.1 1.4 1.4L13.4 12l3.5 3.5-1.4 1.4-3.5-3.5-3.5 3.5-1.4-1.4 3.5-3.5-3.5-3.5 1.4-1.4 3.5 3.5 3.5-3.5Z"
        />
      </svg>
      {label}
    </button>
  );
}

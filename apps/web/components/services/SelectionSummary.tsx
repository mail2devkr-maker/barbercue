import { computePercentageDiscountPaise, formatMoney, numberToPaise, paiseToRupees, type ServiceDto } from "@barbercue/shared";
import { Button } from "../ui/Button";
import styles from "./selection-summary.module.css";

/** What was chosen in step 1, kept in view while the customer fills in step 2. */
export function SelectionSummary({ services, currency, countryCode, discountPercent = 0, shopOffer = null, disabled, onEdit }: {
  services: ServiceDto[];
  currency: string | null;
  countryCode?: string | null;
  discountPercent?: number;
  /** The shop offer this selection gets. It replaces the website discount, never adds to it. */
  shopOffer?: { title: string; saving: number } | null;
  disabled?: boolean;
  onEdit: () => void;
}) {
  const money = (amount: number) => formatMoney(amount, currency, countryCode);
  const subtotal = services.reduce((sum, s) => sum + numberToPaise(s.price), 0);
  const discount = shopOffer ? Math.min(subtotal, numberToPaise(shopOffer.saving)) : computePercentageDiscountPaise(subtotal, discountPercent);
  return (
    <aside className={styles.summary} aria-label="Selected services">
      <div className={styles.head}>
        <h2>Your Services ({services.length})</h2>
        <Button type="button" variant="outline" disabled={disabled} onClick={onEdit}>Edit services</Button>
      </div>
      <ul className={styles.items}>
        {services.map((s) => (
          <li key={s.id}>
            <span>{s.name}<small>{s.durationMinutes} min</small></span>
            <span>{money(s.price)}</span>
          </li>
        ))}
      </ul>
      {discount > 0 && <p className={styles.discount}><span>{shopOffer ? `Shop offer: ${shopOffer.title}` : `FastQue offer (${discountPercent}% off)`}</span><span>−{money(paiseToRupees(discount))}</span></p>}
      <p className={styles.total}><strong>Total</strong><strong>{money(paiseToRupees(subtotal - discount))}</strong></p>
      <small>{services.reduce((sum, s) => sum + s.durationMinutes, 0)} min</small>
    </aside>
  );
}

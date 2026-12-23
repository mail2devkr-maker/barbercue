"use client";

import { useId, useMemo, useState } from "react";
import type { SalonProfileDto, ServiceDto } from "@barbercue/shared";
import {
  computePercentageDiscountPaise,
  formatMoney,
  MAX_SERVICES_PER_BOOKING,
  numberToPaise,
  paiseToRupees,
  searchSalonServices,
} from "@barbercue/shared";
import { Button } from "../ui/Button";
import styles from "./booking.module.css";
import chipStyles from "../dashboard/service-filter.module.css";
import { categoryKey, listCategories } from "../../lib/service-categories";

export function ServiceStep({
  services,
  selectedServiceIds,
  onToggle,
  currency,
  countryCode,
  onlineBookingDiscountPercent = 0,
  shopOffer = null,
  serviceOffers,
  showStepNumber = true,
  maxServices = MAX_SERVICES_PER_BOOKING,
  disabled = false,
  onContinue,
}: {
  services: ServiceDto[];
  selectedServiceIds: string[];
  onToggle: (serviceId: string) => void;
  currency: string | null;
  countryCode?: string | null;
  onlineBookingDiscountPercent?: number;
  /** The shop offer this selection gets. It replaces the website discount, never adds to it. */
  shopOffer?: { title: string; saving: number } | null;
  /** Services a shop offer makes cheaper for everyone (profile `serviceOffers`), shown on the list. */
  serviceOffers?: SalonProfileDto["serviceOffers"];
  showStepNumber?: boolean;
  maxServices?: number;
  disabled?: boolean;
  onContinue?: () => void;
}) {
  const byId = new Map(services.map((service) => [service.id, service]));
  const selected = selectedServiceIds.flatMap((id) => {
    const service = byId.get(id);
    return service ? [service] : [];
  });
  const minutes = selected.reduce((sum, service) => sum + service.durationMinutes, 0);
  const subtotal = selected.reduce((sum, service) => sum + numberToPaise(service.price), 0);
  const discount = shopOffer ? Math.min(subtotal, numberToPaise(shopOffer.saving)) : computePercentageDiscountPaise(subtotal, onlineBookingDiscountPercent);
  const money = (amount: number) => formatMoney(amount, currency, countryCode);
  const atLimit = selected.length >= maxServices;
  // Search the salon's own menu as the customer types (names, synonyms, Hinglish, small typos,
  // categories). Selected services stay in the cart even when the search hides them from the list.
  const [query, setQuery] = useState("");
  const searchId = useId();
  const [category, setCategory] = useState<string | null>(null);
  const categories = useMemo(() => listCategories(services, true), [services]);
  const shown = useMemo(
    () => searchSalonServices(services, query).filter((s) => category === null || categoryKey(s.category) === category),
    [services, query, category],
  );
  const searching = query.trim().length > 0;

  return (
    <section className={showStepNumber ? [styles.serviceStep, styles.stepCard].join(" ") : styles.serviceStep}>
      <h2 className={styles.stepHeading}>
        {showStepNumber && <span className={styles.stepNumber}>1</span>}
        Select services
      </h2>
      <div className={styles.serviceCartLayout}>
        <div className={styles.serviceList}>
          {services.length > 0 && (
            <div className={styles.serviceSearch} role="search">
              <label htmlFor={searchId} className={styles.serviceSearchLabel}>Search services</label>
              <div className={styles.serviceSearchField}>
                <span className={styles.serviceSearchIcon} aria-hidden="true">⌕</span>
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Type a service — e.g. hair, facial, wax"
                  aria-describedby={`${searchId}-count`}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && query) {
                      event.preventDefault();
                      setQuery("");
                    }
                  }}
                />
                {searching && (
                  <button type="button" className={styles.serviceSearchClear} aria-label="Clear search" onClick={() => setQuery("")}>×</button>
                )}
              </div>
              <p id={`${searchId}-count`} className={styles.optionMeta} aria-live="polite">
                {searching ? `${shown.length} of ${services.length} services` : `${services.length} services`}
              </p>
            </div>
          )}
          {categories.length > 1 && (
            <div className={chipStyles.chips} role="group" aria-label="Filter by category">
              <button type="button" data-category-chip="" className={chipStyles.chip} aria-pressed={category === null} onClick={() => setCategory(null)}>
                All ({services.length})
              </button>
              {categories.map((c) => (
                <button key={c.key || "none"} type="button" data-category-chip="" className={chipStyles.chip} aria-pressed={category === c.key} onClick={() => setCategory(category === c.key ? null : c.key)}>
                  {c.label} ({c.count})
                </button>
              ))}
            </div>
          )}
          {services.length === 0 && <p className={styles.optionMeta}>No services available.</p>}
          {searching && shown.length === 0 && (
            <p className={styles.optionMeta}>
              No services match “{query.trim()}”.{" "}
              <button type="button" className={styles.serviceSearchReset} onClick={() => setQuery("")}>Show all services</button>
            </p>
          )}
          {shown.map((service) => {
            const isSelected = selectedServiceIds.includes(service.id);
            const deal = serviceOffers?.find((o) => o.serviceId === service.id);
            // The larger of the two discounts applies, so the shop's is shown only when it wins.
            const dealWins = deal && numberToPaise(deal.saving) > computePercentageDiscountPaise(numberToPaise(service.price), onlineBookingDiscountPercent);
            return (
              <button
                key={service.id}
                type="button"
                onClick={() => onToggle(service.id)}
                aria-pressed={isSelected}
                disabled={disabled || (atLimit && !isSelected)}
                className={`${styles.optionRow} ${styles.cartOption} ${isSelected ? styles.optionRowSelected : ""}`}
              >
                <span>
                  <span className={styles.optionName}>{service.name}</span>
                  <span className={styles.cartDuration}>{service.durationMinutes} min</span>
                </span>
                <span className={styles.optionPrice}>
                  {dealWins ? <><s aria-label={`Usual price ${money(service.price)}`} style={{ opacity: 0.6, fontWeight: 400 }}>{money(service.price)}</s> {money(deal.offerPrice)}</> : money(service.price)}
                </span>
                <span className={styles.cartAdd} aria-hidden="true">{isSelected ? "✓" : "+"}</span>
              </button>
            );
          })}
          {atLimit && <p className={styles.optionMeta}>You can select up to {maxServices} services.</p>}
        </div>
        <aside className={styles.serviceCart} aria-label="Service cart">
          <h3>Your services</h3>
          {selected.length === 0 ? (
            <p className={styles.optionMeta}>Tap + to add services.</p>
          ) : (
            <ul className={styles.cartItems}>
              {selected.map((service) => (
                <li key={service.id}>
                  <span>{service.name}<small className={styles.cartDuration}>{service.durationMinutes} min</small></span>
                  <span>{money(service.price)}</span>
                  <button
                    type="button"
                    className={styles.cartRemove}
                    aria-label={`Remove ${service.name} from cart`}
                    disabled={disabled}
                    onClick={() => onToggle(service.id)}
                  >×</button>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.cartTotals} aria-live="polite" aria-atomic="true">
            {discount > 0 && <div><span>{shopOffer ? `Shop offer: ${shopOffer.title}` : `FastQue offer (${onlineBookingDiscountPercent}% off)`}</span><span style={{ whiteSpace: "nowrap" }}>−{money(paiseToRupees(discount))}</span></div>}
            <div><strong>Total</strong><strong>{money(paiseToRupees(subtotal - discount))}</strong></div>
            {selected.length > 0 && <small className={styles.optionMeta}>{minutes} min total</small>}
          </div>
          {onContinue && (
            <div className={styles.cartContinue}>
              <Button type="button" variant="primary" fullWidth disabled={disabled || !selected.length} onClick={onContinue}>
                Continue
              </Button>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

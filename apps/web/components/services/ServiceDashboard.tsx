"use client";

import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  EMPTY_DASHBOARD_FILTERS,
  POPULARITY_WINDOW_DAYS,
  SERVICE_GENDERS,
  SERVICE_GENDER_LABELS,
  computePercentageDiscountPaise,
  durationRangesFor,
  formatMoney,
  genderFilterMatches,
  numberToPaise,
  paiseToRupees,
  priceRangesFor,
  serviceParentLabel,
  sortDashboard,
  toDashboardEntries,
  viewDashboard,
  type DashboardEntry,
  type DashboardFilters,
  type DashboardServiceInput,
  type SalonProfileDto,
  type ServiceGender,
  type ServiceParentId,
  type ServiceRange,
  type ServiceSort,
} from "@barbercue/shared";
import { Button } from "../ui/Button";
import { EditorialImage } from "../editorial/EditorialImage";
import { DashIcon } from "../customer-dashboard/icons";
import { useSpeechInput } from "../../lib/use-speech";
import { serviceArtworkId } from "../../lib/service-artwork";
import { ServiceCategoryIcon } from "./ServiceCategoryIcon";
import styles from "./service-dashboard.module.css";

/** Cards drawn at once; a city-wide catalogue can hold hundreds of services. */
const PAGE_SIZE = 48;
const QUICK_PICKS = 4;

const SORT_LABELS: Record<ServiceSort, string> = {
  recommended: "Recommended",
  popularity: "Popularity",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
  "duration-asc": "Duration: short to long",
  "duration-desc": "Duration: long to short",
};

// Quick Picks sit beside the cart on wide screens and above the list on phones, in one place in the
// DOM each time so the keyboard order always matches what is on screen.
const NARROW = "(max-width: 960px)";
const narrowQuery = () =>
  typeof window === "undefined" || typeof window.matchMedia !== "function" ? null : window.matchMedia(NARROW);
function useNarrow(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = narrowQuery();
      query?.addEventListener("change", notify);
      return () => query?.removeEventListener("change", notify);
    },
    () => narrowQuery()?.matches ?? false,
    () => false,
  );
}

const minutesText = (low: number, high = low) => (high > low ? `${low}–${high} min` : `${low} min`);

/**
 * The service-selection dashboard. `variant="salon"` lists one salon's own menu with its real prices;
 * `variant="catalogue"` lists services across salons, where every amount is a "from" figure because
 * the real price is only known once a salon is chosen.
 */
export function ServiceDashboard({
  services,
  selectedServiceIds,
  onToggle,
  currency,
  countryCode,
  salonType = null,
  popularIds = [],
  popularScope = "at this salon",
  variant = "salon",
  onlineBookingDiscountPercent = 0,
  shopOffer = null,
  serviceOffers,
  maxServices,
  disabled = false,
  subtitle = "Choose one or more services.",
  continueLabel = "Continue",
  onContinue,
  toolbar,
}: {
  services: DashboardServiceInput[];
  selectedServiceIds: string[];
  onToggle: (serviceId: string) => void;
  currency: string | null;
  countryCode?: string | null;
  /** Only a type the owner confirmed; see inferServiceGender. */
  salonType?: "GENTS" | "LADIES" | "UNISEX" | null;
  popularIds?: readonly string[];
  popularScope?: string;
  variant?: "salon" | "catalogue";
  onlineBookingDiscountPercent?: number;
  /** The shop offer this selection gets. It replaces the website discount, never adds to it. */
  shopOffer?: { title: string; saving: number } | null;
  /** Services a shop offer makes cheaper for everyone (profile `serviceOffers`), shown on the cards. */
  serviceOffers?: SalonProfileDto["serviceOffers"];
  maxServices: number;
  disabled?: boolean;
  subtitle?: string;
  continueLabel?: string;
  onContinue?: () => void;
  toolbar?: ReactNode;
}) {
  const id = useId();
  const narrow = useNarrow();
  const catalogue = variant === "catalogue";
  const [filters, setFilters] = useState<DashboardFilters>(EMPTY_DASHBOARD_FILTERS);
  const [pickedSort, setPickedSort] = useState<ServiceSort | null>(null);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const speech = useSpeechInput("en-IN", (text) => change({ query: text.replace(/[.?!]+$/, "") }));

  function change(next: Partial<DashboardFilters>) {
    setFilters((current) => ({ ...current, ...next }));
    setLimit(PAGE_SIZE);
  }

  const money = (amount: number) => formatMoney(amount, currency, countryCode);
  const entries = useMemo(() => toDashboardEntries(services, salonType), [services, salonType]);
  const hasPhotos = useMemo(() => entries.some((e) => serviceArtworkId(e) !== null), [entries]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.service.id, e])), [entries]);
  const popular = useMemo(() => popularIds.filter((serviceId) => byId.has(serviceId)), [popularIds, byId]);
  const popularSet = useMemo(() => new Set(popular), [popular]);
  const priceRanges = useMemo(() => priceRangesFor(services.map((s) => s.price)), [services]);
  const durationRanges = useMemo(() => durationRangesFor(services.map((s) => s.durationMinutes)), [services]);
  const genders = useMemo(
    () => SERVICE_GENDERS.map((g) => ({ id: g, count: entries.filter((e) => genderFilterMatches(g, e.gender)).length })),
    [entries],
  );

  const searching = filters.query.trim().length > 0;
  // While searching, the best match leads unless the customer chose a sort themselves.
  const sort = pickedSort ?? (!searching && popular.length > 0 ? "popularity" : "recommended");
  const view = useMemo(() => viewDashboard(entries, filters), [entries, filters]);
  const shown = useMemo(() => sortDashboard(view.shown, sort, popular), [view.shown, sort, popular]);
  const activeFilters = [filters.gender, filters.parent, filters.price, filters.duration].filter(Boolean).length + (filters.subcategory ? 1 : 0);
  const filtered = searching || activeFilters > 0;

  const selectedIds = new Set(selectedServiceIds);
  const selected = selectedServiceIds.flatMap((serviceId) => byId.get(serviceId) ?? []);
  const atLimit = selected.length >= maxServices;
  const minutes = selected.reduce((sum, e) => sum + e.service.durationMinutes, 0);
  const subtotal = selected.reduce((sum, e) => sum + numberToPaise(e.service.price), 0);
  const discount = catalogue ? 0 : shopOffer ? Math.min(subtotal, numberToPaise(shopOffer.saving)) : computePercentageDiscountPaise(subtotal, onlineBookingDiscountPercent);
  const from = catalogue ? "From " : "";
  const total = `${selected.length ? from : ""}${money(paiseToRupees(subtotal - discount))}`;
  const countText = `${selected.length} service${selected.length === 1 ? "" : "s"}`;

  const rangeText = (range: ServiceRange, text: (n: number) => string) =>
    range.min === null || range.min === 0 ? `Up to ${text(range.max!)}` : range.max === null ? `${text(range.min)} and above` : `${text(range.min)} – ${text(range.max)}`;
  const pickRange = (ranges: ServiceRange[], rangeId: string) => ranges.find((r) => r.id === rangeId) ?? null;
  const priceText = ({ service }: DashboardEntry) =>
    `${service.priceMax !== undefined && service.priceMax > service.price ? "From " : ""}${money(service.price)}`;
  // The larger of the two discounts applies, so the shop's is shown only when it wins.
  const cardPrice = (entry: DashboardEntry) => {
    const deal = serviceOffers?.find((o) => o.serviceId === entry.service.id);
    if (!deal || numberToPaise(deal.saving) <= computePercentageDiscountPaise(numberToPaise(entry.service.price), onlineBookingDiscountPercent)) return priceText(entry);
    return <><s className={styles.usualPrice} aria-label={`Usual price ${money(entry.service.price)}`}>{money(entry.service.price)}</s> {money(deal.offerPrice)}</>;
  };
  const reset = () => { setFilters(EMPTY_DASHBOARD_FILTERS); setLimit(PAGE_SIZE); };

  const quickPicks = popular.length > 0 && (
    <section className={styles.quick} aria-labelledby={`${id}-quick`}>
      <div className={styles.quickHead}>
        <span className={styles.quickIcon} aria-hidden="true">⚡</span>
        <div>
          <h3 id={`${id}-quick`}>Quick Picks</h3>
          <p>Most booked {popularScope} in the last {POPULARITY_WINDOW_DAYS} days</p>
        </div>
      </div>
      <ul className={styles.quickList}>
        {popular.slice(0, QUICK_PICKS).map((serviceId) => {
          const entry = byId.get(serviceId)!;
          const isSelected = selectedIds.has(serviceId);
          return (
            <li key={serviceId}>
              <button type="button" className={styles.quickCard} aria-pressed={isSelected} disabled={disabled || (atLimit && !isSelected)} onClick={() => onToggle(serviceId)}>
                <Thumb entry={entry} sizes="160px" />
                <span className={styles.quickName}>{entry.name}</span>
                <span className={styles.quickPrice}>{cardPrice(entry)}</span>
                <span className={styles.round} aria-hidden="true">{isSelected ? "✓" : "+"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className={styles.root} data-variant={variant}>
      <div className={styles.columns}>
        <div className={styles.main}>
          <div className={styles.tools}>
            <div className={styles.titleRow}>
              <div>
                <h2 className={styles.title}>Select Services</h2>
                <p className={styles.subtitle}>{subtitle}</p>
              </div>
              {toolbar}
            </div>

            {services.length > 0 && (
              <>
                <div className={styles.searchRow} role="search">
                  <label htmlFor={`${id}-search`} className={styles.srOnly}>Search services</label>
                  <div className={styles.searchField}>
                    <DashIcon name="search" />
                    <input
                      id={`${id}-search`}
                      type="search"
                      value={filters.query}
                      autoComplete="off"
                      spellCheck={false}
                      enterKeyHint="search"
                      placeholder={speech.listening ? "Listening…" : "Search services, e.g. haircut, facial, waxing"}
                      aria-describedby={`${id}-count`}
                      onChange={(event) => change({ query: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && filters.query) {
                          event.preventDefault();
                          change({ query: "" });
                        }
                      }}
                    />
                    {searching && (
                      <button type="button" className={styles.iconButton} aria-label="Clear search" onClick={() => change({ query: "" })}>×</button>
                    )}
                    {/* Only where the browser can really listen; the text it hears is searched like typing. */}
                    {speech.supported && (
                      <button type="button" className={styles.iconButton} data-listening={speech.listening || undefined} aria-label={speech.listening ? "Stop listening" : "Search by voice"} onClick={speech.listening ? speech.stop : speech.start}>
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></svg>
                      </button>
                    )}
                  </div>
                  <button type="button" className={styles.filterToggle} aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen((open) => !open)}>
                    Filters{activeFilters > 0 && <span className={styles.filterCount} aria-label={`${activeFilters} active`}>{activeFilters}</span>}
                  </button>
                </div>
                {speech.error && <p className={styles.note} role="status">{speech.error}</p>}

                <div id={`${id}-filters`} className={styles.filters} data-open={filtersOpen || undefined} role="group" aria-label="Filters">
                  <Pill label="Gender" value={filters.gender ?? ""} onChange={(v) => change({ gender: (v || null) as ServiceGender | null })}>
                    <option value="">All</option>
                    {genders.map((g) => (
                      <option key={g.id} value={g.id} disabled={g.count === 0}>{SERVICE_GENDER_LABELS[g.id]}</option>
                    ))}
                  </Pill>
                  <Pill label="Category" value={filters.parent ?? ""} onChange={(v) => change({ parent: (v || null) as ServiceParentId | null, subcategory: null })}>
                    <option value="">All</option>
                    {view.parents.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.count})</option>)}
                  </Pill>
                  {view.subcategories.length > 1 && (
                    <Pill label="Type" value={filters.subcategory ?? ""} onChange={(v) => change({ subcategory: v || null })}>
                      <option value="">All</option>
                      {view.subcategories.map((s) => <option key={s.label} value={s.label}>{s.label} ({s.count})</option>)}
                    </Pill>
                  )}
                  {priceRanges.length > 0 && (
                    <Pill label="Price" value={filters.price?.id ?? ""} onChange={(v) => change({ price: pickRange(priceRanges, v) })}>
                      <option value="">Any</option>
                      {priceRanges.map((r) => <option key={r.id} value={r.id}>{rangeText(r, money)}</option>)}
                    </Pill>
                  )}
                  {durationRanges.length > 0 && (
                    <Pill label="Duration" value={filters.duration?.id ?? ""} onChange={(v) => change({ duration: pickRange(durationRanges, v) })}>
                      <option value="">Any</option>
                      {durationRanges.map((r) => <option key={r.id} value={r.id}>{rangeText(r, (n) => `${n} min`)}</option>)}
                    </Pill>
                  )}
                  <button type="button" className={styles.reset} disabled={!filtered} onClick={reset}>
                    <span aria-hidden="true">↺</span> Reset
                  </button>
                </div>
              </>
            )}

            {view.parents.length > 1 && (
              <div className={styles.tiles} role="group" aria-label="Categories">
                {[{ id: "all" as const, label: "All Services", count: view.total }, ...view.parents].map((c) => {
                  const active = c.id === "all" ? filters.parent === null : filters.parent === c.id;
                  return (
                    <button key={c.id} type="button" data-category-chip="" className={styles.tile} data-parent={c.id} aria-pressed={active} onClick={() => change({ parent: c.id === "all" ? null : c.id, subcategory: null })}>
                      <ServiceCategoryIcon id={c.id} size={22} />
                      <span>{c.label}</span>
                      <small>({c.count})</small>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {narrow && quickPicks}

          <div className={styles.browse} data-sidebar={view.parents.length > 1 || undefined}>
            {view.parents.length > 1 && (
              <nav className={styles.sidebar} aria-label="Service categories">
                <button type="button" className={styles.sideLink} data-parent="all" aria-current={filters.parent === null ? "true" : undefined} onClick={() => change({ parent: null, subcategory: null })}>
                  <ServiceCategoryIcon id="all" size={20} /><span>All Services</span><small>{view.total}</small>
                </button>
                {view.parents.map((c) => (
                  <div key={c.id}>
                    <button type="button" className={styles.sideLink} data-parent={c.id} aria-current={filters.parent === c.id ? "true" : undefined} onClick={() => change({ parent: c.id, subcategory: null })}>
                      <ServiceCategoryIcon id={c.id} size={20} /><span>{c.label}</span><small>{c.count}</small>
                    </button>
                    {filters.parent === c.id && view.subcategories.length > 1 && (
                      <SubcategoryButtons className={styles.sideSubs} options={view.subcategories} value={filters.subcategory} onPick={(subcategory) => change({ subcategory })} />
                    )}
                  </div>
                ))}
              </nav>
            )}

            <section className={styles.panel} aria-labelledby={`${id}-list`}>
              <div className={styles.panelHead}>
                <h3 id={`${id}-list`} className={styles.panelTitle}>
                  <ServiceCategoryIcon id={filters.parent ?? "all"} />
                  <span>{filters.parent ? serviceParentLabel(filters.parent) : "All Services"}</span>
                </h3>
                <div className={styles.panelTools}>
                  <Pill label="Sort by" value={sort} onChange={(v) => setPickedSort(v as ServiceSort)}>
                    {(Object.keys(SORT_LABELS) as ServiceSort[])
                      .filter((key) => key !== "popularity" || popular.length > 0)
                      .map((key) => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}
                  </Pill>
                  <fieldset className={styles.layoutSwitch}>
                    <legend className={styles.srOnly}>Layout</legend>
                    {(["grid", "list"] as const).map((option) => (
                      <label key={option} title={option === "grid" ? "Grid view" : "List view"}>
                        <input type="radio" name={`${id}-layout`} value={option} checked={layout === option} onChange={() => setLayout(option)} />
                        <span className={styles.srOnly}>{option === "grid" ? "Grid view" : "List view"}</span>
                        {option === "grid" ? <ServiceCategoryIcon id="all" size={18} /> : (
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16" /></svg>
                        )}
                      </label>
                    ))}
                  </fieldset>
                </div>
              </div>
              {filters.parent && view.subcategories.length > 1 && (
                <SubcategoryButtons className={styles.subChips} options={view.subcategories} value={filters.subcategory} onPick={(subcategory) => change({ subcategory })} />
              )}
              <div className={styles.countRow}>
                <p id={`${id}-count`} className={styles.count} aria-live="polite">
                  {filtered ? `${shown.length} of ${services.length} services` : `${services.length} services`}
                </p>
                {hasPhotos && <p className={styles.photoNote}>{catalogue ? "Photos are illustrative." : "Photos are illustrative, not this salon’s own work."}</p>}
              </div>
              {services.length === 0 && <p className={styles.empty}>No services available.</p>}
              {services.length > 0 && shown.length === 0 && (
                <p className={styles.empty}>
                  {searching ? <>No services match “{filters.query.trim()}”.</> : <>No services match these filters.</>}{" "}
                  <button type="button" className={styles.linkButton} onClick={reset}>Show all services</button>
                </p>
              )}
              {atLimit && <p className={styles.note} role="status">You can select up to {maxServices} services.</p>}
              <div className={styles.cards} data-layout={layout}>
                {shown.slice(0, limit).map((entry) => {
                  const { service } = entry;
                  const isSelected = selectedIds.has(service.id);
                  return (
                    <button key={service.id} type="button" className={styles.card} data-parent={entry.parent} aria-pressed={isSelected} aria-describedby={serviceArtworkId(entry) ? `${id}-photo-${service.id}` : undefined} disabled={disabled || (atLimit && !isSelected)} onClick={() => onToggle(service.id)}>
                      <Thumb entry={entry} id={`${id}-photo-${service.id}`} sizes={layout === "list" ? "72px" : "(max-width: 620px) 100px, 340px"} />
                      <span className={styles.name}>{service.name}</span>
                      <span className={styles.tags}>
                        {popularSet.has(service.id) && <span className={styles.popular}>Popular</span>}
                        <span>{SERVICE_GENDER_LABELS[entry.gender]}</span>
                        <span>{entry.subcategory}</span>
                        {service.salonCount !== undefined && <span>{service.salonCount} salon{service.salonCount === 1 ? "" : "s"}</span>}
                      </span>
                      <span className={styles.meta}>
                        <span className={styles.duration}><DashIcon name="clock" size={15} /> {minutesText(service.durationMinutes, service.durationMax)}</span>
                        <span className={styles.price}>{cardPrice(entry)}</span>
                      </span>
                      {/* aria-pressed already says selected / not selected. */}
                      <span className={styles.add} aria-hidden="true">{isSelected ? "− Remove" : "+ Add"}</span>
                    </button>
                  );
                })}
              </div>
              {shown.length > limit && (
                <Button type="button" variant="outline" className={styles.more} onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                  Show more ({shown.length - limit} left)
                </Button>
              )}
            </section>
          </div>
        </div>

        <div className={styles.side}>
          <aside className={styles.cart} aria-label="Service cart" data-open={cartOpen || undefined} data-empty={selected.length === 0 || undefined}>
            <div className={styles.cartHead}>
              <h3>Your Services ({selected.length})</h3>
              {selected.length > 0 && (
                <button type="button" className={styles.clearAll} disabled={disabled} onClick={() => selected.forEach((e) => onToggle(e.service.id))}>Clear all</button>
              )}
            </div>
            {selected.length === 0 ? (
              <p className={styles.cartEmpty}>Tap a service to add it here.</p>
            ) : (
              <ul id={`${id}-cart`} className={styles.cartItems}>
                {selected.map((entry) => (
                  <li key={entry.service.id}>
                    <Thumb entry={entry} sizes="48px" />
                    <span className={styles.cartName}>
                      {entry.service.name}
                      <small>{minutesText(entry.service.durationMinutes, entry.service.durationMax)}</small>
                    </span>
                    <strong>{priceText(entry)}</strong>
                    <button type="button" className={styles.iconButton} aria-label={`Remove ${entry.service.name} from cart`} disabled={disabled} onClick={() => onToggle(entry.service.id)}>×</button>
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.totals} aria-live="polite" aria-atomic="true">
              {discount > 0 && (
                <div className={styles.discount}><span>{shopOffer ? `Shop offer: ${shopOffer.title}` : `FastQue offer (${onlineBookingDiscountPercent}% off)`}</span><span>−{money(paiseToRupees(discount))}</span></div>
              )}
              <div className={styles.total}><strong>Total</strong><strong>{total}</strong></div>
              {selected.length > 0 && <small>{countText} • {catalogue ? "from " : ""}{minutes} min total</small>}
            </div>
            {selected.length > 0 && (
              <button type="button" className={styles.cartToggle} aria-expanded={cartOpen} aria-controls={`${id}-cart`} onClick={() => setCartOpen((open) => !open)}>
                {cartOpen ? "Hide" : "View"} services
              </button>
            )}
            {catalogue && selected.length > 0 && <p className={styles.cartNote}>Lowest prices listed. Each salon sets its own; you’ll see exact prices next.</p>}
            {onContinue && (
              <Button type="button" variant="primary" fullWidth className={styles.continue} disabled={disabled || selected.length === 0} onClick={onContinue}>
                {continueLabel} <span aria-hidden="true">→</span>
              </Button>
            )}
          </aside>
          {!narrow && quickPicks}
        </div>
      </div>
    </div>
  );
}

/**
 * A picture of this kind of service, else its category icon. Hidden from the reading order, because
 * the name beside it says the same; cards point to it with aria-describedby, which reads its alt text.
 */
function Thumb({ entry, id, sizes }: { entry: DashboardEntry; id?: string; sizes: string }) {
  const artwork = serviceArtworkId(entry);
  return (
    <span id={id} className={styles.thumb} data-parent={entry.parent} data-photo={artwork ? "" : undefined} aria-hidden="true">
      {artwork ? <EditorialImage id={artwork} fill sizes={sizes} /> : <ServiceCategoryIcon id={entry.parent} size={30} />}
    </span>
  );
}

function Pill({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className={styles.pill} data-active={value !== "" || undefined}>
      <span>{label}:</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </label>
  );
}

function SubcategoryButtons({ className, options, value, onPick }: {
  className: string;
  options: Array<{ label: string; count: number }>;
  value: string | null;
  onPick: (value: string | null) => void;
}) {
  return (
    <div className={className} role="group" aria-label="Type of service">
      {options.map((s) => (
        <button key={s.label} type="button" data-category-chip="" aria-pressed={value === s.label} onClick={() => onPick(value === s.label ? null : s.label)}>
          {s.label} <small>({s.count})</small>
        </button>
      ))}
    </div>
  );
}

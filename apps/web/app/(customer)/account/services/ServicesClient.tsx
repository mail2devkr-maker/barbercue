"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DISCOVERY_PATHS,
  MAX_SERVICES_PER_BOOKING,
  currencyForCountry,
  type DashboardServiceInput,
  type ServiceCatalogueDto,
} from "@barbercue/shared";
import { apiFetch } from "../../../../lib/api";
import { useCustomerPrefs } from "../../../../lib/customer-preferences";
import { Button } from "../../../../components/ui/Button";
import { BookingSteps } from "../../../../components/services/BookingSteps";
import { ServiceDashboard } from "../../../../components/services/ServiceDashboard";
import { ServiceSalonResults } from "../../../../components/services/ServiceSalonResults";
import styles from "../../../../components/services/service-salons.module.css";

const BASE = "/account/services";
const STEPS = ["Select Services", "Choose a Salon", "Your Details"] as const;

/** The scope both API calls share: the customer's own city, or their whole country. */
export function catalogueScope(city: { slug: string; countryCode: string } | null, wholeCountry: boolean): string {
  const params = new URLSearchParams({ countryCode: city?.countryCode ?? "IN" });
  if (city && !wholeCountry) params.set("city", city.slug);
  return params.toString();
}

export function toDashboardServices(catalogue: ServiceCatalogueDto): DashboardServiceInput[] {
  return catalogue.items.map((item) => ({
    id: item.key,
    name: item.name,
    category: item.category,
    subcategory: item.subcategory,
    gender: item.gender,
    price: item.priceMin,
    priceMax: item.priceMax,
    durationMinutes: item.durationMin,
    durationMax: item.durationMax,
    salonCount: item.salonCount,
  }));
}

/**
 * Service first: pick services from everything salons really offer, then see which salons offer them.
 * The selection and step live in the URL, so Back, refresh and a shared link all work.
 */
export function ServicesClient() {
  const router = useRouter();
  const params = useSearchParams();
  const { preferredCity } = useCustomerPrefs();
  const [wholeCountry, setWholeCountry] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => (params.get("services") ?? "").split(",").filter(Boolean).slice(0, MAX_SERVICES_PER_BOOKING));
  const countryCode = preferredCity?.countryCode ?? "IN";
  const scope = catalogueScope(preferredCity, wholeCountry);
  const request = `${scope}#${attempt}`;
  const [loaded, setLoaded] = useState<{ request: string; data: ServiceCatalogueDto | null } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<ServiceCatalogueDto>(`${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.serviceCatalogue}?${scope}`)
      .then((data) => { if (!cancelled) setLoaded({ request, data }); })
      .catch(() => { if (!cancelled) setLoaded({ request, data: null }); });
    return () => { cancelled = true; };
  }, [scope, request]);

  const ready = loaded?.request === request ? loaded : null;
  const services = useMemo(() => (ready?.data ? toDashboardServices(ready.data) : []), [ready]);
  const byKey = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  // A key from an old link that nobody offers here any more is dropped, not sent.
  const chosen = selectedKeys.filter((key) => byKey.has(key));
  const showSalons = params.get("step") === "salons" && chosen.length > 0;

  const wasShowing = useRef(showSalons);
  useEffect(() => {
    if (wasShowing.current === showSalons) return;
    wasShowing.current = showSalons;
    topRef.current?.scrollIntoView({ block: "start" });
    topRef.current?.focus({ preventScroll: true });
  }, [showSalons]);

  const place = preferredCity && !wholeCountry ? preferredCity.name : preferredCity && preferredCity.countryCode !== "IN" ? "your country" : "India";
  const hrefFor = (step: "services" | "salons") =>
    `${BASE}?${new URLSearchParams({ services: chosen.join(","), ...(step === "salons" ? { step } : {}) })}`;

  const placePicker = (
    <p className={styles.place}>
      Salons in <strong>{place}</strong>{" "}
      {preferredCity && (
        <button type="button" onClick={() => setWholeCountry((value) => !value)}>
          {wholeCountry ? `Only ${preferredCity.name}` : "Search everywhere"}
        </button>
      )}{" "}
      <Link href="/account/profile#location">{preferredCity ? "Change city" : "Set your city"}</Link>
    </p>
  );

  return (
    <div className={styles.page} ref={topRef} tabIndex={-1}>
      <h1 className={styles.srOnly}>Services</h1>
      <BookingSteps labels={STEPS} current={showSalons ? 1 : 0} />
      {!ready ? (
        <p className={styles.state} role="status">Loading services…</p>
      ) : !ready.data ? (
        <div className={styles.state} role="alert">
          <p>Services could not be loaded. Check your connection and try again.</p>
          <Button type="button" variant="primary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      ) : showSalons ? (
        <ServiceSalonResults
          scope={scope}
          place={place}
          selected={chosen.map((key) => ({ key, name: byKey.get(key)!.name }))}
          onEdit={() => router.push(hrefFor("services"), { scroll: false })}
        />
      ) : services.length === 0 ? (
        <div className={styles.state}>
          <p>No salon in {place} has listed its services yet.</p>
          {placePicker}
        </div>
      ) : (
        <ServiceDashboard
          variant="catalogue"
          services={services}
          selectedServiceIds={chosen}
          onToggle={(key) => setSelectedKeys((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]))}
          currency={currencyForCountry(countryCode)}
          countryCode={countryCode}
          popularIds={ready.data.popularKeys}
          popularScope={`in ${place}`}
          maxServices={MAX_SERVICES_PER_BOOKING}
          subtitle="Pick what you need and we’ll show the salons that offer it."
          continueLabel="Find Salons"
          onContinue={() => {
            // Keep the choice on this step's own history entry too, so Back then refresh does not lose it.
            window.history.replaceState(null, "", hrefFor("services"));
            router.push(hrefFor("salons"), { scroll: false });
          }}
          toolbar={placePicker}
        />
      )}
    </div>
  );
}

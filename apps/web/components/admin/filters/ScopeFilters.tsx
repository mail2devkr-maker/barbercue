"use client";

import { useCallback } from "react";
import { ADMIN_PATHS, type AdminLocationOptionDto, type AdminSalonOptionDto } from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import { SearchCombobox } from "./SearchCombobox";
import { ALL_SALONS, placeParams, placeText, salonText, withPlace, type AnalyticsScope } from "./scope";
import css from "./filters.module.css";

const BASE = `${ADMIN_PATHS.admin}/${ADMIN_PATHS.analytics}`;

const plural = (n: number) => `${n} salon${n === 1 ? "" : "s"}`;

/** Salon and location filters for the analytics pages. */
export function ScopeFilters({ scope, onChange }: { scope: AnalyticsScope; onChange: (scope: AnalyticsScope) => void }) {
  const { salon, place } = scope;
  // With a place chosen, only its salons are suggested.
  const findSalons = useCallback(
    (q: string) => apiFetch<AdminSalonOptionDto[]>(`${BASE}/${ADMIN_PATHS.salonOptions}?${new URLSearchParams({ q, ...placeParams(place) })}`),
    [place],
  );
  const findPlaces = useCallback(
    (q: string) => apiFetch<AdminLocationOptionDto[]>(`${BASE}/${ADMIN_PATHS.locationOptions}?${new URLSearchParams({ q })}`),
    [],
  );

  return (
    <div className={css.filters} role="group" aria-label="Filter by salon or location">
      <SearchCombobox
        label="Salon"
        icon="store"
        placeholder="Type a salon name or Shop ID"
        value={salon}
        onChange={(next) => onChange({ ...scope, salon: next })}
        search={findSalons}
        keyOf={(s) => s.id}
        textOf={salonText}
        render={(s) => ({
          title: s.name,
          sub: [s.publicId, s.area, s.city, s.status === "ACTIVE" ? null : s.status.toLowerCase()].filter(Boolean).join(" · "),
        })}
        emptyText={place ? `No salon matches in ${placeText(place)}.` : "No salon matches."}
      />
      <SearchCombobox
        label="Location"
        icon="pin"
        placeholder="Type a city or area"
        value={place}
        onChange={(next) => onChange(withPlace(scope, next))}
        search={findPlaces}
        keyOf={(p) => `${p.cityId}:${p.area ?? ""}`}
        textOf={placeText}
        render={(p) => ({ title: p.area ?? p.city, sub: `${p.area ? `Area in ${p.city}` : `City, ${p.state}`} · ${plural(p.salons)}` })}
        emptyText="No salon is registered in a place like that."
      />
      {(salon || place) && (
        <button type="button" className={css.reset} onClick={() => onChange(ALL_SALONS)}>
          Show all salons
        </button>
      )}
    </div>
  );
}

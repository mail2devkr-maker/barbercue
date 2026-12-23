"use client";

import { MAX_SERVICES_PER_BOOKING, type SalonProfileDto, type ServiceDto } from "@barbercue/shared";
import { ServiceDashboard } from "../services/ServiceDashboard";

/** Step 1 of booking and of joining the Live Queue: the salon's own menu in the service dashboard. */
export function ServiceStep({
  maxServices = MAX_SERVICES_PER_BOOKING,
  ...props
}: {
  services: ServiceDto[];
  selectedServiceIds: string[];
  onToggle: (serviceId: string) => void;
  currency: string | null;
  countryCode?: string | null;
  salonType?: "GENTS" | "LADIES" | "UNISEX" | null;
  popularIds?: readonly string[];
  onlineBookingDiscountPercent?: number;
  shopOffer?: { title: string; saving: number } | null;
  serviceOffers?: SalonProfileDto["serviceOffers"];
  maxServices?: number;
  disabled?: boolean;
  subtitle?: string;
  continueLabel?: string;
  onContinue?: () => void;
}) {
  return <ServiceDashboard {...props} maxServices={maxServices} />;
}

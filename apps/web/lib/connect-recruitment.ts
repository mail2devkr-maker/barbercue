"use client";

import type { RecruitOfferDto, RecruitTerms } from "@barbercue/shared";
import { apiFetch } from "./api";

/** Connect Recruitment client. The server decides every permission, vacancy and amount. */
export function recruitmentEnabled(env: string | undefined = process.env.NEXT_PUBLIC_CONNECT_RECRUITMENT_ENABLED): boolean {
  return env === "true" && process.env.NEXT_PUBLIC_FASTQUE_CONNECT_ENABLED === "true";
}

type Method = "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
export function recruitApi<T>(path: string, method: Method = "GET", body?: unknown): Promise<T> {
  return apiFetch<T>(`connect/recruitment/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

export const rupeesFromPaise = (p: number | null | undefined) =>
  p == null ? "—" : `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export const PAY_UNIT: Record<string, string> = { HOUR: "hour", DAY: "day", MONTH: "month", SHIFT: "shift" };

export interface RecruitBadgeDto {
  kind: string;
  label: string;
  at?: string;
}
export interface RecruitProfileDto {
  userId: string;
  displayName: string;
  profession: string;
  professionLabel: string;
  headline: string | null;
  skills: string[];
  experienceYears: number;
  city: string;
  locality: string | null;
  expectedPayPaise: number | null;
  expectedPayUnit: string | null;
  openToFullTime: boolean;
  openToPartTime: boolean;
  portfolioUrl: string | null;
  phoneVerified: boolean;
  completedShifts: number;
  badges: RecruitBadgeDto[];
  distanceKm: number | null;
  phone: string | null;
  discoverable?: boolean;
  sharePhoneWithConnections?: boolean;
  availability?: string;
  conversationId?: string | null;
  requestPending?: boolean;
}
export interface RecruitSalonDto {
  id: string;
  name: string;
  verified: boolean;
  city: string | null;
  locality: string | null;
  address: string | null;
  logoUrl: string | null;
  rating: number | null;
  reviewCount: number;
  profilePath: string | null;
  phone?: string | null;
  hours?: { dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }[];
}
export interface RecruitJobDto {
  id: string;
  title: string;
  profession: string;
  professionLabel: string;
  employmentType: string;
  employmentLabel: string;
  description: string;
  payMinPaise: number;
  payMaxPaise: number;
  payUnit: string;
  hours: string | null;
  vacancies: number;
  skills: string[];
  status: string;
  createdAt: string;
  saved: boolean;
  salon: RecruitSalonDto | null;
  applications?: number;
}
export interface RecruitContextDto {
  conversationId: string;
  viewerSide: "SALON" | "PROFESSIONAL";
  category: string;
  categoryLabel: string;
  blockedByMe: boolean;
  blockedByOther: boolean;
  salon: RecruitSalonDto;
  professional: RecruitProfileDto | null;
  activeJob: RecruitJobDto | null;
  application: { id: string; status: string; jobPostId: string } | null;
}
export type RecruitOffer = RecruitOfferDto & { conflicts: { startsAt: string; endsAt: string; sameSalon: boolean }[] | boolean };
export interface RecruitAgreementDto {
  id: string;
  conversationId: string;
  kind: string;
  version: number;
  terms: RecruitTerms;
  line: string;
  startsAt: string | null;
  endsAt: string | null;
  totalPaise: number | null;
  status: string;
  completedAt: string | null;
  paymentMarkedAt: string | null;
  paymentConfirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  salonName: string | null;
  professionalName: string | null;
  myFeedback: { rating: number; comment: string | null } | null;
  theirFeedback: { rating: number } | null;
  can: { complete: boolean; noShow: boolean; markPaid: boolean; confirmPayment: boolean; cancel: boolean; feedback: boolean };
}
export interface RecruitInterviewDto {
  id: string;
  conversationId: string;
  status: string;
  version: number;
  proposedBy: string;
  mode: string;
  modeLabel: string;
  startsAt: string;
  durationMinutes: number;
  location: string | null;
  cancelReason: string | null;
  can: { confirm: boolean; reschedule: boolean; cancel: boolean; complete: boolean };
}
export interface RecruitShiftDto {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  terms: RecruitTerms;
  line: string;
  payableHours: number;
  vacancies: number;
  filled: number;
  remaining: number;
  status: string;
  emergencyReplacement: boolean;
  expiresAt: string;
}

/** IST calendar date `days` ahead, for date inputs. */
export const istDay = (days = 0) => new Date(Date.now() + days * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);

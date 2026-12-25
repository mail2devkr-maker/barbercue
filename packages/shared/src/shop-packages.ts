import { z } from 'zod';

/**
 * Shop packages: a customer pays the shop once for several services and uses them one by one.
 * The owner's three rules (25 Dec 2026): a package is valid for 6 months; who leaves early gets back what was paid
 * minus the used services at their full price; the money goes straight to the shop, never through FastQue.
 */
/** GET = my packages; GET .../shop/:salonId = what a shop offers (public). */
export const MY_PACKAGES_PATH = 'packages';
/** Website path of one sold package. Its id is random and is the key: who has the link can look, nobody can change. */
export const PACKAGE_CARD_PATH = '/my-package';
export const PACKAGE_VALID_MONTHS = 6;
export const PACKAGE_MAX_SERVICES = 10;
export const PACKAGE_MAX_TIMES = 50;
export const PACKAGE_MAX_PER_SHOP = 30;
/** A use recorded by mistake can be taken back this long. */
export const PACKAGE_UNDO_HOURS = 24;

export const PACKAGE_PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'OTHER'] as const;
export type PackagePaymentMethod = (typeof PACKAGE_PAYMENT_METHODS)[number];

export const createPackageSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    price: z.number().positive().max(1_000_000).multipleOf(0.01),
    items: z
      .array(z.object({ serviceId: z.string().uuid(), times: z.number().int().min(1).max(PACKAGE_MAX_TIMES) }).strict())
      .min(1)
      .max(PACKAGE_MAX_SERVICES)
      .refine((items) => new Set(items.map((i) => i.serviceId)).size === items.length, 'Choose each service once.'),
  })
  .strict();
export type CreatePackageInput = z.infer<typeof createPackageSchema>;

export const packageActiveSchema = z.object({ active: z.boolean() }).strict();
export type PackageActiveInput = z.infer<typeof packageActiveSchema>;

export const sellPackageSchema = z
  .object({
    packageId: z.string().uuid(),
    /** The price the owner saw; a package that changed meanwhile is not sold at another price. */
    price: z.number().positive(),
    phone: z.string().trim().min(1).max(32),
    name: z.string().trim().max(60).optional(),
    paidBy: z.enum(PACKAGE_PAYMENT_METHODS),
    /** Made once per sale by the client, so a second tap cannot sell twice. */
    requestKey: z.string().uuid(),
  })
  .strict();
export type SellPackageInput = z.infer<typeof sellPackageSchema>;

export const usePackageSchema = z.object({ serviceId: z.string().uuid(), requestKey: z.string().uuid() }).strict();
export type UsePackageInput = z.infer<typeof usePackageSchema>;

/** `refund` is the amount the owner saw and agreed to pay back. */
export const leavePackageSchema = z.object({ refund: z.number().min(0) }).strict();
export type LeavePackageInput = z.infer<typeof leavePackageSchema>;

export const soldPackagesQuerySchema = z.object({
  q: z.string().trim().min(1).max(60).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type SoldPackagesQuery = z.infer<typeof soldPackagesQuerySchema>;

export interface PackageItemDto {
  serviceId: string;
  name: string;
  times: number;
  /** The full price of one service: today's for a package on offer, the price on the day of the sale for a sold one. */
  fullPrice: number;
}

export interface ShopPackageDto {
  id: string;
  name: string;
  price: number;
  /** What the same services cost one by one. */
  fullPrice: number;
  active: boolean;
  items: PackageItemDto[];
}

export type SoldPackageState = 'ACTIVE' | 'USED_UP' | 'EXPIRED' | 'LEFT';

export interface SoldPackageDto {
  id: string;
  shopName: string;
  packageName: string;
  paid: number;
  currency: string;
  customerName: string | null;
  customerPhone: string | null;
  soldAt: string;
  expiresAt: string;
  state: SoldPackageState;
  items: Array<PackageItemDto & { used: number; left: number }>;
  uses: Array<{ id: string; name: string; usedAt: string; canUndo: boolean }>;
  /** What the shop pays back if the customer leaves now; null once the package is over. */
  refundNow: number | null;
  /** What the shop paid back when the customer left. */
  refunded: number | null;
}

export interface OwnerPackagesDto {
  currency: string;
  packages: ShopPackageDto[];
}

export interface SoldPackagesPageDto {
  items: SoldPackageDto[];
  total: number;
  nextOffset: number | null;
}

const paise = (amount: number): number => Math.round(amount * 100);

/** Paid minus the used services at full price, never below zero. */
export function packageRefund(paid: number, usedFullPrices: readonly number[]): number {
  return Math.max(0, paise(paid) - usedFullPrices.reduce((sum, p) => sum + paise(p), 0)) / 100;
}

export function packageFullPrice(items: ReadonlyArray<Pick<PackageItemDto, 'times' | 'fullPrice'>>): number {
  return items.reduce((sum, i) => sum + paise(i.fullPrice) * i.times, 0) / 100;
}

/** Six calendar months later; 31 August becomes the last day of February. */
export function packageExpiry(soldAt: Date): Date {
  const end = new Date(soldAt);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + PACKAGE_VALID_MONTHS);
  end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
  return end;
}

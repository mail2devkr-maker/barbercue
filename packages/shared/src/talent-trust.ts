import { z } from 'zod';
import { TALENT_PROFESSION_SLUGS } from './talent';

/* FastQue Talent Phase 4: verification, reviews, appeals, field-assisted registration, plans and fees, analytics. */

export const TALENT_PRO_CHECKS = ['IDENTITY', 'EMPLOYMENT', 'REFERENCE', 'CERTIFICATE', 'SKILL'] as const;
export const TALENT_EMPLOYER_CHECKS = ['CONTACT', 'LOCATION', 'OWNERSHIP', 'REGISTRATION', 'PAYMENT_RELIABILITY'] as const;
export const TALENT_CHECK_STATUS = ['REQUESTED', 'VERIFIED', 'REJECTED', 'REVOKED'] as const;
export type TalentCheckType = (typeof TALENT_PRO_CHECKS)[number] | (typeof TALENT_EMPLOYER_CHECKS)[number];
export type TalentCheckStatus = (typeof TALENT_CHECK_STATUS)[number];
export const TALENT_CHECK_LABEL: Record<TalentCheckType, [string, string]> = {
  IDENTITY: ['Identity checked', 'पहचान जाँची गई'], EMPLOYMENT: ['Past work checked', 'पिछला काम जाँचा गया'], REFERENCE: ['Reference checked', 'रेफरेंस जाँचा गया'],
  CERTIFICATE: ['Certificate checked', 'प्रमाणपत्र जाँचा गया'], SKILL: ['Skill tested', 'कौशल जाँचा गया'], CONTACT: ['Contact checked', 'संपर्क जाँचा गया'], LOCATION: ['Address checked', 'पता जाँचा गया'],
  OWNERSHIP: ['Authority to hire checked', 'भर्ती का अधिकार जाँचा गया'], REGISTRATION: ['Business registration checked', 'व्यवसाय पंजीकरण जाँचा गया'], PAYMENT_RELIABILITY: ['Pays on time (checked)', 'समय पर भुगतान (जाँचा गया)'],
};
export const TALENT_STAFF_ROLES_ALL = ['RECRUITMENT_ADMIN', 'RECRUITER', 'VERIFICATION_OFFICER', 'SUPPORT', 'FINANCE'] as const;
export type TalentStaffRoleAll = (typeof TALENT_STAFF_ROLES_ALL)[number];

export const TALENT_EMPLOYER_CRITERIA = ['skills', 'punctuality', 'communication', 'conduct', 'reliability'] as const;
export const TALENT_PRO_CRITERIA = ['environment', 'paymentReliability', 'descriptionAccuracy', 'conditions', 'communication'] as const;
/** Reviews stay hidden until both sides have written one, or until this many days after the work ended. */
export const TALENT_REVIEW_BLIND_DAYS = 14;
export const TALENT_REVIEW_WINDOW_DAYS = 30;
/** Averages are shown only from this many published reviews, so one review never defines a person. */
export const TALENT_MIN_RATINGS = 3;
/** Market figures need at least this many data points. */
export const TALENT_MIN_SAMPLE = 5;

// ---------- Schemas ----------
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const stars = z.number().int().min(1).max(5);
const phone = z.string().trim().transform((v) => v.replace(/[\s-]/g, '')).pipe(z.string().regex(/^(\+91)?[6-9]\d{9}$/, 'Enter an Indian mobile number.')).transform((v) => (v.startsWith('+91') ? v : `+91${v}`));

export const talentCheckRequestSchema = z.object({
  type: z.enum([...TALENT_PRO_CHECKS, ...TALENT_EMPLOYER_CHECKS]), skill: opt(60), fileId: z.string().uuid().optional().nullable(), note: text(800, 5),
});
export const talentCheckDecisionSchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED', 'REVOKED']), reason: text(800, 5), expiresInDays: z.number().int().min(30).max(1095).optional().nullable(),
});
export const talentReviewSchema = z.object({
  engagement: z.enum(['HIRE', 'SHIFT']), engagementId: z.string().uuid(), ratings: z.record(z.string(), stars), comment: opt(1000),
});
export const talentReviewResponseSchema = z.object({ response: text(600, 2) });
export const talentModerateSchema = z.object({ status: z.enum(['PUBLISHED', 'HIDDEN']), reason: text(600, 5) });
export const talentAppealSchema = z.object({ subjectType: z.enum(['REVIEW', 'RESTRICTION', 'VERIFICATION']), subjectId: z.string().uuid(), reason: text(1200, 10) });
export const talentAppealDecisionSchema = z.object({ upheld: z.boolean(), note: text(1000, 5) });

export const talentFieldSubmissionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('PROFESSIONAL'), phone, fullName: text(100, 2), city: text(80, 2), category: z.enum(TALENT_PROFESSION_SLUGS),
    experienceMonths: z.number().int().min(0).max(720).default(0), skills: z.array(text(60)).max(20).default([]), note: opt(600), leadId: z.string().uuid().optional().nullable(),
  }),
  z.object({
    kind: z.literal('EMPLOYER'), phone, displayName: text(120, 2), contactName: text(100, 2), city: text(80, 2), addressLine: text(240, 5),
    type: z.enum(['SALON', 'CHAIN', 'SPA', 'BEAUTY_STUDIO', 'MAKEUP_STUDIO', 'ACADEMY', 'BRIDAL', 'OTHER']),
    need: opt(1000), note: opt(600), leadId: z.string().uuid().optional().nullable(),
  }),
]);
export type TalentFieldSubmissionInput = z.infer<typeof talentFieldSubmissionSchema>;
export const talentFieldConfirmSchema = z.object({ consent: z.literal(true, { errorMap: () => ({ message: 'Please confirm the details and give consent.' }) }) });

export const talentFeeConfigSchema = z.object({
  enabled: z.boolean(), freePostsPerMonth: z.number().int().min(0).max(1000), postValidityDays: z.number().int().min(7).max(180),
  featuredPaise: z.number().int().min(0).max(10_000_000), featuredDays: z.number().int().min(1).max(90),
  placementPaise: z.number().int().min(0).max(10_000_000), assistedPaise: z.number().int().min(0).max(10_000_000),
  subscriptionPaise: z.number().int().min(0).max(10_000_000), subscriptionPosts: z.number().int().min(0).max(1000),
  shiftFeeMode: z.enum(['FIXED', 'PERCENT']), shiftFeePaise: z.number().int().min(0).max(10_000_000), shiftFeeBps: z.number().int().min(0).max(3000),
  gstNote: opt(300),
});
export type TalentFeeConfig = z.infer<typeof talentFeeConfigSchema>;
/** Editable example amounts. Nothing is charged while `enabled` is false or the monetization flag is off. */
export const TALENT_FEE_DEFAULTS: TalentFeeConfig = {
  enabled: false, freePostsPerMonth: 3, postValidityDays: 30, featuredPaise: 19_900, featuredDays: 7, placementPaise: 99_900, assistedPaise: 199_900,
  subscriptionPaise: 29_900, subscriptionPosts: 20, shiftFeeMode: 'FIXED', shiftFeePaise: 9_900, shiftFeeBps: 500, gstNote: null,
};
export const talentInvoiceLineSchema = z.object({ description: text(200, 2), amountPaise: z.number().int().min(0).max(100_000_000) });
export const talentManualInvoiceSchema = z.object({ employerId: z.string().uuid(), lines: z.array(talentInvoiceLineSchema).min(1).max(20), dueInDays: z.number().int().min(0).max(90).default(15), note: opt(500) });
export const talentInvoiceAdjustSchema = z.object({ discountPaise: z.number().int().min(0).max(100_000_000), waive: z.boolean().default(false), reason: text(500, 5) });
export const talentInvoicePaymentSchema = z.object({ amountPaise: z.number().int().min(1).max(100_000_000), method: z.enum(['CASH', 'UPI_DIRECT', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']), reference: opt(80), receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export const talentBulkSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(50), status: z.string().max(30), note: text(1000, 5) });
export const talentRangeSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

// ---------- DTOs ----------
export interface TalentCheckDto { id: string; subject: 'PROFESSIONAL' | 'EMPLOYER'; subjectId: string; subjectName: string; type: TalentCheckType; skill: string | null; status: TalentCheckStatus; note: string | null; hasFile: boolean; reason: string | null; verifiedAt: string | null; expiresAt: string | null; createdAt: string; active: boolean }
export interface TalentReviewDto { id: string; engagement: 'HIRE' | 'SHIFT'; engagementId: string; authorParty: 'EMPLOYER' | 'PROFESSIONAL'; aboutName: string; ratings: Record<string, number>; overall: number; comment: string | null; status: string; publishAt: string | null; response: string | null; createdAt: string; mine: boolean }
export interface TalentRatingSummary { average: number | null; count: number; criteria: Record<string, number> }
export interface TalentReviewable { engagement: 'HIRE' | 'SHIFT'; engagementId: string; title: string; otherName: string; endedAt: string; reviewed: boolean }
export interface TalentFieldSubmissionDto { id: string; kind: 'PROFESSIONAL' | 'EMPLOYER'; name: string; phoneMasked: string; city: string; status: string; duplicateReason: string | null; createdAt: string; expiresAt: string; resultVerified: boolean; resultPlaced: boolean }
export interface TalentFieldInvite { id: string; kind: 'PROFESSIONAL' | 'EMPLOYER'; executiveName: string; payload: Record<string, unknown>; createdAt: string }
export interface TalentInvoiceDto { id: string; number: string; employerId: string; employerName: string; source: string; lines: { description: string; amountPaise: number }[]; subtotalPaise: number; discountPaise: number; totalPaise: number; paidPaise: number; balancePaise: number; status: string; waived: boolean; reason: string | null; issuedAt: string | null; dueAt: string | null; createdAt: string; payments: { id: string; amountPaise: number; method: string; reference: string | null; receivedOn: string }[] }
export interface TalentAnalytics {
  range: { from: string; to: string }; counts: Record<string, number>; rates: Record<string, number | null>; medianDaysToHire: number | null;
  wages: { profession: string; city: string; payPeriod: string; medianPaise: number; samples: number }[]; feesCollectedPaise: number; minSample: number;
}

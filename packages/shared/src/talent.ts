import { z } from 'zod';

/*
 * FastQue Talent (docs/talent/). Shapes and pure rules shared by backend and web. The backend
 * re-checks every rule. Money is integer paise. Nothing here performs I/O.
 */
export const TalentErrorCode = {
  DISABLED: 'TALENT_DISABLED',
  NOT_FOUND: 'TALENT_NOT_FOUND',
  FORBIDDEN: 'TALENT_FORBIDDEN',
  INVALID_STATE: 'TALENT_INVALID_STATE',
  VALIDATION: 'TALENT_VALIDATION_FAILED',
  DUPLICATE: 'TALENT_DUPLICATE',
  PROFILE_REQUIRED: 'TALENT_PROFILE_REQUIRED',
  EMPLOYER_NOT_APPROVED: 'TALENT_EMPLOYER_NOT_APPROVED',
  AD_BLOCKED: 'TALENT_AD_BLOCKED',
  CURRENT_EMPLOYER: 'TALENT_CURRENT_EMPLOYER',
  FILE_INVALID: 'TALENT_FILE_INVALID',
} as const;
export type TalentErrorCode = (typeof TalentErrorCode)[keyof typeof TalentErrorCode];

export interface TalentFlags {
  talent: boolean;
  jobSearch: boolean;
  employerHiring: boolean;
  instantHiring: boolean;
  aiMatching: boolean;
  publicProfiles: boolean;
  monetization: boolean;
}
/** Every sub-flag also needs the master flag; anything not exactly "true" is off. */
export function talentFlagsFrom(env: Record<string, string | undefined>): TalentFlags {
  const on = (k: string) => env[k] === 'true';
  const talent = on('FASTQUE_TALENT_ENABLED');
  return {
    talent,
    jobSearch: talent && on('TALENT_JOB_SEARCH_ENABLED'),
    employerHiring: talent && on('TALENT_EMPLOYER_HIRING_ENABLED'),
    instantHiring: talent && on('TALENT_INSTANT_HIRING_ENABLED'),
    aiMatching: talent && on('TALENT_AI_MATCHING_ENABLED'),
    publicProfiles: talent && on('TALENT_PUBLIC_PROFILES_ENABLED'),
    monetization: talent && on('TALENT_RECRUITMENT_MONETIZATION_ENABLED'),
  };
}

// ---------- Catalogues ----------
export const TALENT_PROFESSIONS = [
  ['barber', 'Barber', 'नाई / बार्बर'],
  ['mens-hairstylist', "Men's hairstylist", 'पुरुष हेयरस्टाइलिस्ट'],
  ['womens-hairstylist', "Women's hairstylist", 'महिला हेयरस्टाइलिस्ट'],
  ['unisex-hairstylist', 'Unisex hairstylist', 'यूनिसेक्स हेयरस्टाइलिस्ट'],
  ['beautician', 'Beautician', 'ब्यूटीशियन'],
  ['makeup-artist', 'Makeup artist', 'मेकअप आर्टिस्ट'],
  ['bridal-makeup-artist', 'Bridal makeup artist', 'ब्राइडल मेकअप आर्टिस्ट'],
  ['nail-technician', 'Nail technician', 'नेल टेक्नीशियन'],
  ['hair-colour-specialist', 'Hair colour specialist', 'हेयर कलर विशेषज्ञ'],
  ['hair-treatment-specialist', 'Hair treatment specialist', 'हेयर ट्रीटमेंट विशेषज्ञ'],
  ['spa-therapist', 'Spa therapist', 'स्पा थेरेपिस्ट'],
  ['massage-therapist', 'Massage therapist', 'मसाज थेरेपिस्ट'],
  ['skin-care-specialist', 'Skin care specialist', 'स्किन केयर विशेषज्ञ'],
  ['salon-manager', 'Salon manager', 'सैलून मैनेजर'],
  ['receptionist', 'Receptionist', 'रिसेप्शनिस्ट'],
  ['assistant', 'Salon assistant', 'सैलून सहायक'],
  ['trainer', 'Trainer', 'ट्रेनर'],
  ['apprentice', 'Apprentice', 'अप्रेंटिस'],
  ['freelancer', 'Freelancer', 'फ्रीलांसर'],
] as const;
export const TALENT_PROFESSION_SLUGS = TALENT_PROFESSIONS.map((p) => p[0]) as unknown as [string, ...string[]];
export function talentProfessionLabel(slug: string, hi = false): string {
  const p = TALENT_PROFESSIONS.find((x) => x[0] === slug);
  return p ? (hi ? p[2] : p[1]) : slug;
}
export const TALENT_AVAILABILITY = ['PERMANENT', 'PART_TIME', 'DAILY', 'HOURLY', 'WEEKEND', 'FREELANCE', 'EMERGENCY', 'NOT_LOOKING'] as const;
export const TALENT_JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'PERMANENT', 'CONTRACT', 'APPRENTICESHIP', 'INTERNSHIP', 'FREELANCE', 'SEASONAL'] as const;
export const TALENT_VISIBILITY = ['PRIVATE', 'EMPLOYERS', 'PUBLIC'] as const;
export const TALENT_EMPLOYMENT_STATUS = ['EMPLOYED', 'UNEMPLOYED', 'SELF_EMPLOYED', 'STUDENT'] as const;
export const TALENT_EMPLOYER_TYPES = ['SALON', 'CHAIN', 'SPA', 'BEAUTY_STUDIO', 'MAKEUP_STUDIO', 'ACADEMY', 'BRIDAL', 'OTHER'] as const;
export const TALENT_EMPLOYER_STATUS = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export const TALENT_VACANCY_STATUS = ['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'CLOSED', 'EXPIRED', 'REJECTED'] as const;
export const TALENT_STAGES = [
  'APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT', 'OFFER_MADE',
  'OFFER_ACCEPTED', 'JOINED', 'PLACEMENT_CONFIRMED', 'REJECTED', 'WITHDRAWN', 'NO_SHOW', 'OFFER_DECLINED', 'JOINING_CANCELLED', 'POSITION_CLOSED',
] as const;
export const TALENT_FILE_KINDS = ['PHOTO', 'WORK', 'BEFORE_AFTER', 'VIDEO', 'CERTIFICATE'] as const;
export const TALENT_REPORT_REASONS = ['FAKE_EMPLOYER', 'FAKE_JOB', 'IMPERSONATION', 'NON_PAYMENT', 'UNSAFE_WORK', 'HARASSMENT', 'MISLEADING_PAY', 'DISCRIMINATION', 'UNAUTHORIZED_PROFILE', 'OTHER'] as const;
export type TalentAvailability = (typeof TALENT_AVAILABILITY)[number];
export type TalentJobType = (typeof TALENT_JOB_TYPES)[number];
export type TalentVisibility = (typeof TALENT_VISIBILITY)[number];
export type TalentEmployerStatus = (typeof TALENT_EMPLOYER_STATUS)[number];
export type TalentVacancyStatus = (typeof TALENT_VACANCY_STATUS)[number];
export type TalentStage = (typeof TALENT_STAGES)[number];
export type TalentFileKind = (typeof TALENT_FILE_KINDS)[number];

export const TALENT_LIMITS = { imageBytes: 8 * 1024 * 1024, videoBytes: 25 * 1024 * 1024, pdfBytes: 5 * 1024 * 1024, files: 40, pageSize: 20, openApplications: 100 } as const;

// ---------- State machines ----------
export const TALENT_VACANCY_NEXT: Record<TalentVacancyStatus, TalentVacancyStatus[]> = {
  DRAFT: ['ACTIVE', 'PENDING_REVIEW', 'CLOSED'],
  PENDING_REVIEW: ['ACTIVE', 'REJECTED', 'CLOSED'],
  ACTIVE: ['PAUSED', 'CLOSED', 'EXPIRED', 'PENDING_REVIEW', 'REJECTED'],
  PAUSED: ['ACTIVE', 'PENDING_REVIEW', 'CLOSED', 'REJECTED'],
  CLOSED: ['ACTIVE', 'PENDING_REVIEW'],
  EXPIRED: ['ACTIVE', 'PENDING_REVIEW', 'CLOSED'],
  REJECTED: ['PENDING_REVIEW'],
};
/** Phase 1 employer moves only. Interview, offer and joining stages arrive with the Phase 2 ATS. */
export const TALENT_EMPLOYER_STAGE_NEXT: Partial<Record<TalentStage, TalentStage[]>> = {
  APPLIED: ['UNDER_REVIEW', 'SHORTLISTED', 'REJECTED'],
  UNDER_REVIEW: ['SHORTLISTED', 'REJECTED'],
  SHORTLISTED: ['UNDER_REVIEW', 'REJECTED'],
  REJECTED: ['UNDER_REVIEW'],
};
export const TALENT_WITHDRAWABLE: TalentStage[] = ['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT', 'OFFER_MADE'];

// ---------- Advertisement screening ----------
export interface TalentAdFlag { code: string; severity: 'BLOCK' | 'REVIEW'; label: string }
const RULES: { code: string; severity: 'BLOCK' | 'REVIEW'; label: string; re: RegExp }[] = [
  { code: 'ASKS_MONEY', severity: 'BLOCK', label: 'Asks the candidate to pay a fee, deposit or send money', re: /\b(registration|joining|training|security|processing|refundable)\s+(fee|fees|deposit|charge|charges|amount)\b(?!\s*(?:not required|is not required|free))|\b(pay|deposit|transfer|send)\s+(?:rs\.?|inr|₹)\s*\d/i },
  { code: 'GENDER_RELIGION_CASTE', severity: 'BLOCK', label: 'Restricts the job by gender, religion, caste, marital status or appearance', re: /\b(only|must be|no|strictly)\s+(male|female|men|women|boys|girls|hindus?|muslims?|christians?|sikhs?|brahmins?|unmarried|married|fair[- ]skinned|good[- ]looking)\b|\b(males?|females?|boys|girls|hindus?|muslims?|unmarried)\s+only\b|(केवल|सिर्फ)\s*(पुरुष|महिला|लड़की|लड़के|हिंदू|मुस्लिम)/i },
  { code: 'SEXUAL', severity: 'BLOCK', label: 'Contains language unsuitable for a lawful salon job', re: /\b(escort|happy ending|body[- ]to[- ]body|adult service|full service massage)\b/i },
  { code: 'MINOR', severity: 'BLOCK', label: 'Invites people under 18', re: /\b(below|under)\s*18\b|\b(1[0-7])\s*(years?|yrs?)\s*(old)?\s*(and above|\+|onwards)/i },
  { code: 'IDENTITY_DOCS', severity: 'BLOCK', label: 'Asks for OTP, bank password or Aadhaar/PAN copies in the advertisement', re: /\b(share|send|whatsapp)\b.{0,40}\b(otp|aadhaar|aadhar|pan card|atm pin|password)\b/i },
  { code: 'AGE_LIMIT', severity: 'REVIEW', label: 'Mentions an age limit', re: /\bage\s*(limit|below|under|between|group)\b|\bage\s*[:-]?\s*\d{2}/i },
  { code: 'CONTACT_IN_TEXT', severity: 'REVIEW', label: 'Puts contact details in the text (candidates apply inside FastQue)', re: /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|https?:\/\/|wa\.me|t\.me/i },
  { code: 'TOO_GOOD', severity: 'REVIEW', label: 'Promises unusually easy income', re: /\b(guaranteed income|earn daily|no work|double your|crypto|mlm|network marketing)\b/i },
];
export function screenTalentAd(text: string, pay?: { minPaise?: number | null; maxPaise?: number | null }): TalentAdFlag[] {
  const out: TalentAdFlag[] = RULES.filter((r) => r.re.test(text)).map(({ code, severity, label }) => ({ code, severity, label }));
  if ((pay?.maxPaise ?? pay?.minPaise ?? 0) > 50_000_000) out.push({ code: 'PAY_UNUSUAL', severity: 'REVIEW', label: 'Monthly pay above ₹5,00,000 needs a manual check' });
  return out;
}

// ---------- Schemas ----------
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const paise = z.number().int().min(0).max(1_000_000_000).optional().nullable();
const tags = (n: number, max = 60) => z.array(z.string().trim().min(1).max(max)).max(n).default([]);
const lat = z.number().min(-90).max(90).optional().nullable();
const lng = z.number().min(-180).max(180).optional().nullable();
const profession = z.enum(TALENT_PROFESSION_SLUGS);

export function isAdult(dob: string, now = new Date()): boolean {
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const limit = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  return d <= limit && d.getUTCFullYear() > 1925;
}

export const talentProfileSchema = z.object({
  fullName: text(100, 2),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => isAdult(v), 'You must be 18 or older.'),
  email: z.string().trim().email().max(160).optional().nullable().or(z.literal('')),
  city: text(80, 2),
  locality: opt(120),
  preferredLocations: tags(10),
  languages: tags(10, 40),
  category: profession,
  specializations: tags(20),
  experienceMonths: z.number().int().min(0).max(720),
  employmentStatus: z.enum(TALENT_EMPLOYMENT_STATUS),
  expectedSalaryPaise: paise,
  hourlyRatePaise: paise,
  dailyRatePaise: paise,
  jobTypes: z.array(z.enum(TALENT_JOB_TYPES)).max(8).default([]),
  availability: z.array(z.enum(TALENT_AVAILABILITY)).min(1).max(7)
    .refine((v) => !v.includes('NOT_LOOKING') || v.length === 1, '“Not looking” cannot be combined with other choices.'),
  noticeDays: z.number().int().min(0).max(180).default(0),
  relocate: z.boolean().default(false),
  needsAccommodation: z.boolean().default(false),
  workingHours: opt(120),
  bio: opt(1200),
  consent: z.literal(true, { errorMap: () => ({ message: 'Please accept the Talent terms to continue.' }) }),
});
export type TalentProfileInput = z.infer<typeof talentProfileSchema>;
export const talentAvailabilitySchema = z.object({ availability: talentProfileSchema.shape.availability });
export const talentPrivacySchema = z.object({
  visibility: z.enum(TALENT_VISIBILITY),
  showRates: z.boolean(),
  showHistory: z.boolean(),
  featuredOptIn: z.boolean(),
  visibleToCurrentEmployer: z.boolean(),
  /** Required when switching to PUBLIC: an explicit act, recorded as a consent. */
  publicConsent: z.boolean().optional(),
});
export type TalentPrivacyInput = z.infer<typeof talentPrivacySchema>;
export const talentSkillsSchema = z.object({ skills: z.array(text(60, 2)).max(30) });
export const talentHistorySchema = z.object({
  employerName: text(120, 2), title: text(100, 2), fromMonth: z.string().regex(/^\d{4}-\d{2}$/),
  toMonth: z.string().regex(/^\d{4}-\d{2}$/).optional().nullable(), description: opt(600), isPublic: z.boolean().default(false),
}).refine((v) => !v.toMonth || v.toMonth >= v.fromMonth, { message: 'End month must not be before the start month.', path: ['toMonth'] });
export const talentReferenceSchema = z.object({
  name: text(100, 2), relationship: text(80, 2), phone: z.string().trim().regex(/^\+?[0-9 -]{8,16}$/),
  consented: z.literal(true, { errorMap: () => ({ message: 'Ask this person for permission first.' }) }),
});
export const talentFileMetaSchema = z.object({
  kind: z.enum(TALENT_FILE_KINDS), caption: opt(200), skill: opt(60),
  isPublic: z.enum(['true', 'false']).default('false'), customerConsent: z.enum(['true', 'false']).default('false'),
});
export const talentFilePatchSchema = z.object({ caption: opt(200), skill: opt(60), isPublic: z.boolean(), customerConsent: z.boolean() });

export const talentEmployerSchema = z.object({
  type: z.enum(TALENT_EMPLOYER_TYPES), displayName: text(120, 2), legalName: opt(160), contactName: text(100, 2),
  contactPhone: z.string().trim().regex(/^\+?[0-9 -]{8,16}$/), contactEmail: z.string().trim().email().max(160).optional().nullable().or(z.literal('')),
  city: text(80, 2), locality: opt(120), addressLine: text(240, 5), about: opt(1200), registrationNumber: opt(60),
  authorized: z.literal(true, { errorMap: () => ({ message: 'Confirm that you may hire for this business.' }) }),
});
export type TalentEmployerInput = z.infer<typeof talentEmployerSchema>;

const vacancyBase = z.object({
  title: text(120, 4), profession, jobType: z.enum(TALENT_JOB_TYPES), city: text(80, 2), locality: opt(120), lat, lng,
  salaryMinPaise: z.number().int().min(100).max(1_000_000_000), salaryMaxPaise: paise,
  payPeriod: z.enum(['MONTH', 'DAY', 'HOUR']).default('MONTH'),
  commissionText: opt(200), incentiveText: opt(200), experienceMinMonths: z.number().int().min(0).max(600).default(0),
  skills: tags(20), description: text(4000, 30), responsibilities: opt(3000), workingHours: text(120, 2), workingDays: text(120, 2),
  weeklyLeave: opt(120), accommodation: z.boolean().default(false), food: z.boolean().default(false), transport: z.boolean().default(false),
  openings: z.number().int().min(1).max(100).default(1), joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  immediateJoining: z.boolean().default(false), urgent: z.boolean().default(false), relocationOk: z.boolean().default(false),
  applyBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const talentVacancySchema = vacancyBase
  .refine((v) => !v.salaryMaxPaise || v.salaryMaxPaise >= v.salaryMinPaise, { message: 'Maximum pay must not be below minimum pay.', path: ['salaryMaxPaise'] });
export type TalentVacancyInput = z.infer<typeof talentVacancySchema>;

const qBool = z.enum(['true', 'false']).optional();
const qNum = z.coerce.number().optional();
export const talentJobSearchSchema = z.object({
  q: z.string().trim().max(80).optional(), profession: z.string().max(60).optional(), city: z.string().trim().max(80).optional(), skill: z.string().trim().max(60).optional(),
  jobType: z.enum(TALENT_JOB_TYPES).optional(), minPaise: qNum, maxExperienceMonths: qNum,
  accommodation: qBool, food: qBool, immediate: qBool, verified: qBool, relocation: qBool, urgent: qBool, hours: z.string().trim().max(40).optional(),
  postedDays: z.coerce.number().int().min(1).max(90).optional(), lat: qNum, lng: qNum, km: z.coerce.number().min(1).max(200).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type TalentJobSearch = z.infer<typeof talentJobSearchSchema>;
export const talentProSearchSchema = z.object({
  q: z.string().trim().max(80).optional(), profession: z.string().max(60).optional(), city: z.string().trim().max(80).optional(),
  skill: z.string().trim().max(60).optional(), availability: z.enum(TALENT_AVAILABILITY).optional(), minExperienceMonths: qNum,
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type TalentProSearch = z.infer<typeof talentProSearchSchema>;
export const talentApplySchema = z.object({ note: opt(800), sharePhone: z.boolean().default(false), confirmCurrentEmployer: z.boolean().default(false) });
export const talentStageSchema = z.object({ stage: z.enum(TALENT_STAGES), reason: opt(500) });
export const talentReportSchema = z.object({ targetType: z.enum(['VACANCY', 'EMPLOYER', 'PROFESSIONAL']), targetId: z.string().uuid(), reason: z.enum(TALENT_REPORT_REASONS), details: opt(1000) });

// ---------- DTOs ----------
export interface TalentPage<T> { items: T[]; total: number; page: number; pageSize: number }
export interface TalentEmployerCard { id: string; displayName: string; type: string; city: string; verified: boolean; salonId: string | null }
export interface TalentEmployerDto extends TalentEmployerCard {
  legalName: string | null; contactName: string; contactPhone: string; contactEmail: string | null; locality: string | null; addressLine: string;
  about: string | null; registrationNumber: string | null; status: TalentEmployerStatus; reviewNote: string | null; role: string;
}
export interface TalentVacancyCard {
  id: string; title: string; profession: string; jobType: TalentJobType; city: string; locality: string | null; salaryMinPaise: number; salaryMaxPaise: number | null;
  payPeriod: string; commissionText: string | null; accommodation: boolean; food: boolean; immediateJoining: boolean; urgent: boolean; experienceMinMonths: number;
  openings: number; postedAt: string | null; applyBy: string; status: TalentVacancyStatus; employer: TalentEmployerCard; distanceKm: number | null;
}
export interface TalentVacancyDto extends TalentVacancyCard {
  incentiveText: string | null; skills: string[]; description: string; responsibilities: string | null; workingHours: string; workingDays: string; weeklyLeave: string | null;
  transport: boolean; joiningDate: string | null; relocationOk: boolean; lat: number | null; lng: number | null;
}
export interface TalentEmployerVacancy extends TalentVacancyDto { applications: number; shortlisted: number; flags: TalentAdFlag[]; reviewNote: string | null }
export interface TalentFileDto { id: string; kind: TalentFileKind; mimeType: string; caption: string | null; skill: string | null; isPublic: boolean; customerConsent: boolean; path: string }
export interface TalentHistoryDto { id: string; employerName: string; title: string; fromMonth: string; toMonth: string | null; description: string | null; isPublic: boolean }
export interface TalentProfileDto {
  id: string; slug: string; fullName: string; dateOfBirth: string; phone: string | null; phoneVerified: boolean; email: string | null; city: string; locality: string | null;
  preferredLocations: string[]; languages: string[]; category: string; specializations: string[]; experienceMonths: number; employmentStatus: string;
  expectedSalaryPaise: number | null; hourlyRatePaise: number | null; dailyRatePaise: number | null; jobTypes: TalentJobType[]; availability: TalentAvailability[];
  availabilityUpdatedAt: string; noticeDays: number; relocate: boolean; needsAccommodation: boolean; workingHours: string | null; bio: string | null;
  visibility: TalentVisibility; showRates: boolean; showHistory: boolean; featuredOptIn: boolean; visibleToCurrentEmployer: boolean; status: string;
  skills: { name: string; verified: boolean }[]; files: TalentFileDto[]; history: TalentHistoryDto[];
  references: { id: string; name: string; relationship: string; phone: string }[]; blocks: { employerId: string; name: string }[]; completion: number;
}
/** What others may see. No phone, email, date of birth, address, references or certificate files. */
export interface TalentPublicProfile {
  id: string; slug: string; fullName: string; city: string; category: string; specializations: string[]; experienceMonths: number; languages: string[];
  availability: TalentAvailability[]; bio: string | null; phoneVerified: boolean; skills: { name: string; verified: boolean }[]; certificates: string[];
  expectedSalaryPaise: number | null; hourlyRatePaise: number | null; dailyRatePaise: number | null; history: TalentHistoryDto[]; files: TalentFileDto[]; photoPath: string | null;
}
export interface TalentApplicationDto {
  id: string; stage: TalentStage; note: string | null; createdAt: string; updatedAt: string; interviewRequestedAt: string | null; vacancy: TalentVacancyCard;
  history: { stage: string; at: string }[];
}
export interface TalentCandidateDto {
  id: string; stage: TalentStage; note: string | null; createdAt: string; interviewRequestedAt: string | null; vacancyId: string; vacancyTitle: string;
  phone: string | null; professional: TalentPublicProfile;
}
export interface TalentLandingDto {
  flags: TalentFlags; recent: TalentVacancyCard[]; urgent: TalentVacancyCard[]; featuredProfessionals: TalentPublicProfile[];
  professions: { slug: string; count: number }[]; cities: { name: string; count: number }[]; openJobs: number;
}

export function talentCompletion(p: Pick<TalentProfileDto, 'bio' | 'skills' | 'files' | 'history' | 'languages' | 'specializations' | 'expectedSalaryPaise' | 'hourlyRatePaise' | 'dailyRatePaise'>): number {
  const checks = [true, !!p.bio, p.skills.length > 0, p.files.some((f) => f.kind === 'PHOTO'), p.files.some((f) => f.kind !== 'PHOTO'), p.history.length > 0, p.languages.length > 0, p.specializations.length > 0, !!(p.expectedSalaryPaise || p.hourlyRatePaise || p.dailyRatePaise)];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

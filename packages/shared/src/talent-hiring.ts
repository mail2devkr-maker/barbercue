import { z } from 'zod';
import { TALENT_PROFESSION_SLUGS, type TalentPublicProfile, type TalentStage, type TalentVacancyCard } from './talent';

/* FastQue Talent Phase 2: hiring pipeline, interviews, offers, joining and managed recruitment. */

export const TALENT_PIPELINE: TalentStage[] = ['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT', 'OFFER_MADE', 'OFFER_ACCEPTED', 'JOINED', 'PLACEMENT_CONFIRMED'];
export const TALENT_OUTCOMES: TalentStage[] = ['REJECTED', 'WITHDRAWN', 'NO_SHOW', 'OFFER_DECLINED', 'JOINING_CANCELLED', 'POSITION_CLOSED'];
/** Still being considered, nothing promised yet. Closing a job or leaving Talent ends these. */
export const TALENT_OPEN_STAGES: TalentStage[] = ['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT'];
/** A new interview, assessment or offer may start from these. */
export const TALENT_ACTIVE_STAGES: TalentStage[] = TALENT_OPEN_STAGES;

/**
 * Moves an employer may make by hand. Everything else is a consequence of a real event: an interview,
 * an offer, or the candidate's own confirmation. OFFER_ACCEPTED, JOINED and PLACEMENT_CONFIRMED are
 * deliberately unreachable here.
 */
export const TALENT_EMPLOYER_STAGE_NEXT: Partial<Record<TalentStage, TalentStage[]>> = {
  APPLIED: ['UNDER_REVIEW', 'SHORTLISTED', 'REJECTED'],
  UNDER_REVIEW: ['SHORTLISTED', 'REJECTED'],
  SHORTLISTED: ['UNDER_REVIEW', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['REJECTED'],
  INTERVIEW_COMPLETED: ['SHORTLISTED', 'REJECTED'],
  SKILL_ASSESSMENT: ['SHORTLISTED', 'REJECTED'],
  NO_SHOW: ['UNDER_REVIEW', 'REJECTED'],
  OFFER_DECLINED: ['SHORTLISTED'],
  REJECTED: ['UNDER_REVIEW'],
};

export const TALENT_INTERVIEW_MODES = ['IN_PERSON', 'PHONE', 'VIDEO'] as const;
export const TALENT_INTERVIEW_STATUS = ['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'DISPUTED'] as const;
export const TALENT_INTERVIEW_REPLY = ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'DECLINED'] as const;
export const TALENT_RESULTS = ['PASS', 'HOLD', 'FAIL'] as const;
export const TALENT_OFFER_STATUS = ['SENT', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'] as const;
export const TALENT_PLACEMENT_STATUS = ['AWAITING_JOINING', 'JOINED', 'CONFIRMED', 'CANCELLED', 'REPLACEMENT_REQUESTED', 'REPLACED'] as const;
export const TALENT_REQUEST_STATUS = ['SUBMITTED', 'ACCEPTED', 'SOURCING', 'SCREENING', 'INTERVIEWING', 'OFFER', 'JOINING', 'FULFILLED', 'REPLACEMENT', 'ON_HOLD', 'CANCELLED'] as const;
export const TALENT_REPLACEMENT_DAYS = [0, 7, 15, 30, 45] as const;
export const TALENT_REPLACEMENT_COST = ['FREE', 'DISCOUNTED', 'CHARGEABLE'] as const;
export const TALENT_STAFF_ROLES = ['RECRUITMENT_ADMIN', 'RECRUITER', 'VERIFICATION_OFFICER', 'SUPPORT', 'FINANCE'] as const;
export type TalentInterviewStatus = (typeof TALENT_INTERVIEW_STATUS)[number];
export type TalentInterviewReply = (typeof TALENT_INTERVIEW_REPLY)[number];
export type TalentOfferStatus = (typeof TALENT_OFFER_STATUS)[number];
export type TalentPlacementStatus = (typeof TALENT_PLACEMENT_STATUS)[number];
export type TalentRequestStatus = (typeof TALENT_REQUEST_STATUS)[number];
export type TalentStaffRole = (typeof TALENT_STAFF_ROLES)[number];

export const TALENT_REQUEST_NEXT: Record<TalentRequestStatus, TalentRequestStatus[]> = {
  SUBMITTED: ['ACCEPTED', 'ON_HOLD', 'CANCELLED'],
  ACCEPTED: ['SOURCING', 'ON_HOLD', 'CANCELLED'],
  SOURCING: ['SCREENING', 'INTERVIEWING', 'ON_HOLD', 'CANCELLED'],
  SCREENING: ['SOURCING', 'INTERVIEWING', 'ON_HOLD', 'CANCELLED'],
  INTERVIEWING: ['SOURCING', 'OFFER', 'ON_HOLD', 'CANCELLED'],
  OFFER: ['INTERVIEWING', 'SOURCING', 'JOINING', 'ON_HOLD', 'CANCELLED'],
  JOINING: ['SOURCING', 'OFFER', 'FULFILLED', 'ON_HOLD', 'CANCELLED'],
  FULFILLED: ['REPLACEMENT'],
  REPLACEMENT: ['SOURCING', 'FULFILLED', 'CANCELLED'],
  ON_HOLD: ['ACCEPTED', 'SOURCING', 'CANCELLED'],
  CANCELLED: [],
};

// ---------- Schemas ----------
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, 'Choose a real date.');
const instant = z.string().datetime({ offset: true });
export const talentNoteSchema = z.object({ body: text(2000) });
export const talentInterviewSchema = z.object({
  startsAt: instant, durationMinutes: z.number().int().min(10).max(480).default(30), mode: z.enum(TALENT_INTERVIEW_MODES),
  location: text(300, 3), message: opt(600),
});
export type TalentInterviewInput = z.infer<typeof talentInterviewSchema>;
export const talentInterviewReplySchema = z.object({ reply: z.enum(['CONFIRMED', 'RESCHEDULE_REQUESTED', 'DECLINED']), note: opt(400) });
export const talentInterviewCloseSchema = z.object({
  outcome: z.enum(['COMPLETED', 'NO_SHOW', 'CANCELLED']), result: z.enum(TALENT_RESULTS).optional().nullable(), note: opt(1000), reason: opt(300),
}).refine((v) => v.outcome !== 'COMPLETED' || !!v.result, { message: 'Choose a result.', path: ['result'] })
  .refine((v) => v.outcome === 'COMPLETED' || !!v.reason?.trim(), { message: 'Give the reason. The candidate will see it.', path: ['reason'] });
export const talentContestSchema = z.object({ reason: text(600, 5) });
export const talentAssessmentSchema = z.object({ title: text(120, 3), scheduledAt: instant.optional().nullable(), instructions: opt(1000) });
export const talentAssessmentResultSchema = z.object({
  scores: z.array(z.object({ skill: text(60), score: z.number().int().min(1).max(5) })).min(1).max(12), result: z.enum(TALENT_RESULTS), note: opt(1000),
});
export const talentOfferSchema = z.object({
  salaryPaise: z.number().int().min(100).max(1_000_000_000), payPeriod: z.enum(['MONTH', 'DAY', 'HOUR']), commissionText: opt(200), terms: text(3000, 10),
  workingHours: text(120, 2), weeklyLeave: opt(120), joiningDate: day, replyBy: day,
}).refine((v) => v.replyBy <= v.joiningDate, { message: 'The reply date cannot be after the joining date.', path: ['replyBy'] });
export type TalentOfferInput = z.infer<typeof talentOfferSchema>;
export const talentReasonSchema = z.object({ reason: text(600, 3) });
export const talentOfferReplySchema = z.object({ accept: z.boolean(), reason: opt(600) });
export const talentJoinSchema = z.object({ startDate: day });
export const talentInviteSchema = z.object({ professionalId: z.string().uuid(), vacancyId: z.string().uuid(), message: opt(600) });
export const talentInviteReplySchema = z.object({ accept: z.boolean(), sharePhone: z.boolean().default(false), confirmCurrentEmployer: z.boolean().default(false) });
export const talentManagedRequestSchema = z.object({
  profession: z.enum(TALENT_PROFESSION_SLUGS), requirement: text(3000, 20), count: z.number().int().min(1).max(50), city: text(80, 2),
  salaryMinPaise: z.number().int().min(100).max(1_000_000_000), salaryMaxPaise: z.number().int().max(1_000_000_000).optional().nullable(), joiningDate: day.optional().nullable(), vacancyId: z.string().uuid().optional().nullable(),
}).refine((v) => !v.salaryMaxPaise || v.salaryMaxPaise >= v.salaryMinPaise, { message: 'Maximum pay must not be below minimum pay.', path: ['salaryMaxPaise'] });
export type TalentManagedRequestInput = z.infer<typeof talentManagedRequestSchema>;
export const talentManagedUpdateSchema = z.object({
  status: z.enum(TALENT_REQUEST_STATUS).optional(), recruiterUserId: z.string().uuid().optional().nullable(),
  feePaise: z.number().int().min(0).max(100_000_000).optional().nullable(),
  replacementDays: z.number().int().refine((v) => (TALENT_REPLACEMENT_DAYS as readonly number[]).includes(v), 'Use 0, 7, 15, 30 or 45 days.').optional(),
  replacementCost: z.enum(TALENT_REPLACEMENT_COST).optional(), followUpAt: instant.optional().nullable(), note: text(1000, 3),
});
export type TalentManagedUpdate = z.infer<typeof talentManagedUpdateSchema>;
export const talentStaffSchema = z.object({ email: z.string().trim().email(), role: z.enum(TALENT_STAFF_ROLES) });

// ---------- DTOs ----------
export interface TalentInterviewDto {
  id: string; applicationId: string; startsAt: string; durationMinutes: number; mode: string; location: string; message: string | null; status: TalentInterviewStatus;
  reply: TalentInterviewReply; replyNote: string | null; reason: string | null; attendedConfirmedAt: string | null;
  /** Employer side only; always null for candidates. */
  result: string | null; note: string | null; title: string; employerName: string; candidateName: string;
}
export interface TalentAssessmentDto { id: string; title: string; scheduledAt: string | null; instructions: string | null; status: string; scores: { skill: string; score: number }[]; result: string | null; note: string | null }
export interface TalentOfferDto {
  id: string; applicationId: string; salaryPaise: number; payPeriod: string; commissionText: string | null; terms: string; workingHours: string; weeklyLeave: string | null; joiningDate: string; replyBy: string;
  status: TalentOfferStatus; reason: string | null; createdAt: string; title: string; employerName: string; candidateName: string;
}
export interface TalentPlacementDto {
  id: string; applicationId: string; status: TalentPlacementStatus; plannedDate: string; employerStartDate: string | null; professionalStartDate: string | null; confirmedAt: string | null; replacementUntil: string | null;
  reason: string | null; title: string; employerName: string; candidateName: string; managed: boolean;
}
export interface TalentBoardCard { id: string; stage: TalentStage; vacancyId: string; vacancyTitle: string; updatedAt: string; interviewRequestedAt: string | null; nextInterviewAt: string | null; phone: string | null; note: string | null; professional: TalentPublicProfile }
export interface TalentApplicationDetail { card: TalentBoardCard; notes: { id: string; body: string; createdAt: string; mine: boolean }[]; interviews: TalentInterviewDto[]; assessments: TalentAssessmentDto[]; offers: TalentOfferDto[]; placement: TalentPlacementDto | null; history: { stage: string; at: string }[] }
export interface TalentMyHiring { interviews: TalentInterviewDto[]; assessments: (TalentAssessmentDto & { jobTitle: string })[]; offers: TalentOfferDto[]; placements: TalentPlacementDto[]; invitations: { id: string; message: string | null; createdAt: string; status: string; vacancy: TalentVacancyCard }[] }
export interface TalentManagedDto {
  id: string; employerId: string; employerName: string; profession: string; requirement: string; count: number; city: string; salaryMinPaise: number; salaryMaxPaise: number | null; joiningDate: string | null; vacancyId: string | null; vacancyTitle: string | null;
  status: TalentRequestStatus; recruiterUserId: string | null; recruiterName: string | null; feePaise: number | null; replacementDays: number; replacementCost: string; followUpAt: string | null; createdAt: string; filled: number;
  history: { action: string; from: string | null; to: string | null; at: string; note: string | null }[];
}

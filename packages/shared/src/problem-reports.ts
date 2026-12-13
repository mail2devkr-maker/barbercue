import { z } from "zod";
import { Role } from "./enums";

/**
 * "Report a problem": any signed-in person (customer, barber, owner, employee, admin) can report an
 * app problem with up to 3 screenshots. Reports from co-founders / the platform admin are
 * CO_FOUNDER priority and are fixed first; everyone else's are GENERAL and wait for the owner's
 * decision. Every report has a message thread between the reporter and FastQue.
 */
export const PROBLEM_REPORT_PATHS = {
  /** problem-reports — the reporter's own reports. */
  root: "problem-reports",
  mine: "mine",
  messages: "messages",
  images: "images",
  /** admin/problem-reports — the admin inbox. */
  adminRoot: "admin/problem-reports",
} as const;

/** Who may open the admin inbox and reply as FastQue. */
export const PROBLEM_REPORT_ADMIN_ROLES: readonly Role[] = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER];

export function canManageProblemReports(roles: readonly Role[]): boolean {
  return roles.some((r) => PROBLEM_REPORT_ADMIN_ROLES.includes(r));
}

/** A reporter holding any of these roles gets CO_FOUNDER priority. */
export const PROBLEM_REPORT_PRIORITY_ROLES: readonly Role[] = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER];

export const PROBLEM_REPORT_MAX_IMAGES = 3;
export const PROBLEM_REPORT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROBLEM_REPORT_DAILY_LIMIT = 10;

/** First reply in every new report's thread, sent automatically. English only (owner, 12 Dec 2026). */
export const PROBLEM_REPORT_AUTO_REPLY =
  "Thank you for reporting this. We will fix the issue and let you know here.";

export const PROBLEM_REPORT_PRIORITIES = ["CO_FOUNDER", "GENERAL"] as const;
export type ProblemReportPriority = (typeof PROBLEM_REPORT_PRIORITIES)[number];

export const PROBLEM_REPORT_STATUSES = [
  "NEW",
  "IN_REVIEW",
  "FIXED",
  "NOT_VALID",
  "WAITING_FOR_OWNER",
  "PLANNED",
  "CLOSED",
] as const;
export type ProblemReportStatus = (typeof PROBLEM_REPORT_STATUSES)[number];

export const PROBLEM_REPORT_STATUS_LABEL: Record<ProblemReportStatus, string> = {
  NEW: "New",
  IN_REVIEW: "Being checked",
  FIXED: "Fixed",
  NOT_VALID: "Not a problem",
  WAITING_FOR_OWNER: "Waiting for decision",
  PLANNED: "Planned",
  CLOSED: "Closed",
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const problemReportCreateSchema = z
  .object({
    description: z.string().trim().min(10, "Please describe the problem in a few words.").max(3000),
    pageUrl: optionalText(500),
    platform: optionalText(40),
    appVersion: optionalText(40),
  })
  .strict();
export type ProblemReportCreateInput = z.infer<typeof problemReportCreateSchema>;

export const problemReportMessageSchema = z
  .object({ body: z.string().trim().min(1).max(2000) })
  .strict();
export type ProblemReportMessageInput = z.infer<typeof problemReportMessageSchema>;

export const problemReportAdminUpdateSchema = z
  .object({
    status: z.enum(PROBLEM_REPORT_STATUSES).optional(),
    category: z.string().trim().max(40).nullable().optional(),
    internalNote: z.string().trim().max(4000).nullable().optional(),
    fixReference: z.string().trim().max(300).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });
export type ProblemReportAdminUpdateInput = z.infer<typeof problemReportAdminUpdateSchema>;

export const problemReportListQuerySchema = z
  .object({
    priority: z.enum(PROBLEM_REPORT_PRIORITIES).optional(),
    status: z.enum(PROBLEM_REPORT_STATUSES).optional(),
    cursor: z.string().uuid().optional(),
  })
  .strict();
export type ProblemReportListQuery = z.infer<typeof problemReportListQuerySchema>;

export interface ProblemReportMessageDto {
  id: string;
  /** REPORTER = the person who reported; FASTQUE = a reply from the FastQue team. */
  from: "REPORTER" | "FASTQUE";
  body: string;
  createdAt: string;
}

export interface ProblemReportImageDto {
  id: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ProblemReportDto {
  id: string;
  number: number;
  priority: ProblemReportPriority;
  status: ProblemReportStatus;
  category: string | null;
  description: string;
  pageUrl: string | null;
  platform: string | null;
  appVersion: string | null;
  images: ProblemReportImageDto[];
  messages: ProblemReportMessageDto[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

/** Admin view adds who reported it and the team's private note. */
export interface ProblemReportAdminDto extends ProblemReportDto {
  reporter: { id: string; label: string; roles: string[] };
  internalNote: string | null;
  fixReference: string | null;
}

export interface ProblemReportListDto<T> {
  items: T[];
  nextCursor: string | null;
}

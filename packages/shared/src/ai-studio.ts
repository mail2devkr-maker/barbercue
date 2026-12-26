import { z } from 'zod';
import { Role } from './enums';

/**
 * FastQue AI Studio ("AI Marketing Studio" in the owner app): a shop's photos and clips become a
 * finished reel or post. Editing is rule-based and runs on our own server with FFmpeg; no paid AI
 * service is called. docs/ai-studio/DESIGN.md explains the whole flow.
 */
export const AI_STUDIO_PATHS = {
  /** dashboard/salons/:salonId/ai-studio */
  root: 'ai-studio',
  projects: 'projects',
  media: 'media',
  chunk: 'chunk',
  complete: 'complete',
  renders: 'renders',
  cancel: 'cancel',
  duplicate: 'duplicate',
  captions: 'captions',
  shared: 'shared',
  brand: 'brand',
  logo: 'logo',
  /** Signed, expiring file links. Public route: the token is the permission. */
  files: 'ai-studio/files',
  /** admin/ai-studio */
  admin: 'admin/ai-studio',
  credits: 'credits',
} as const;

export const AI_STUDIO_ADMIN_ROLES: readonly Role[] = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER];

export const canUseAiStudioAdmin = (roles: readonly Role[]): boolean => roles.some((r) => AI_STUDIO_ADMIN_ROLES.includes(r));

export const AI_STUDIO_LIMITS = {
  maxMediaPerProject: 12,
  maxVideoBytes: 100 * 1024 * 1024,
  maxPhotoBytes: 20 * 1024 * 1024,
  maxProjectBytes: 300 * 1024 * 1024,
  /** Only the first two minutes of a long clip are used. */
  maxVideoSeconds: 120,
  chunkBytes: 1024 * 1024,
  /** Unfinished uploads and unused files of deleted projects are removed after this. */
  staleUploadHours: 48,
} as const;

export const AI_STUDIO_STYLES = ['TRENDING', 'CINEMATIC', 'LUXURY', 'ENERGETIC', 'MINIMAL', 'PROFESSIONAL', 'TRANSFORMATION', 'PROMOTIONAL'] as const;
export type AiStudioStyle = (typeof AI_STUDIO_STYLES)[number];
export const AI_STUDIO_DURATIONS = [10, 15, 30, 45, 60] as const;
export const AI_STUDIO_FORMATS = ['9:16', '4:5', '1:1'] as const;
export type AiStudioFormat = (typeof AI_STUDIO_FORMATS)[number];
export const AI_STUDIO_FORMAT_SIZE: Record<AiStudioFormat, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
};
export const AI_STUDIO_LANGUAGES = ['en', 'hi', 'hinglish'] as const;
export type AiStudioLanguage = (typeof AI_STUDIO_LANGUAGES)[number];

const line = (max: number) => z.string().trim().max(max);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const aiStudioSettingsSchema = z.object({
  kind: z.enum(['REEL', 'POST']).default('REEL'),
  /** null: FastQue picks one from the chosen style and the media. */
  templateId: z.string().max(40).nullable().default(null),
  style: z.enum(AI_STUDIO_STYLES).default('TRENDING'),
  /** null: as long as the media deserves. */
  durationSec: z.union([z.literal(10), z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).nullable().default(null),
  format: z.enum(AI_STUDIO_FORMATS).default('9:16'),
  quality: z.enum(['1080p', '720p']).default('1080p'),
  language: z.enum(AI_STUDIO_LANGUAGES).default('en'),
  serviceId: z.string().uuid().nullable().default(null),
  /** Empty: the template's own words. */
  title: line(60).default(''),
  subtitle: line(80).default(''),
  /** Shown exactly as the owner typed it. FastQue never makes up an offer. */
  offerText: line(60).default(''),
  cta: line(40).default(''),
  accentColor: hex.nullable().default(null),
  showLogo: z.boolean().default(true),
  showContact: z.boolean().default(true),
  showQr: z.boolean().default(true),
  showFastQue: z.boolean().default(true),
  /** AUTO, NONE, or a track id. */
  musicId: z.string().max(40).default('AUTO'),
  musicVolume: z.number().int().min(0).max(100).default(80),
  keepAudio: z.boolean().default(false),
  /** "Make another version" raises this: other clips, moves and music for the same choices. */
  variation: z.number().int().min(0).max(999).default(0),
});
export type AiStudioSettings = z.infer<typeof aiStudioSettingsSchema>;
export const defaultAiStudioSettings = (): AiStudioSettings => aiStudioSettingsSchema.parse({});

export const createAiStudioProjectSchema = z.object({ title: line(80).default(''), settings: aiStudioSettingsSchema.partial().default({}) });
export type CreateAiStudioProjectInput = z.infer<typeof createAiStudioProjectSchema>;
export const updateAiStudioProjectSchema = z
  .object({
    title: line(80),
    settings: aiStudioSettingsSchema,
    /** Every media id of the project, in the new order. */
    mediaOrder: z.array(z.string().uuid()).max(AI_STUDIO_LIMITS.maxMediaPerProject),
    caption: z.string().max(2200).nullable(),
    isFavorite: z.boolean(),
    plannedFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .partial();
export type UpdateAiStudioProjectInput = z.infer<typeof updateAiStudioProjectSchema>;

export const AI_STUDIO_MEDIA_ROLES = ['NONE', 'BEFORE', 'AFTER'] as const;
export type AiStudioMediaRole = (typeof AI_STUDIO_MEDIA_ROLES)[number];
export const createAiStudioMediaSchema = z.object({
  kind: z.enum(['PHOTO', 'VIDEO']),
  name: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(AI_STUDIO_LIMITS.maxVideoBytes),
  role: z.enum(AI_STUDIO_MEDIA_ROLES).default('NONE'),
});
export type CreateAiStudioMediaInput = z.infer<typeof createAiStudioMediaSchema>;
export const updateAiStudioMediaSchema = z
  .object({
    role: z.enum(AI_STUDIO_MEDIA_ROLES),
    /** Use it even when the quality check would leave it out. */
    pinned: z.boolean(),
    /** Where to centre the crop, 0 to 1. null: automatic. */
    focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable(),
  })
  .partial();
export type UpdateAiStudioMediaInput = z.infer<typeof updateAiStudioMediaSchema>;

export const createAiStudioRenderSchema = z.object({
  /** One per tap, so a repeated request never makes (or charges for) a second video. */
  requestKey: z.string().min(8).max(80),
  /** The owner confirms the people shown agreed to be in marketing content. */
  consent: z.literal(true),
});
export type CreateAiStudioRenderInput = z.infer<typeof createAiStudioRenderSchema>;

export const AI_STUDIO_CAPTION_GOALS = ['SHOWCASE', 'TRANSFORMATION', 'OFFER', 'FESTIVAL', 'INTRODUCE'] as const;
export type AiStudioCaptionGoal = (typeof AI_STUDIO_CAPTION_GOALS)[number];
export const aiStudioCaptionSchema = z.object({
  goal: z.enum(AI_STUDIO_CAPTION_GOALS).default('SHOWCASE'),
  language: z.enum(AI_STUDIO_LANGUAGES).default('en'),
  variation: z.number().int().min(0).max(999).default(0),
});
export type AiStudioCaptionInput = z.infer<typeof aiStudioCaptionSchema>;

export const updateAiStudioBrandSchema = z
  .object({ accentColor: hex.nullable(), tagline: line(60), instagram: z.string().trim().regex(/^@?[A-Za-z0-9._]{0,30}$/) })
  .partial();
export type UpdateAiStudioBrandInput = z.infer<typeof updateAiStudioBrandSchema>;

export const AI_STUDIO_ROLLOUTS = ['OFF', 'PILOT', 'ALL'] as const;
export type AiStudioRollout = (typeof AI_STUDIO_ROLLOUTS)[number];
export const updateAiStudioAdminSettingsSchema = z
  .object({
    rollout: z.enum(AI_STUDIO_ROLLOUTS),
    pilotSalonIds: z.array(z.string().uuid()).max(500),
    freeMonthlyCredits: z.number().int().min(0).max(1000),
    maxDailyRendersPerSalon: z.number().int().min(1).max(200),
    retentionDays: z.number().int().min(7).max(730),
    disabledTemplateIds: z.array(z.string().max(40)).max(200),
  })
  .partial();
export type UpdateAiStudioAdminSettingsInput = z.infer<typeof updateAiStudioAdminSettingsSchema>;
export const grantAiStudioCreditsSchema = z.object({
  salonId: z.string().uuid(),
  amount: z.number().int().min(1).max(500),
  reason: z.string().trim().min(3).max(200),
  /** Unique: the same grant can never be given twice. */
  grantKey: z.string().min(8).max(80),
});
export type GrantAiStudioCreditsInput = z.infer<typeof grantAiStudioCreditsSchema>;

export type AiStudioMediaStatus = 'UPLOADING' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
export interface AiStudioMediaDto {
  id: string;
  kind: 'PHOTO' | 'VIDEO';
  role: AiStudioMediaRole;
  pinned: boolean;
  focus: { x: number; y: number } | null;
  name: string;
  status: AiStudioMediaStatus;
  sizeBytes: number;
  /** An interrupted upload continues from here. */
  receivedBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  thumbUrl: string | null;
  /** Plain-language quality notes, for example a blurry photo. */
  notes: AiStudioMediaNote[];
  errorMessage: string | null;
}
export type AiStudioMediaNote = 'BLURRY' | 'DARK' | 'DUPLICATE';
export type AiStudioRenderStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export interface AiStudioRenderDto {
  id: string;
  kind: 'REEL' | 'POST';
  status: AiStudioRenderStatus;
  progress: number;
  videoUrl: string | null;
  coverUrl: string | null;
  downloadUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  sizeBytes: number | null;
  templateId: string | null;
  notes: string[];
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
}
export interface AiStudioProjectSummaryDto {
  id: string;
  title: string;
  isFavorite: boolean;
  plannedFor: string | null;
  sharedAt: string | null;
  updatedAt: string;
  mediaCount: number;
  thumbUrl: string | null;
  latestRender: AiStudioRenderDto | null;
}
export interface AiStudioProjectDto extends AiStudioProjectSummaryDto {
  settings: AiStudioSettings;
  caption: string | null;
  media: AiStudioMediaDto[];
  renders: AiStudioRenderDto[];
}
export interface AiStudioTemplateDto {
  id: string;
  name: string;
  nameHi: string;
  category: 'SERVICE' | 'OFFER' | 'SHOP';
  accent: string;
  background: string;
  beforeAfter: boolean;
}
export interface AiStudioTrackDto { id: string; name: string; mood: string }
export interface AiStudioIdeaDto { id: string; date: string; title: string; titleHi: string; templateId: string }
export interface AiStudioBrandDto {
  salonName: string;
  phone: string | null;
  address: string;
  bookingUrl: string;
  accentColor: string | null;
  tagline: string;
  instagram: string;
  logoUrl: string | null;
}
export interface AiStudioCreditsDto { freeLeft: number; freeMonthly: number; bonusLeft: number; totalLeft: number }
export interface AiStudioOverviewDto {
  enabled: boolean;
  /** False when the server has no video tools or private storage; the screen then says so. */
  ready: boolean;
  credits: AiStudioCreditsDto;
  templates: AiStudioTemplateDto[];
  tracks: AiStudioTrackDto[];
  services: { id: string; name: string }[];
  /** The shop's own live offers, to tap instead of typing. */
  offers: { id: string; text: string }[];
  ideas: AiStudioIdeaDto[];
  brand: AiStudioBrandDto;
}
export interface AiStudioCaptionDto { caption: string; hashtags: string[]; title: string; coverText: string }
export interface AiStudioAdminDto {
  settings: {
    rollout: AiStudioRollout;
    pilotSalonIds: string[];
    freeMonthlyCredits: number;
    maxDailyRendersPerSalon: number;
    retentionDays: number;
    disabledTemplateIds: string[];
  };
  /** The names behind pilotSalonIds. */
  pilotShops: { id: string; name: string }[];
  ready: boolean;
  problems: string[];
  templates: AiStudioTemplateDto[];
  stats: {
    videosTotal: number;
    videosToday: number;
    videosThisMonth: number;
    activeShopsThisMonth: number;
    failedThisMonth: number;
    /** 0 to 100, or null before the first finished job. */
    successRate: number | null;
    averageRenderSeconds: number | null;
    storageBytes: number;
    creditsGranted: number;
    waiting: number;
    byCity: { city: string; count: number }[];
    byTemplate: { templateId: string; count: number }[];
    recentFailures: { id: string; salonName: string; errorMessage: string; createdAt: string }[];
  };
}

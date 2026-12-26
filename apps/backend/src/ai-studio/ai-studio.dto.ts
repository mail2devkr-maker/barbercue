import type {
  AiStudioMedia,
  AiStudioProject,
  AiStudioRender,
} from '@prisma/client';
import {
  AI_STUDIO_PATHS,
  aiStudioSettingsSchema,
  defaultAiStudioSettings,
  type AiStudioMediaDto,
  type AiStudioMediaNote,
  type AiStudioProjectDto,
  type AiStudioProjectSummaryDto,
  type AiStudioRenderDto,
  type AiStudioSettings,
} from '@barbercue/shared';
import {
  BLURRY_BELOW,
  DARK_BELOW,
  hashDistance,
  type MediaAnalysis,
  type Timeline,
} from './engine/timeline';
import { fileToken } from './file-token';

/** A signed link, relative to the API address the app already uses. */
export const filePath = (key: string, downloadName?: string) =>
  `${AI_STUDIO_PATHS.files}/${fileToken(key, downloadName)}`;

/** Settings written by an older version may miss newer choices, so defaults fill the gaps. */
export function readSettings(value: unknown): AiStudioSettings {
  const r = aiStudioSettingsSchema.safeParse(value);
  return r.success ? r.data : defaultAiStudioSettings();
}

function notesFor(m: AiStudioMedia, all: AiStudioMedia[]): AiStudioMediaNote[] {
  const a = m.analysis as unknown as MediaAnalysis | null;
  if (!a) return [];
  const twin = all.some(
    (o) =>
      o.id !== m.id &&
      o.kind === m.kind &&
      o.analysis &&
      o.position < m.position &&
      hashDistance((o.analysis as unknown as MediaAnalysis).hash, a.hash) <= 6,
  );
  return [
    ...(a.sharpness < BLURRY_BELOW ? ['BLURRY' as const] : []),
    ...(a.luma < DARK_BELOW ? ['DARK' as const] : []),
    ...(twin ? ['DUPLICATE' as const] : []),
  ];
}

export function mediaDto(
  m: AiStudioMedia,
  all: AiStudioMedia[] = [m],
): AiStudioMediaDto {
  return {
    id: m.id,
    kind: m.kind as AiStudioMediaDto['kind'],
    role: m.role as AiStudioMediaDto['role'],
    pinned: m.pinned,
    focus:
      m.focusX !== null && m.focusY !== null
        ? { x: m.focusX, y: m.focusY }
        : null,
    name: m.name,
    status: m.status as AiStudioMediaDto['status'],
    sizeBytes: m.sizeBytes,
    receivedBytes: m.receivedBytes,
    width: m.width,
    height: m.height,
    durationMs: m.durationMs,
    thumbUrl: m.thumbKey ? filePath(m.thumbKey) : null,
    notes: notesFor(m, all),
    errorMessage: m.errorMessage,
  };
}

export function renderDto(r: AiStudioRender): AiStudioRenderDto {
  const ready = r.status === 'SUCCEEDED' && !!r.fileKey;
  const name = `fastque-${r.kind === 'POST' ? 'post' : 'reel'}-${r.createdAt.toISOString().slice(0, 10)}-${r.id.slice(0, 4)}.${r.kind === 'POST' ? 'jpg' : 'mp4'}`;
  return {
    id: r.id,
    kind: r.kind as AiStudioRenderDto['kind'],
    status: r.status as AiStudioRenderDto['status'],
    progress: r.progress,
    videoUrl: ready && r.kind === 'REEL' ? filePath(r.fileKey!) : null,
    coverUrl: ready && r.coverKey ? filePath(r.coverKey) : null,
    downloadUrl: ready ? filePath(r.fileKey!, name) : null,
    width: r.width,
    height: r.height,
    durationMs: r.durationMs,
    sizeBytes: r.storedBytes || null,
    templateId: r.templateId,
    notes: (r.timeline as unknown as Timeline | null)?.notes ?? [],
    errorMessage: r.errorMessage,
    createdAt: r.createdAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

export type FullProject = AiStudioProject & {
  media: AiStudioMedia[];
  renders: AiStudioRender[];
};
export function summaryDto(p: FullProject): AiStudioProjectSummaryDto {
  const thumb = p.media.find((m) => m.thumbKey)?.thumbKey;
  return {
    id: p.id,
    title: p.title,
    isFavorite: p.isFavorite,
    plannedFor: p.plannedFor,
    sharedAt: p.sharedAt?.toISOString() ?? null,
    updatedAt: p.updatedAt.toISOString(),
    mediaCount: p.media.length,
    thumbUrl: thumb ? filePath(thumb) : null,
    latestRender: p.renders[0] ? renderDto(p.renders[0]) : null,
  };
}
export function projectDto(p: FullProject): AiStudioProjectDto {
  return {
    ...summaryDto(p),
    settings: readSettings(p.settings),
    caption: p.caption,
    media: p.media.map((m) => mediaDto(m, p.media)),
    renders: p.renders.map(renderDto),
  };
}

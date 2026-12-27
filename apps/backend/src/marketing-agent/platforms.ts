import { randomUUID } from 'node:crypto';
import type { MktPlatform } from '@barbercue/shared';

/**
 * The official publishing interfaces, one small adapter each. Without its settings a platform says what
 * is missing and the post waits for a person ("Publish by hand"). Nothing is scraped or automated in a
 * browser. Written after the providers' documentation; not yet used with a real account (see README).
 */
export interface Outgoing {
  caption: string;
  title: string;
  hashtags: string[];
  videoUrl: string | null;
  coverUrl: string;
  file: () => Promise<Buffer>;
  seconds: number;
  kind: 'REEL' | 'GRAPHIC';
  aiMade: boolean;
  pendingId: string | null;
  onPending: (id: string) => Promise<void>;
}
export type Sent =
  | { state: 'DONE'; externalId: string; url: string | null }
  | { state: 'WAIT'; seconds: number };
export interface Numbers {
  views?: number;
  reach?: number;
  impressions?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  avgWatchSeconds?: number;
  completionRate?: number;
}
export interface Platform {
  key: MktPlatform;
  /** What is missing, or null when it can publish. */
  problem(): string | null;
  publish(p: Outgoing, signal: AbortSignal): Promise<Sent>;
  numbers?(externalId: string): Promise<Numbers>;
  reply?(commentId: string, text: string): Promise<string>;
}
/** Refused for a reason that will not change by asking again. */
export class PlatformRefused extends Error {}
/** The last call got no answer: it may be online. Never repeated by a machine. */
export class PlatformUnsure extends Error {}

type Fetch = typeof fetch;
const real: Fetch = (url, init) => fetch(url, init);
let http: Fetch = real;
export const setPlatformFetch = (f: Fetch | null) => void (http = f ?? real);
const env = (k: string) => process.env[k]?.trim() ?? '';
/** Where Meta fetches a video: the public address of this backend. */
export const apiOrigin = () =>
  (env('MARKETING_API_URL') || env('LOCAL_STORAGE_PUBLIC_BASE_URL')).replace(
    /\/+$/,
    '',
  );
const missing = (...keys: string[]) => {
  const m = keys.filter((k) =>
    k === 'MARKETING_API_URL' ? !apiOrigin() : !env(k),
  );
  return m.length ? `Not connected (${m.join(', ')})` : null;
};
async function call<T>(
  url: string,
  init: RequestInit & { last?: boolean } = {},
): Promise<{ data: T; headers: Headers; status: number }> {
  const { last, ...rest } = init;
  let res: Response;
  try {
    res = await http(url, {
      ...rest,
      signal: rest.signal
        ? AbortSignal.any([rest.signal, AbortSignal.timeout(60_000)])
        : AbortSignal.timeout(60_000),
    });
  } catch (e) {
    if (last)
      throw new PlatformUnsure('The platform did not answer the last step.');
    throw e;
  }
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* Some answers are empty or plain text. */
  }
  if (!res.ok && res.status !== 308) {
    if (last && res.status >= 500)
      throw new PlatformUnsure(
        `The platform failed at the last step (HTTP ${res.status}).`,
      );
    const err =
      (data as { error?: { message?: string }; message?: string }).error
        ?.message ??
      (data as { message?: string }).message ??
      '';
    const words = `HTTP ${res.status}${err ? `: ${err.replace(/(access_token|key|token)=?\S+/gi, '$1=[hidden]').slice(0, 180)}` : ''}`;
    if (
      res.status >= 400 &&
      res.status < 500 &&
      res.status !== 429 &&
      res.status !== 408
    )
      throw new PlatformRefused(words);
    throw new Error(words);
  }
  return { data: data as T, headers: res.headers, status: res.status };
}

const graph = () =>
  `https://graph.facebook.com/${env('MARKETING_META_VERSION') || 'v24.0'}`;
const meta = <T>(
  path: string,
  body?: Record<string, string>,
  o: { last?: boolean; signal?: AbortSignal } = {},
) =>
  call<T>(`${graph()}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${env('MARKETING_META_TOKEN')}`,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: body && new URLSearchParams(body),
    ...o,
  });
type Insights = {
  data?: Array<{ name: string; values?: Array<{ value: number }> }>;
};
const values = (i: Insights) =>
  Object.fromEntries(
    (i.data ?? []).map((d) => [d.name, Number(d.values?.[0]?.value)]),
  ) as Record<string, number>;
const some = (n: number | undefined) =>
  n === undefined || Number.isNaN(n) ? undefined : Math.round(n);

const instagram: Platform = {
  key: 'INSTAGRAM',
  problem: () =>
    missing(
      'MARKETING_META_TOKEN',
      'MARKETING_IG_USER_ID',
      'MARKETING_API_URL',
    ),
  async publish(p, signal) {
    const ig = env('MARKETING_IG_USER_ID');
    let id = p.pendingId;
    if (!id) {
      id = (
        await meta<{ id: string }>(
          `${ig}/media`,
          {
            caption: p.caption,
            ...(p.kind === 'REEL'
              ? {
                  media_type: 'REELS',
                  video_url: p.videoUrl!,
                  cover_url: p.coverUrl,
                  share_to_feed: 'true',
                }
              : { image_url: p.coverUrl }),
          },
          { signal },
        )
      ).data.id;
      await p.onPending(id);
    }
    const s = (
      await meta<{ status_code?: string }>(
        `${id}?fields=status_code`,
        undefined,
        { signal },
      )
    ).data.status_code;
    if (s === 'IN_PROGRESS') return { state: 'WAIT', seconds: 20 };
    if (s === 'PUBLISHED')
      throw new PlatformUnsure('Instagram says this is already published.');
    if (s === 'ERROR' || s === 'EXPIRED')
      throw new PlatformRefused(`Instagram could not use the file (${s}).`);
    const done = (
      await meta<{ id: string }>(
        `${ig}/media_publish`,
        { creation_id: id },
        { last: true },
      )
    ).data.id;
    const url = await meta<{ permalink?: string }>(
      `${done}?fields=permalink`,
    ).then(
      (r) => r.data.permalink ?? null,
      () => null,
    );
    return { state: 'DONE', externalId: done, url };
  },
  async numbers(id) {
    const v = values(
      (
        await meta<Insights>(
          `${id}/insights?metric=views,reach,likes,comments,shares,saved,ig_reels_avg_watch_time`,
        )
      ).data,
    );
    return {
      views: some(v.views),
      reach: some(v.reach),
      likes: some(v.likes),
      comments: some(v.comments),
      shares: some(v.shares),
      saves: some(v.saved),
      avgWatchSeconds: Number.isFinite(v.ig_reels_avg_watch_time)
        ? v.ig_reels_avg_watch_time / 1000
        : undefined,
    };
  },
  reply: async (id, message) =>
    (await meta<{ id: string }>(`${id}/replies`, { message }, { last: true }))
      .data.id,
};
const facebook: Platform = {
  key: 'FACEBOOK',
  problem: () =>
    missing(
      'MARKETING_META_TOKEN',
      'MARKETING_FB_PAGE_ID',
      'MARKETING_API_URL',
    ),
  async publish(p) {
    const page = env('MARKETING_FB_PAGE_ID');
    const r =
      p.kind === 'REEL'
        ? await meta<{ id: string }>(
            `${page}/videos`,
            { file_url: p.videoUrl!, description: p.caption, title: p.title },
            { last: true },
          )
        : await meta<{ id: string }>(
            `${page}/photos`,
            { url: p.coverUrl, caption: p.caption },
            { last: true },
          );
    return {
      state: 'DONE',
      externalId: r.data.id,
      url: `https://www.facebook.com/${r.data.id}`,
    };
  },
  async numbers(id) {
    const v = values(
      (
        await meta<Insights>(
          `${id}/video_insights?metric=total_video_views,total_video_impressions,total_video_avg_time_watched`,
        )
      ).data,
    );
    return {
      views: some(v.total_video_views),
      impressions: some(v.total_video_impressions),
      avgWatchSeconds: Number.isFinite(v.total_video_avg_time_watched)
        ? v.total_video_avg_time_watched / 1000
        : undefined,
    };
  },
  reply: async (id, message) =>
    (await meta<{ id: string }>(`${id}/comments`, { message }, { last: true }))
      .data.id,
};

async function google(): Promise<string> {
  const body = new URLSearchParams({
    client_id: env('MARKETING_YOUTUBE_CLIENT_ID'),
    client_secret: env('MARKETING_YOUTUBE_CLIENT_SECRET'),
    refresh_token: env('MARKETING_YOUTUBE_REFRESH_TOKEN'),
    grant_type: 'refresh_token',
  });
  return (
    await call<{ access_token: string }>(
      'https://oauth2.googleapis.com/token',
      { method: 'POST', body },
    )
  ).data.access_token;
}
const youtube: Platform = {
  key: 'YOUTUBE',
  problem: () =>
    missing(
      'MARKETING_YOUTUBE_CLIENT_ID',
      'MARKETING_YOUTUBE_CLIENT_SECRET',
      'MARKETING_YOUTUBE_REFRESH_TOKEN',
    ),
  async publish(p, signal) {
    if (p.kind !== 'REEL')
      throw new PlatformRefused('YouTube takes videos only.');
    const authorization = `Bearer ${await google()}`;
    const file = await p.file();
    let at = p.pendingId;
    if (!at) {
      const r = await call(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          method: 'POST',
          signal,
          headers: {
            authorization,
            'content-type': 'application/json',
            'x-upload-content-type': 'video/mp4',
            'x-upload-content-length': String(file.length),
          },
          body: JSON.stringify({
            snippet: {
              title: p.title.slice(0, 100),
              description: p.caption,
              tags: p.hashtags.map((h) => h.slice(1)),
              categoryId: '27',
            },
            status: {
              privacyStatus: 'public',
              selfDeclaredMadeForKids: false,
              containsSyntheticMedia: p.aiMade,
            },
          }),
        },
      );
      at = r.headers.get('location');
      if (!at?.startsWith('https://www.googleapis.com/'))
        throw new Error('YouTube gave no upload address.');
      await p.onPending(at);
    } else {
      // An earlier attempt may have finished: ask before sending a single byte again.
      const r = await call<{ id?: string }>(at, {
        method: 'PUT',
        headers: { authorization, 'content-range': `bytes */${file.length}` },
      });
      if (r.data.id)
        return {
          state: 'DONE',
          externalId: r.data.id,
          url: `https://www.youtube.com/shorts/${r.data.id}`,
        };
    }
    const r = await call<{ id?: string }>(at, {
      method: 'PUT',
      last: true,
      headers: { authorization, 'content-type': 'video/mp4' },
      body: new Uint8Array(file),
    });
    if (!r.data.id)
      throw new PlatformUnsure('YouTube did not confirm the upload.');
    return {
      state: 'DONE',
      externalId: r.data.id,
      url: `https://www.youtube.com/shorts/${r.data.id}`,
    };
  },
  async numbers(id) {
    const s =
      (
        await call<{ items?: Array<{ statistics?: Record<string, string> }> }>(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(id)}`,
          { headers: { authorization: `Bearer ${await google()}` } },
        )
      ).data.items?.[0]?.statistics ?? {};
    return {
      views: some(Number(s.viewCount)),
      likes: some(Number(s.likeCount)),
      comments: some(Number(s.commentCount)),
    };
  },
  async reply(id, textOriginal) {
    return (
      await call<{ id: string }>(
        'https://www.googleapis.com/youtube/v3/comments?part=snippet',
        {
          method: 'POST',
          last: true,
          headers: {
            authorization: `Bearer ${await google()}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ snippet: { parentId: id, textOriginal } }),
        },
      )
    ).data.id;
  },
};

const linkedin: Platform = {
  key: 'LINKEDIN',
  problem: () =>
    missing(
      'MARKETING_LINKEDIN_TOKEN',
      'MARKETING_LINKEDIN_ORG_ID',
      'MARKETING_LINKEDIN_VERSION',
    ),
  async publish(p, signal) {
    if (p.kind !== 'REEL')
      throw new PlatformRefused('Only videos are connected for LinkedIn.');
    const headers = {
      authorization: `Bearer ${env('MARKETING_LINKEDIN_TOKEN')}`,
      'linkedin-version': env('MARKETING_LINKEDIN_VERSION'),
      'x-restli-protocol-version': '2.0.0',
      'content-type': 'application/json',
    };
    const owner = `urn:li:organization:${env('MARKETING_LINKEDIN_ORG_ID')}`;
    let video = p.pendingId;
    if (!video) {
      const file = await p.file();
      const v = (
        await call<{
          value: {
            video: string;
            uploadToken: string;
            uploadInstructions: Array<{
              uploadUrl: string;
              firstByte: number;
              lastByte: number;
            }>;
          };
        }>('https://api.linkedin.com/rest/videos?action=initializeUpload', {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            initializeUploadRequest: {
              owner,
              fileSizeBytes: file.length,
              uploadCaptions: false,
              uploadThumbnail: false,
            },
          }),
        })
      ).data.value;
      const uploadedPartIds: string[] = [];
      for (const u of v.uploadInstructions) {
        const r = await call(u.uploadUrl, {
          method: 'PUT',
          signal,
          headers: { 'content-type': 'application/octet-stream' },
          body: new Uint8Array(file.subarray(u.firstByte, u.lastByte + 1)),
        });
        uploadedPartIds.push((r.headers.get('etag') ?? '').replace(/"/g, ''));
      }
      await call('https://api.linkedin.com/rest/videos?action=finalizeUpload', {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          finalizeUploadRequest: {
            video: v.video,
            uploadToken: v.uploadToken,
            uploadedPartIds,
          },
        }),
      });
      video = v.video;
      await p.onPending(video);
    }
    const s = (
      await call<{ status?: string }>(
        `https://api.linkedin.com/rest/videos/${encodeURIComponent(video)}`,
        { headers, signal },
      )
    ).data.status;
    if (s === 'PROCESSING' || s === 'WAITING_UPLOAD')
      return { state: 'WAIT', seconds: 30 };
    if (s === 'PROCESSING_FAILED')
      throw new PlatformRefused('LinkedIn could not use the file.');
    const r = await call('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      last: true,
      headers,
      body: JSON.stringify({
        author: owner,
        commentary: p.caption.replace(/[\\|{}@[\]()<>#*_~]/g, (m) =>
          m === '#' ? m : `\\${m}`,
        ),
        visibility: 'PUBLIC',
        distribution: {
          feedDistribution: 'MAIN_FEED',
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        content: { media: { title: p.title, id: video } },
        lifecycleState: 'PUBLISHED',
      }),
    });
    const id = r.headers.get('x-restli-id');
    if (!id) throw new PlatformUnsure('LinkedIn did not confirm the post.');
    return {
      state: 'DONE',
      externalId: id,
      url: `https://www.linkedin.com/feed/update/${id}`,
    };
  },
};
/** Messages to owners need consent and a template. That is the sales agent's work, so a person starts it there. */
const whatsapp: Platform = {
  key: 'WHATSAPP',
  problem: () =>
    'WhatsApp campaigns are sent by the AI Sales Agent, only to owners who agreed',
  publish: () => Promise.reject(new PlatformRefused('Not possible here.')),
};
/** Shown by FastQue's own page /salon-stories. */
const website: Platform = {
  key: 'WEBSITE',
  problem: () => null,
  publish: () =>
    Promise.resolve({ state: 'DONE', externalId: randomUUID(), url: null }),
};

export const PLATFORMS: Record<MktPlatform, Platform> = {
  INSTAGRAM: instagram,
  FACEBOOK: facebook,
  YOUTUBE: youtube,
  LINKEDIN: linkedin,
  WHATSAPP: whatsapp,
  WEBSITE: website,
};

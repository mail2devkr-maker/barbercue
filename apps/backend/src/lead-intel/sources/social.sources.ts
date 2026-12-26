import { clip } from '../li-support';
import {
  getJson,
  type FetchMeter,
  type Fetcher,
  type PublicText,
} from './source-types';

/**
 * Official social APIs. Each works only with its own key and is off by default, because each
 * platform must first accept this use (see LEAD_SOURCES and docs/lead-intelligence/README.md).
 * Authors' names and profile links are not read or stored.
 */
export interface SocialSource {
  readonly name: 'YOUTUBE' | 'INSTAGRAM' | 'REDDIT';
  configured(): boolean;
  /** Which library entries this source can search for. */
  accepts(phrase: string): boolean;
  search(
    phrase: string,
    place: string,
    meter: FetchMeter,
  ): Promise<PublicText[]>;
}
const env = (n: string) => process.env[n]?.trim() ?? '';

export class YouTubeSource implements SocialSource {
  readonly name = 'YOUTUBE' as const;
  constructor(private readonly fetcher: Fetcher = fetch) {}
  configured = () => !!env('LEAD_INTEL_YOUTUBE_API_KEY');
  accepts = (p: string) => !p.startsWith('#');

  async search(
    phrase: string,
    _place: string,
    meter: FetchMeter,
  ): Promise<PublicText[]> {
    const headers = { 'x-goog-api-key': env('LEAD_INTEL_YOUTUBE_API_KEY') };
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
    const q = new URLSearchParams({
      part: 'id',
      type: 'video',
      maxResults: '5',
      q: phrase,
      regionCode: 'IN',
      order: 'relevance',
      publishedAfter: since,
    });
    const videos = await getJson<{
      items?: Array<{ id?: { videoId?: string } }>;
    }>(
      this.fetcher,
      meter,
      `https://www.googleapis.com/youtube/v3/search?${q}`,
      { headers },
    );
    const out: PublicText[] = [];
    for (const v of videos.items ?? []) {
      const videoId = v.id?.videoId;
      if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) continue;
      const c = new URLSearchParams({
        part: 'snippet',
        videoId,
        maxResults: '50',
        order: 'time',
        textFormat: 'plainText',
        fields:
          'items(id,snippet(topLevelComment(snippet(textDisplay,publishedAt))))',
      });
      try {
        const r = await getJson<{
          items?: Array<{
            id: string;
            snippet?: {
              topLevelComment?: {
                snippet?: { textDisplay?: string; publishedAt?: string };
              };
            };
          }>;
        }>(
          this.fetcher,
          meter,
          `https://www.googleapis.com/youtube/v3/commentThreads?${c}`,
          { headers },
        );
        for (const i of r.items ?? []) {
          const s = i.snippet?.topLevelComment?.snippet;
          const text = clip(s?.textDisplay, 4000);
          if (text)
            out.push({
              source: 'YOUTUBE',
              externalId: i.id,
              url: `https://www.youtube.com/watch?v=${videoId}&lc=${encodeURIComponent(i.id)}`,
              text,
              postedAt: s?.publishedAt ? new Date(s.publishedAt) : null,
            });
        }
      } catch (e) {
        // Comments can be turned off on one video; a rate limit must still stop the task.
        if (!(e instanceof Error) || !/HTTP 40[34]/.test(e.message)) throw e;
      }
    }
    return out;
  }
}

export class InstagramSource implements SocialSource {
  readonly name = 'INSTAGRAM' as const;
  constructor(private readonly fetcher: Fetcher = fetch) {}
  configured = () =>
    !!env('LEAD_INTEL_INSTAGRAM_TOKEN') &&
    /^\d+$/.test(env('LEAD_INTEL_INSTAGRAM_USER_ID'));
  accepts = (p: string) => /^#[\p{L}\p{N}_]+$/u.test(p);

  async search(
    phrase: string,
    _place: string,
    meter: FetchMeter,
  ): Promise<PublicText[]> {
    const base = `https://graph.facebook.com/${env('LEAD_INTEL_META_API_VERSION') || 'v27.0'}`;
    const headers = {
      authorization: `Bearer ${env('LEAD_INTEL_INSTAGRAM_TOKEN')}`,
    };
    const user_id = env('LEAD_INTEL_INSTAGRAM_USER_ID');
    const tag = await getJson<{ data?: Array<{ id: string }> }>(
      this.fetcher,
      meter,
      `${base}/ig_hashtag_search?${new URLSearchParams({ user_id, q: phrase.slice(1) })}`,
      { headers },
    );
    const id = tag.data?.[0]?.id;
    if (!id || !/^\d+$/.test(id)) return [];
    const media = await getJson<{
      data?: Array<{
        id: string;
        caption?: string;
        permalink?: string;
        timestamp?: string;
      }>;
    }>(
      this.fetcher,
      meter,
      `${base}/${id}/recent_media?${new URLSearchParams({ user_id, fields: 'id,caption,permalink,timestamp', limit: '50' })}`,
      { headers },
    );
    return (media.data ?? []).flatMap((m) => {
      const text = clip(m.caption, 4000);
      return text
        ? [
            {
              source: 'INSTAGRAM' as const,
              externalId: m.id,
              url: m.permalink ?? null,
              text,
              postedAt: m.timestamp ? new Date(m.timestamp) : null,
            },
          ]
        : [];
    });
  }
}

export class RedditSource implements SocialSource {
  readonly name = 'REDDIT' as const;
  private token: { value: string; until: number } | null = null;
  constructor(private readonly fetcher: Fetcher = fetch) {}
  configured = () =>
    !!env('LEAD_INTEL_REDDIT_CLIENT_ID') &&
    !!env('LEAD_INTEL_REDDIT_CLIENT_SECRET');
  accepts = (p: string) => !p.startsWith('#');

  async search(
    phrase: string,
    _place: string,
    meter: FetchMeter,
  ): Promise<PublicText[]> {
    const agent = 'web:in.fastque.leads:1.0';
    if (!this.token || this.token.until < Date.now()) {
      const auth = Buffer.from(
        `${env('LEAD_INTEL_REDDIT_CLIENT_ID')}:${env('LEAD_INTEL_REDDIT_CLIENT_SECRET')}`,
      ).toString('base64');
      const t = await getJson<{ access_token: string; expires_in: number }>(
        this.fetcher,
        meter,
        'https://www.reddit.com/api/v1/access_token',
        {
          method: 'POST',
          headers: {
            authorization: `Basic ${auth}`,
            'content-type': 'application/x-www-form-urlencoded',
            'user-agent': agent,
          },
          body: 'grant_type=client_credentials',
        },
      );
      this.token = {
        value: t.access_token,
        until: Date.now() + (t.expires_in - 60) * 1000,
      };
    }
    const r = await getJson<{
      data?: {
        children?: Array<{
          data: {
            id: string;
            title?: string;
            selftext?: string;
            permalink?: string;
            created_utc?: number;
          };
        }>;
      };
    }>(
      this.fetcher,
      meter,
      `https://oauth.reddit.com/search?${new URLSearchParams({ q: `${phrase} india`, sort: 'new', t: 'month', limit: '50', type: 'link' })}`,
      {
        headers: {
          authorization: `Bearer ${this.token.value}`,
          'user-agent': agent,
        },
      },
    );
    return (r.data?.children ?? []).flatMap(({ data: d }) => {
      const text = clip([d.title, d.selftext].filter(Boolean).join('. '), 4000);
      return text
        ? [
            {
              source: 'REDDIT' as const,
              externalId: d.id,
              url: d.permalink ? `https://www.reddit.com${d.permalink}` : null,
              text,
              postedAt: d.created_utc ? new Date(d.created_utc * 1000) : null,
            },
          ]
        : [];
    });
  }
}

export interface PlaceCheck {
  placeId: string;
  name: string | null;
  businessStatus: string | null;
  phone: string | null;
  website: string | null;
  mapsUrl: string | null;
  rating: number | null;
  reviews: number | null;
  address: string | null;
}
/**
 * One live Google lookup so a person can compare. Google does not allow its listings to be saved
 * outside its services, so the caller may keep only `placeId`; the rest is shown and forgotten.
 */
export class GooglePlacesCheck {
  constructor(private readonly fetcher: Fetcher = fetch) {}
  /** Price per 1,000 lookups in US dollars. Without a price no call is made. */
  static priceMicroUsd(): number | null {
    const p = env('LEAD_INTEL_GOOGLE_PLACES_USD_PER_1000');
    return /^\d+(\.\d+)?$/.test(p) ? Math.round(Number(p) * 1000) : null;
  }
  configured = () =>
    !!env('GOOGLE_PLACES_API_KEY') && GooglePlacesCheck.priceMicroUsd() != null;

  async find(
    name: string,
    place: string,
    near: { lat: number; lng: number } | null,
    meter: FetchMeter,
  ): Promise<PlaceCheck[]> {
    const f = [
      'id',
      'displayName',
      'businessStatus',
      'nationalPhoneNumber',
      'websiteUri',
      'googleMapsUri',
      'rating',
      'userRatingCount',
      'formattedAddress',
    ]
      .map((x) => `places.${x}`)
      .join(',');
    const r = await getJson<{
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        businessStatus?: string;
        nationalPhoneNumber?: string;
        websiteUri?: string;
        googleMapsUri?: string;
        rating?: number;
        userRatingCount?: number;
        formattedAddress?: string;
      }>;
    }>(
      this.fetcher,
      meter,
      'https://places.googleapis.com/v1/places:searchText',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': env('GOOGLE_PLACES_API_KEY'),
          'x-goog-fieldmask': f,
        },
        body: JSON.stringify({
          textQuery: `${name} ${place}`.slice(0, 200),
          regionCode: 'IN',
          pageSize: 3,
          ...(near
            ? {
                locationBias: {
                  circle: {
                    center: { latitude: near.lat, longitude: near.lng },
                    radius: 1000,
                  },
                },
              }
            : {}),
        }),
      },
    );
    return (r.places ?? []).map((p) => ({
      placeId: p.id,
      name: p.displayName?.text ?? null,
      businessStatus: p.businessStatus ?? null,
      phone: p.nationalPhoneNumber ?? null,
      website: p.websiteUri ?? null,
      mapsUrl: p.googleMapsUri ?? null,
      rating: p.rating ?? null,
      reviews: p.userRatingCount ?? null,
      address: p.formattedAddress ?? null,
    }));
  }
}

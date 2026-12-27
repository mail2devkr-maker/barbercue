import type { MkAd } from '@prisma/client';
import { apiOrigin } from './platforms';

/** Paid adverts through Meta's official Marketing API. Everything is made PAUSED and only then switched on. */
export interface AdWish {
  name: string;
  link: string;
  message: string;
  title: string;
  videoUrl: string;
  coverUrl: string;
  dailyBudgetUsd: number;
  endsAt: Date;
  usdToInr: number | null;
}
export interface AdMaker {
  problem(): string | null;
  create(w: AdWish): Promise<string>;
  set(externalId: string, on: boolean): Promise<void>;
  spend(
    externalId: string,
    usdToInr: number | null,
  ): Promise<{ microUsd: number; impressions: number; clicks: number }>;
}
type Fetch = typeof fetch;
let http: Fetch = (url, init) => fetch(url, init);
export const setAdsFetch = (f: Fetch | null) =>
  void (http = f ?? ((url, init) => fetch(url, init)));
const env = (k: string) => process.env[k]?.trim() ?? '';
async function call<T>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await http(
    `https://graph.facebook.com/${env('MARKETING_META_VERSION') || 'v24.0'}/${path}`,
    {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${env('MARKETING_META_ADS_TOKEN')}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string };
  };
  if (!res.ok)
    throw new Error(
      `Meta Ads: HTTP ${res.status} ${data.error?.message?.slice(0, 160) ?? ''}`.trim(),
    );
  return data;
}
/** Amounts are in the smallest unit of the account's currency. */
async function rate(usdToInr: number | null): Promise<number> {
  const { currency } = await call<{ currency: string }>(
    `act_${env('MARKETING_META_AD_ACCOUNT_ID')}?fields=currency`,
  );
  if (currency === 'USD') return 100;
  if (currency === 'INR' && usdToInr) return usdToInr * 100;
  throw new Error(
    currency === 'INR'
      ? 'Enter the rupee price of a dollar in the settings first.'
      : `The ad account uses ${currency}; only USD and INR are supported.`,
  );
}
export const metaAds: AdMaker = {
  problem() {
    const m = [
      'MARKETING_META_ADS_TOKEN',
      'MARKETING_META_AD_ACCOUNT_ID',
      'MARKETING_FB_PAGE_ID',
    ]
      .filter((k) => !env(k))
      .concat(apiOrigin() ? [] : ['MARKETING_API_URL']);
    return m.length ? `Not connected (${m.join(', ')})` : null;
  },
  async create(w) {
    const act = `act_${env('MARKETING_META_AD_ACCOUNT_ID')}`;
    const unit = await rate(w.usdToInr);
    const campaign = await call<{ id: string }>(`${act}/campaigns`, {
      name: w.name,
      objective: 'OUTCOME_TRAFFIC',
      status: 'PAUSED',
      special_ad_categories: [],
      is_adset_budget_sharing_enabled: false,
    });
    try {
      const set = await call<{ id: string }>(`${act}/adsets`, {
        name: w.name,
        campaign_id: campaign.id,
        status: 'PAUSED',
        daily_budget: Math.floor(w.dailyBudgetUsd * unit),
        billing_event: 'IMPRESSIONS',
        optimization_goal: 'LINK_CLICKS',
        bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        end_time: w.endsAt.toISOString(),
        targeting: { geo_locations: { countries: ['IN'] }, age_min: 21 },
      });
      const video = await call<{ id: string }>(`${act}/advideos`, {
        file_url: w.videoUrl,
        name: w.name,
      });
      const creative = await call<{ id: string }>(`${act}/adcreatives`, {
        name: w.name,
        object_story_spec: {
          page_id: env('MARKETING_FB_PAGE_ID'),
          video_data: {
            video_id: video.id,
            image_url: w.coverUrl,
            title: w.title,
            message: w.message,
            call_to_action: { type: 'LEARN_MORE', value: { link: w.link } },
          },
        },
      });
      await call(`${act}/ads`, {
        name: w.name,
        adset_id: set.id,
        creative: { creative_id: creative.id },
        status: 'ACTIVE',
      });
    } catch (e) {
      // Half an advert is worth nothing: it is taken away again.
      await call(campaign.id, { status: 'DELETED' }).catch(() => undefined);
      throw e;
    }
    return campaign.id;
  },
  async set(id, on) {
    const status = on ? 'ACTIVE' : 'PAUSED';
    if (on)
      for (const s of (
        await call<{ data?: Array<{ id: string }> }>(`${id}/adsets?fields=id`)
      ).data ?? [])
        await call(s.id, { status });
    await call(id, { status });
  },
  async spend(id, usdToInr) {
    const unit = await rate(usdToInr);
    const r = (
      await call<{
        data?: Array<{ spend?: string; impressions?: string; clicks?: string }>;
      }>(`${id}/insights?fields=spend,impressions,clicks&date_preset=maximum`)
    ).data?.[0];
    return {
      microUsd: Math.round(((Number(r?.spend ?? 0) * 100) / unit) * 1e6),
      impressions: Number(r?.impressions ?? 0),
      clicks: Number(r?.clicks ?? 0),
    };
  },
};
/** Google video campaigns cannot be created safely through the plain API here: a person makes them. */
export const googleAds: AdMaker = {
  problem: () =>
    'Create this campaign in Google Ads yourself and use the tracking link shown here',
  create: () => Promise.reject(new Error('Not possible here.')),
  set: () => Promise.resolve(),
  spend: () => Promise.reject(new Error('Not connected')),
};
export const adMaker = (a: Pick<MkAd, 'network'>): AdMaker =>
  a.network === 'META' ? metaAds : googleAds;

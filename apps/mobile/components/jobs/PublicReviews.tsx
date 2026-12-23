import type { TalentRatingSummary, TalentReviewDto } from '@barbercue/shared';
import { useTalentCopy, useTalentLoad } from '../../lib/talent';
import { Txt } from '../owner/kit';
import { ReviewCard } from '../owner/hire/Trust';

export function PublicReviews({ path }: { path: string }) {
  const { t } = useTalentCopy();
  const { data } = useTalentLoad<{ summary: TalentRatingSummary; items: TalentReviewDto[] }>(path);
  if (!data?.items.length) return null;
  const { average, count } = data.summary;
  return (
    <>
      <Txt kind="h2">{t('reviewsWord')}</Txt>
      {count > 0 && <Txt kind="muted">{average !== null ? `★ ${average} · ` : ''}{count} {t('reviewsWord')}{average === null ? ` · ${t('fewReviews')}` : ''}</Txt>}
      {data.items.slice(0, 6).map((r) => <ReviewCard key={r.id} r={r} />)}
    </>
  );
}

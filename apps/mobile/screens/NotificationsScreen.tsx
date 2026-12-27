import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Language, NOTIFICATION_PATHS, notificationTypeLabel, readsHindi } from '@barbercue/shared';
import type { NotificationDto, UiStrings } from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { useLanguage } from '../lib/language-context';
import { color, font, fontSize, radius, space } from '../lib/theme';
import { requestOwnerArrivalPrompt } from '../lib/arrival-prompt';
import { Screen, SectionHeader, Button, EmptyState, Skeleton } from '../components/ui';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';
import { openTipNotice } from '../lib/tips';

function timeAgo(t: UiStrings, iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return t.justNowLabel;
  if (mins < 60) return `${mins}${t.minutesAgoSuffix}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}${t.hoursAgoSuffix}`;
  return `${Math.floor(hours / 24)}${t.daysAgoSuffix}`;
}

/**
 * Notification Center (Phase 11/12) — the primary customer-facing notification surface on mobile.
 * Reuses the exact same backend contract as the web NotificationBell; deepLink is web-route-shaped
 * (e.g. "account/bookings") since no mobile route-mapping exists yet, so this screen shows the
 * notification content itself rather than attempting to navigate anywhere on tap.
 */
type Props = {
  /**
   * When set, only these notification types are shown (the customer Account stack passes
   * isCustomerActivityType, so a customer who also has owner/admin roles never sees "Salon onboarding
   * submitted for review" etc. there — same rule as the web customer dashboard bell, #546).
   */
  onlyTypes?: (type: string) => boolean;
};

export default function NotificationsScreen({ onlyTypes }: Props = {}) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const [items, setItems] = useState<NotificationDto[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback((cursor: string | undefined, append: boolean) => {
    if (append) setLoadingMore(true);
    const params = cursor ? `?cursor=${cursor}` : '';
    return apiFetch<{ items: NotificationDto[]; nextCursor: string | null }>(
      `${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}${params}`,
    )
      .then((result) => {
        const page = onlyTypes ? result.items.filter((n) => onlyTypes(n.type)) : result.items;
        setItems((prev) => (append ? [...(prev ?? []), ...page] : page));
        setNextCursor(result.nextCursor);
      })
      .catch(() => {
        if (!append) setItems([]);
      })
      .finally(() => {
        setLoadingMore(false);
        setRefreshing(false);
      });
  }, [onlyTypes]);

  useFocusEffect(
    useCallback(() => {
      void load(undefined, false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  function markRead(n: NotificationDto) {
    if (!n.readAt) {
      apiFetch(`${NOTIFICATION_PATHS.notifications}/${n.id}/${NOTIFICATION_PATHS.read}`, { method: 'POST' }).catch(() => {});
      setItems((prev) => (prev ?? []).map((it) => (it.id === n.id ? { ...it, readAt: new Date().toISOString() } : it)));
    }
    if (
      n.type === 'owner.booking.arrival_check' &&
      typeof n.payload?.salonId === 'string' &&
      typeof n.payload?.bookingId === 'string'
    ) {
      requestOwnerArrivalPrompt({
        type: 'booking.arrival_check',
        salonId: n.payload.salonId,
        bookingId: n.payload.bookingId,
      });
    }
  }

  function markAllRead() {
    if (onlyTypes) {
      // Mark only what this list shows — never the hidden owner/admin notifications.
      const unread = (items ?? []).filter((n) => !n.readAt);
      unread.forEach((n) =>
        apiFetch(`${NOTIFICATION_PATHS.notifications}/${n.id}/${NOTIFICATION_PATHS.read}`, { method: 'POST' }).catch(() => {}),
      );
      setItems((prev) => (prev ?? []).map((it) => ({ ...it, readAt: it.readAt ?? new Date().toISOString() })));
      return;
    }
    apiFetch(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}/${NOTIFICATION_PATHS.readAll}`, { method: 'POST' })
      .then(() => setItems((prev) => (prev ?? []).map((it) => ({ ...it, readAt: it.readAt ?? new Date().toISOString() }))))
      .catch(() => {});
  }

  const hasUnread = (items ?? []).some((n) => !n.readAt);

  return (
    <Screen scroll={false}>
      <SectionHeader eyebrow={t.tabAccount} title={t.notifications} />
      {hasUnread && (
        <Button title={t.markAllRead} variant="outline" onPress={markAllRead} style={styles.markAllButton} />
      )}

      {items === null ? (
        <>
          <Skeleton style={styles.skeleton} />
          <Skeleton style={styles.skeleton} />
        </>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load(undefined, false);
              }}
              tintColor={color.accent}
              colors={[color.accent]}
            />
          }
        >
          {items.length === 0 ? (
            <EmptyState title={t.notifications} message={t.noNotifications} />
          ) : (
            items.map((n) => (
              <Pressable key={n.id} onPress={() => { markRead(n); openTipNotice(n); }} style={[styles.row, !n.readAt && styles.rowUnread]}>
                <View style={styles.rowHead}>
                  {!n.readAt && <View style={styles.dot} />}
                  <Text style={[styles.title, !n.readAt && styles.titleUnread]}>
                    {notificationTypeLabel(language, n.type)}
                  </Text>
                </View>
                {typeof n.payload?.serviceName === 'string' && (
                  <Text style={styles.meta}>{n.payload.serviceName}</Text>
                )}
                {n.type === 'owner.booking.arrival_check' && (
                  <Text style={styles.actionHint}>
                    {readsHindi(language) ? hiText('जवाब देने के लिए टैप करें') : 'Tap to respond'}
                  </Text>
                )}
                <Text style={styles.time}>{timeAgo(t, n.createdAt)}</Text>
              </Pressable>
            ))
          )}
          {nextCursor && (
            <Button
              title={loadingMore ? t.loading : t.loadMore}
              variant="outline"
              onPress={() => void load(nextCursor, true)}
              loading={loadingMore}
              style={styles.loadMoreButton}
            />
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  skeleton: { height: 70, borderRadius: radius.lg, marginBottom: space[3] },
  markAllButton: { marginBottom: space[3], alignSelf: 'flex-start' },
  row: {
    backgroundColor: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.lg,
    padding: space[4],
    marginBottom: space[3],
  },
  rowUnread: { borderColor: color.accent },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  dot: { width: 7, height: 7, borderRadius: 999, backgroundColor: color.accent },
  title: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.ink },
  titleUnread: { fontFamily: font.bodyBold },
  meta: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: 2 },
  actionHint: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.accent, marginTop: space[2] },
  time: { fontFamily: font.bodyRegular, fontSize: 10, color: color.muted, marginTop: 4 },
  loadMoreButton: { marginTop: space[2], marginBottom: space[6] },
});

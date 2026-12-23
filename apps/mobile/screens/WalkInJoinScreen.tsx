import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  MAX_WALK_IN_SERVICES,
  bestVisitOffer,
  visitOffersAt,
  QUEUE_ENTRIES_PATH,
  formatMoney,
  SALON_QUEUE_PATHS,
  normalizeContactName,
  normalizeContactPhone,
  type QueueEntryDetailDto,
  type StaffOptionDto,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { newIdempotencyKey } from '../lib/idempotency';
import { useAuth } from '../lib/auth-context';
import { useLanguage } from '../lib/language-context';
import { getItem, setItem } from '../lib/secure-storage';
import { registerGuestQueuePushDevice } from '../lib/push-notifications';
import { QueueStatusPanel } from '../components/QueueStatusPanel';
import { color, font, fontSize, radius, space } from '../lib/theme';
import { Screen, SectionHeader, Button, Skeleton, InlineError } from '../components/ui';
import type { SearchStackParamList } from '../navigation/types';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';

type Props = NativeStackScreenProps<SearchStackParamList, 'WalkInJoin'>;

export default function WalkInJoinScreen({ route }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { salonId, services, currency, countryCode, serviceOffers, visitOffers, salonTimezone } = route.params;
  const offerPriceOf = (id: string) => serviceOffers?.find((o) => o.serviceId === id)?.offerPrice;
  const { status, user } = useAuth();
  const { t } = useLanguage();
  // Several services may be chosen (empty = any service). Barber is an optional request.
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [staffChoices, setStaffChoices] = useState<StaffOptionDto[]>([]);
  const [preferredStaffId, setPreferredStaffId] = useState<string | null>(null);
  // One shop offer for the whole visit, exactly as the shop will bill it.
  const chosen = services.filter((s) => selectedServiceIds.includes(s.id));
  const total = chosen.reduce((sum, s) => sum + s.price, 0);
  const best = bestVisitOffer(visitOffersAt(visitOffers, new Date(), salonTimezone), chosen);
  // The shop needs to know who is in its queue and how to reach them. FastQue stores no customer
  // name, and a Google-sign-in account has no phone, so both are collected per join. The phone is
  // prefilled from the account when it has one.
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState(user?.phone ?? '');
  // A guest has no "mine" to check yet — skip straight past the loading state instead of firing
  // a request that would only 401.
  const [loading, setLoading] = useState(status === 'authenticated');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<QueueEntryDetailDto | null>(null);
  const [guestAccessToken, setGuestAccessToken] = useState<string | null>(null);

  // A customer can only hold one active token anywhere — check for one on mount so a repeat
  // visit to this screen shows live status instead of a doomed join attempt. Guest visitors have
  // no active entry to find by definition (queue.service.ts's join endpoint requires auth), so
  // this is skipped entirely rather than firing a request that would only 401.
  useEffect(() => {
    if (status !== 'authenticated') {
      let cancelled = false;
      void getItem(`fastque_guest_queue_${salonId}`).then(async (saved) => {
        if (!saved || cancelled) return;
        try {
          const data = JSON.parse(saved) as { id: string; token: string };
          const row = await apiFetch<QueueEntryDetailDto>(`${QUEUE_ENTRIES_PATH}/${data.id}/guest-status`, {
            headers: { 'X-Queue-Guest-Token': data.token },
          });
          if (!cancelled && row.salonId === salonId && ['WAITING', 'CALLED', 'IN_SERVICE'].includes(row.status)) {
            setEntry(row); setGuestAccessToken(data.token);
          }
        } catch { /* expired guest ticket: allow a new join */ }
      }).finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }
    let cancelled = false;
    apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`)
      .then((active) => {
        if (!cancelled) setEntry(active);
      })
      .catch(() => {
        /* no active entry, or a transient error — the join button remains available */
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  // Barbers who can do every chosen service (public endpoint). A failure just hides the choice.
  useEffect(() => {
    if (selectedServiceIds.length === 0) {
      setStaffChoices([]);
      setPreferredStaffId(null);
      return undefined;
    }
    let cancelled = false;
    apiFetch<StaffOptionDto[]>(`salons/${salonId}/staff?serviceIds=${selectedServiceIds.join(',')}`)
      .then((list) => {
        if (cancelled) return;
        const rows = Array.isArray(list) ? list : [];
        setStaffChoices(rows);
        setPreferredStaffId((current) => (rows.some((r) => r.id === current) ? current : null));
      })
      .catch(() => {
        if (!cancelled) {
          setStaffChoices([]);
          setPreferredStaffId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [salonId, selectedServiceIds]);

  function toggleService(id: string) {
    setSelectedServiceIds((current) => (current.includes(id)
      ? current.filter((item) => item !== id)
      : current.length >= MAX_WALK_IN_SERVICES ? current : [...current, id]));
  }

  useEffect(() => {
    if (user?.phone) setContactPhone((current) => current || (user.phone as string));
  }, [user?.phone]);

  async function handleJoin() {
    const name = normalizeContactName(contactName);
    if (!name) {
      setError(t.contactNameRequiredError);
      return;
    }
    const phone = normalizeContactPhone(contactPhone);
    if (!phone) {
      setError(t.contactPhoneInvalidError);
      return;
    }
    if (status !== 'authenticated' && selectedServiceIds.length === 0) {
      setError('Please choose a service before joining the Live Queue.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const guest = status !== 'authenticated';
      const created = await apiFetch<QueueEntryDetailDto & { guestAccessToken?: string }>(
        `salons/${salonId}/queue/${guest ? 'guest-join' : SALON_QUEUE_PATHS.join}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify({
          // One service keeps the original single-service field (older servers); several use serviceIds.
          ...(selectedServiceIds.length === 1 ? { serviceId: selectedServiceIds[0] } : {}),
          ...(selectedServiceIds.length > 1 ? { serviceIds: selectedServiceIds } : {}),
          ...(preferredStaffId ? { preferredStaffId } : {}),
          contactName: name,
          contactPhone: phone,
        }),
      });
      if (created.guestAccessToken) {
        setGuestAccessToken(created.guestAccessToken);
        // Best-effort OS push; a denied permission does not block queue admission.
        void registerGuestQueuePushDevice(created.id, created.guestAccessToken);
        await setItem(`fastque_guest_queue_${salonId}`,
          JSON.stringify({ id: created.id, token: created.guestAccessToken }));
      }
      setEntry(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotJoinQueue);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <Screen contentStyle={styles.screenContent}>
        <Skeleton style={styles.loadingSkeleton} />
      </Screen>
    );
  }

  if (entry && entry.salonId !== salonId) {
    return (
      <Screen contentStyle={styles.screenContent}>
        <SectionHeader eyebrow={t.queueTitle} title={t.alreadyInQueueTitle} />
        <Text style={styles.subtitle}>
          {t.alreadyInQueueHint}
        </Text>
        <QueueStatusPanel entry={entry} guestAccessToken={guestAccessToken} onEntryChange={setEntry} />
      </Screen>
    );
  }

  if (entry) {
    return (
      <Screen contentStyle={styles.screenContent}>
        <SectionHeader eyebrow={t.queueTitle} title={t.youreInLineTitle} />
        <QueueStatusPanel entry={entry} guestAccessToken={guestAccessToken} onEntryChange={setEntry} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screenContent}>
      <SectionHeader eyebrow={t.liveQueue} title={t.joinTheQueueTitle} subtitle={t.serviceOptional} />
      <View style={styles.serviceList}>
        <Pressable
          style={[styles.serviceOption, selectedServiceIds.length === 0 && styles.serviceOptionSelected]}
          onPress={() => setSelectedServiceIds([])}
        >
          <Text style={styles.serviceOptionText}>{t.anyServiceOption}</Text>
        </Pressable>
        {services.map((s) => (
          <Pressable
            key={s.id}
            style={[styles.serviceOption, selectedServiceIds.includes(s.id) && styles.serviceOptionSelected]}
            onPress={() => toggleService(s.id)}
          >
            <Text style={styles.serviceOptionText}>
              {s.name} ({s.durationMinutes} {t.minutesAbbrev})
              {currency
                ? offerPriceOf(s.id) !== undefined
                  ? ` · ${formatMoney(s.price, currency, countryCode)} → ${formatMoney(offerPriceOf(s.id)!, currency, countryCode)} (shop offer)`
                  : ` · ${formatMoney(s.price, currency, countryCode)}`
                : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {currency && selectedServiceIds.length > 0 && (
        <Text style={styles.serviceOptionText}>
          Total: {formatMoney(total, currency, countryCode)}
          {best
            ? ` → ${formatMoney(total - best.saving, currency, countryCode)} with the shop offer “${best.offer.title}” (${best.offer.perCustomerLimit === 1 ? 'once per customer' : `up to ${best.offer.perCustomerLimit} times per customer`}). It is taken off your bill at the shop.`
            : ''}
        </Text>
      )}

      {staffChoices.length > 0 && (
        <View style={styles.serviceList}>
          <Text style={styles.fieldLabel}>Choose a barber (optional)</Text>
          <Pressable
            style={[styles.serviceOption, preferredStaffId === null && styles.serviceOptionSelected]}
            onPress={() => setPreferredStaffId(null)}
          >
            <Text style={styles.serviceOptionText}>Any available barber</Text>
          </Pressable>
          {staffChoices.map((member) => (
            <Pressable
              key={member.id}
              style={[styles.serviceOption, preferredStaffId === member.id && styles.serviceOptionSelected]}
              onPress={() => setPreferredStaffId(member.id)}
            >
              <Text style={styles.serviceOptionText}>{member.displayName}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {(
        <View style={styles.contactBlock}>
          <Text style={styles.fieldLabel}>{t.contactNameLabel}</Text>
          <TextInput
            style={styles.input}
            value={contactName}
            onChangeText={setContactName}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={60}
            accessibilityLabel={t.contactNameLabel}
          />
          <Text style={styles.fieldLabel}>{t.contactPhoneLabel}</Text>
          <TextInput
            style={styles.input}
            value={contactPhone}
            onChangeText={setContactPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={20}
            accessibilityLabel={t.contactPhoneLabel}
          />
          <Text style={styles.fieldHint}>{t.contactPhoneHint}</Text>
        </View>
      )}

      {error && <InlineError message={error} />}

      <Button title={t.joinQueue} onPress={() => void handleJoin()}
        loading={submitting} style={styles.actionButton} />
      <Text style={styles.fieldHint}>No Google sign-in needed. The number is unverified and only used to contact the shop.</Text>
    </Screen>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  screenContent: { padding: space[5] },
  loadingSkeleton: { height: 140, borderRadius: radius.lg },
  subtitle: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted, lineHeight: 20 },
  serviceList: { gap: space[2], marginBottom: space[4] },
  serviceOption: {
    backgroundColor: surface.card,
    borderRadius: radius.sm,
    padding: space[4],
    borderWidth: 1,
    borderColor: color.border,
  },
  serviceOptionSelected: { borderColor: color.accent },
  serviceOptionText: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.ink },
  actionButton: { marginTop: space[2] },
  contactBlock: { marginBottom: space[3] },
  fieldLabel: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.ink, marginTop: space[3], marginBottom: space[1] },
  fieldHint: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[1] },
  input: {
    minHeight: 48,
    backgroundColor: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.sm,
    paddingHorizontal: space[4],
    fontFamily: font.bodyRegular,
    fontSize: fontSize.sm,
    color: color.ink,
  },
});

import { View } from 'react-native';
import type { SalonListItemDto, SalonListingDto } from '@barbercue/shared';
import { formatDistance } from '@barbercue/shared';
import { salonHref } from './data';
import { useGo } from './go';
import { Icon } from './icons';
import { ON, shade, useLook } from './look';
import { clock, momentOf, waitStep, whenOpens, type Moment } from './moment';
import { Ghost, Num, Photo, Row, T, Tap } from './parts';
import { useSay, type Say } from './say';

export const away = (s: Pick<SalonListItemDto, 'distanceKm' | 'countryCode'>): string | null => (s.distanceKm === null ? null : formatDistance(s.distanceKm, s.countryCode));
/** A salon that is not on the map yet: its area and city, never a guessed distance. */
export const areaOf = (s: Pick<SalonListItemDto, 'localitySlug' | 'citySlug'>): string => [s.localitySlug, s.citySlug].flatMap((x) => (x ? [x.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase())] : [])).join(', ');
/** The address as the salon wrote it, with the city when it is not already in there. */
export function placeOf(s: Pick<SalonListItemDto, 'addressLine' | 'citySlug' | 'localitySlug'>): string {
  const line = s.addressLine.replace(/\s+/g, ' ').replace(/ ?,[ ,]*/g, ', ').replace(/^[, ]+|[, ]+$/g, '');
  const city = s.citySlug.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return !line ? areaOf(s) : line.toLowerCase().includes(city.toLowerCase()) ? line : `${line}, ${city}`;
}
export const ratingOf = (s: Pick<SalonListItemDto, 'ratingAverage' | 'ratingCount'>): string | null => (s.ratingCount > 0 && s.ratingAverage !== null ? s.ratingAverage.toFixed(1) : null);
export const reviewsText = (s: Pick<SalonListItemDto, 'ratingCount'>, say: Say): string =>
  s.ratingCount === 1 ? say('1 review', '1 रिव्यू') : s.ratingCount > 1 ? say(`${s.ratingCount} reviews`, `${s.ratingCount} रिव्यू`) : say('No reviews yet', 'अभी कोई रिव्यू नहीं');
/** For people who listen to the screen: only what is known. */
export const facts = (s: SalonListItemDto, say: Say): string => {
  const stars = ratingOf(s);
  return [away(s), placeOf(s), stars && say(`${stars} stars`, `${stars} स्टार`), reviewsText(s, say)].filter(Boolean).join(', ');
};

function Stars({ value }: { value: string | null }) {
  if (!value) return null;
  return <Row style={{ gap: 3 }}><T size={17} color="#f5a700" height={1.2}>★</T><T size={16} weight={700} height={1.25}>{value}</T></Row>;
}

/** The same moment in one line, for a card and for people who listen to the screen. */
export function momentText(m: Moment, say: Say): string {
  switch (m.kind) {
    case 'now': return m.minutes <= 0 ? say('A chair is free now', 'अभी कुर्सी खाली है') : say(`${m.minutes} min wait`, `${m.minutes} मिनट इंतज़ार`);
    case 'book': return say('Open, book a time', 'खुला है, समय बुक करें');
    case 'later': return say(`Opens ${whenOpens(m, say)} at ${clock(m.time)}`, `${whenOpens(m, say)} ${clock(m.time)} पर खुलेगा`);
    case 'closed': return say('Closed', 'बंद');
    default: return say('See times', 'समय देखें');
  }
}

/** A salon: its photo with the wait on it, and below that who, where and what people say. */
export function WaitCard({ salon, width = 236 }: { salon: SalonListItemDto; width?: number }) {
  const { say, mid } = useSay();
  const look = useLook();
  const go = useGo();
  const m = momentOf(salon);
  return (
    <Tap onPress={() => go(salonHref(salon))} label={`${salon.name}, ${momentText(m, say)}, ${facts(salon, say)}`} style={{ width }}>
      <View style={{ height: 186, borderRadius: 24, overflow: 'hidden' }}>
        <Photo url={salon.coverPhotoUrl} name={salon.name} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, shade('linear-gradient(180deg, rgba(20,6,28,0) 35%, rgba(20,6,28,.88) 100%)')]} />
        <View style={{ position: 'absolute', left: 16, right: 14, bottom: 12 }}>
          {m.kind === 'now' ? (
            <Row style={{ alignItems: 'flex-end', gap: 7 }}>
              <Num size={64} color={ON}>{m.minutes}</Num>
              <T size={17} weight={600} color={ON} height={1.05}>{mid('min\nwait', 'मिनट\nइंतज़ार')}</T>
            </Row>
          ) : <T size={21} weight={700} color={ON} height={1.12}>{momentText(m, say)}</T>}
        </View>
      </View>
      <Row style={{ marginTop: 10, gap: 8, alignItems: 'flex-start' }}>
        <T size={18} weight={700} height={1.2} numberOfLines={2} style={{ flex: 1 }}>{salon.name}</T>
        <Stars value={ratingOf(salon)} />
      </Row>
      <T size={14} color={look.mut} height={1.3} numberOfLines={2} style={{ marginTop: 3 }}>{placeOf(salon)}</T>
      <T size={14} color={look.mut} height={1.3} numberOfLines={1} style={{ marginTop: 2 }}>{[away(salon), reviewsText(salon, say)].filter(Boolean).join('  •  ')}</T>
    </Tap>
  );
}
export const WaitCardGhost = () => <Ghost style={{ width: 236, height: 290, borderRadius: 24 }} />;

const LINE = ['#0b8a4d', '#5aa82f', '#d99200', '#ff5a45', '#ff1f6b'] as const;
/** Which kind of salon this is: the only thing said about it. */
function Kind({ partner }: { partner: boolean }) {
  const look = useLook();
  const { say } = useSay();
  return <T size={13} weight={600} color={partner ? look.go : look.mut} numberOfLines={1} style={{ alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 9, overflow: 'hidden', backgroundColor: partner ? look.goSoft : look.soft }}>{partner ? say('Partner salon', 'पार्टनर सैलून') : say('Non-partner salon', 'नॉन-पार्टनर सैलून')}</T>;
}
const Km = ({ text }: { text: string }) => {
  const look = useLook();
  return <Row style={{ gap: 5, marginTop: 3 }}><Icon name="pin" size={16} color={look.ink} /><T size={16} weight={700} numberOfLines={1}>{text}</T></Row>;
};

/** Some addresses are only a shop number: the area and city are added then. */
export const spotOf = (s: Pick<SalonListingDto, 'addressLine' | 'locality' | 'city'>): string => { const line = s.addressLine ?? ''; return line.length >= 12 ? line : [line, s.locality, s.city].filter(Boolean).join(', '); };

/** A salon that has not joined: there is no wait to show. */
export function AskStop({ salon, last }: { salon: SalonListingDto; last: boolean }) {
  const look = useLook();
  const { say } = useSay();
  const go = useGo();
  const km = salon.distanceKm === null ? null : formatDistance(salon.distanceKm, 'IN');
  const far = km ? say(`${km} away`, `${km} दूर`) : null;
  // An older server does not send a price.
  const price = salon.minPrice ? say(`Prices from ₹${salon.minPrice.toLocaleString('en-IN')}`, `दाम ₹${salon.minPrice.toLocaleString('en-IN')} से`) : null;
  const act = say('Request booking', 'बुकिंग रिक्वेस्ट करें');
  return (
    <Tap onPress={() => go(`/ask-salon/${salon.id}`)} label={[salon.name, say('Non-partner salon', 'नॉन-पार्टनर सैलून'), far, price, spotOf(salon), act].filter(Boolean).join(', ')} style={{ flexDirection: 'row', gap: 14, minHeight: 142 }}>
      <View style={{ width: 62, alignItems: 'flex-end', paddingTop: 8 }}><Icon name="cal" size={24} color={look.mut} /></View>
      <View style={{ width: 4, backgroundColor: look.line, borderBottomLeftRadius: last ? 2 : 0, borderBottomRightRadius: last ? 2 : 0 }}>
        <View style={{ position: 'absolute', left: -8, top: 10, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: look.mut, backgroundColor: look.bg }} />
      </View>
      <View style={{ flex: 1, flexDirection: 'row', gap: 12, paddingBottom: 18 }}>
        <Photo url={salon.coverPhotoUrl ?? null} name={salon.name} style={{ width: 92, height: 122, borderRadius: 18 }} />
        <View style={{ flex: 1, paddingTop: 2 }}>
          <T size={18} weight={700} height={1.16} numberOfLines={2}>{salon.name}</T>
          <Kind partner={false} />
          {far ? <Km text={far} /> : null}
          <T size={14} color={look.mut} height={1.3} numberOfLines={2} style={{ marginTop: 3 }}>{spotOf(salon)}</T>
          {price ? <T size={14} weight={600} style={{ marginTop: 3 }}>{price}</T> : null}
          <T size={16} weight={700} color={look.pink} style={{ marginTop: 6 }}>{act}</T>
        </View>
      </View>
    </Tap>
  );
}

/** One stop on the time line: the farther down, the later the chair. `plain`: the list is not in that order. */
export function Stop({ salon, later, last, plain = false }: { salon: SalonListItemDto; later: boolean; last: boolean; plain?: boolean }) {
  const look = useLook();
  const { say, mid } = useSay();
  const go = useGo();
  const m = momentOf(salon);
  const step = m.kind === 'now' ? waitStep(m.minutes) : null;
  const color = step !== null ? look.wait[step] : m.kind === 'book' ? look.wait[1] : look.mut;
  const from = plain ? look.line : step !== null ? LINE[step] : m.kind === 'book' ? LINE[1] : look.line;
  const to = plain ? look.line : step !== null ? LINE[Math.min(4, step + 1)] : look.line;
  const canJoin = m.kind === 'now' && !later;
  const act = canJoin ? (m.minutes <= 0 ? say('Walk in', 'सीधे आएँ') : say('Join the line', 'लाइन में लगें')) : salon.bookingsPaused ? say('See salon', 'सैलून देखें') : say('Book a time', 'समय बुक करें');
  const under = m.kind === 'now' ? (m.minutes <= 0 && m.ahead === 0 ? say('A chair is free', 'कुर्सी खाली है') : m.ahead === 1 ? say('1 person in line', 'लाइन में 1 व्यक्ति') : say(`${m.ahead} people in line`, `लाइन में ${m.ahead} लोग`)) : momentText(m, say);
  const [top, below] = m.kind === 'now' ? [null, null] : m.kind === 'book' ? [say('Open', 'खुला'), say('now', 'अभी')] : m.kind === 'later' ? [clock(m.time).replace(' ', '\u00a0'), whenOpens(m, say)] : ['–', ''];
  return (
    <Tap onPress={() => go(salonHref(salon))} label={`${salon.name}, ${say('Partner salon', 'पार्टनर सैलून')}, ${under}, ${facts(salon, say)}, ${act}`} style={{ flexDirection: 'row', gap: 14, minHeight: 142 }}>
      <View style={{ width: 62, alignItems: 'flex-end', paddingTop: 7 }}>
        {m.kind === 'now' ? <><Num size={44} color={color}>{m.minutes}</Num><T size={14} weight={600} color={color} style={{ marginTop: 5 }}>{mid('min', 'मिनट')}</T></>
          : <><T size={m.kind === 'later' ? 15 : 18} weight={700} color={color} numberOfLines={1} maxFontSizeMultiplier={1}>{top}</T><T size={13} weight={600} color={color} style={{ textAlign: 'right' }} maxFontSizeMultiplier={1}>{below}</T></>}
      </View>
      <View style={[{ width: 4, borderBottomLeftRadius: last ? 2 : 0, borderBottomRightRadius: last ? 2 : 0 }, shade(`linear-gradient(180deg, ${from} 0%, ${to} 100%)`)]}>
        <View style={{ position: 'absolute', left: -8, top: 10, width: 20, height: 20, borderRadius: 10, backgroundColor: color, padding: 2 }}><View style={{ flex: 1, borderRadius: 8, backgroundColor: look.bg, padding: 3 }}><View style={{ flex: 1, borderRadius: 5, backgroundColor: color }} /></View></View>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', gap: 12, paddingBottom: 18 }}>
        <Photo url={salon.coverPhotoUrl} name={salon.name} style={{ width: 92, height: 122, borderRadius: 18 }} />
        <View style={{ flex: 1, paddingTop: 2 }}>
          <T size={18} weight={700} height={1.16} numberOfLines={2}>{salon.name}</T>
          <Kind partner />
          <T size={15} color={look.mut} style={{ marginTop: 3 }} numberOfLines={2}>{under}</T>
          {away(salon) ? <Km text={say(`${away(salon)} away`, `${away(salon)} दूर`)} /> : null}
          <T size={14} color={look.mut} height={1.3} numberOfLines={2} style={{ marginTop: 3 }}>{placeOf(salon)}</T>
          <Row style={{ gap: 7, marginTop: 2 }}><Stars value={ratingOf(salon)} /><T size={14} color={look.mut} height={1.3} numberOfLines={1}>{reviewsText(salon, say)}</T></Row>
          <T size={16} weight={700} color={look.pink} style={{ marginTop: 6 }}>{act}</T>
        </View>
      </View>
    </Tap>
  );
}

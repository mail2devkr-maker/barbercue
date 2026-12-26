import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { useNavigation } from '@react-navigation/native';
import { PremiumButton, PremiumScreen } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { fieldText as ft } from '../../lib/field/field-hindi';
import { choosePictureSize } from '../../lib/field/field-rules';
import type { StoredVisit } from '../../lib/field/field-store';
import { submitVisit, type VisitOutcome } from '../../lib/field/field-tracking';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

const FRESH_FIX_MS = 15_000;
const WAIT_FOR_FIX_MS = 20_000;
interface Shot { uri: string; visit: StoredVisit }

/** Live camera only: there is deliberately no way to pick a picture from the gallery. */
export default function CaptureVisitScreen() {
  const styles = useThemedStyles(makeStyles);
  useLanguage(); // draws the page again when the language changes
  const navigation = useNavigation();
  const { user } = useAuth();
  const camera = useRef<CameraView>(null);
  const fix = useRef<Location.LocationObject | null>(null);
  const [cameraPermission, requestCamera] = useCameraPermissions();
  const [locationAllowed, setLocationAllowed] = useState<boolean | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [size, setSize] = useState<string | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [outcome, setOutcome] = useState<VisitOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The GPS warms up while the employee frames the shop, so the photo gets an exact position at once.
  const watching = locationAllowed === true && !outcome;
  useEffect(() => {
    void Location.requestForegroundPermissionsAsync().then((p) => setLocationAllowed(p.granted), () => setLocationAllowed(false));
  }, []);
  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    let sub: Location.LocationSubscription | null = null;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Highest, timeInterval: 1000, distanceInterval: 0 }, (next) => {
      fix.current = next;
      setAccuracy(next.coords.accuracy);
    }).then(
      (s) => {
        if (stopped) s.remove();
        else sub = s;
      },
      () => setError('Switch on location on your phone to capture a visit.'),
    );
    return () => {
      stopped = true;
      sub?.remove();
    };
  }, [watching]);

  const currentFix = useCallback(async (since: number) => {
    const until = Date.now() + WAIT_FOR_FIX_MS;
    while (Date.now() < until) {
      if (fix.current && fix.current.timestamp >= since - FRESH_FIX_MS) return fix.current;
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }, []);

  async function take() {
    if (busy || !camera.current || !user) return;
    setBusy(true);
    setError(null);
    try {
      const at = Date.now();
      const photo = await camera.current.takePictureAsync({ quality: 0.6 });
      const here = await currentFix(at);
      if (!here) {
        setError('Your phone has not found its location yet. Stand outside the shop for a moment, then try again.');
        return;
      }
      setShot({
        uri: photo.uri,
        visit: {
          captureId: randomUUID(),
          userId: user.id,
          lat: here.coords.latitude,
          lng: here.coords.longitude,
          accuracy: here.coords.accuracy ?? 100_000,
          capturedAt: new Date(at).toISOString(),
          mocked: here.mocked === true,
        },
      });
    } catch {
      setError('The photo could not be taken. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (busy || !shot) return;
    setBusy(true);
    setError(null);
    try {
      setOutcome(await submitVisit(shot.visit, shot.uri));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The visit could not be saved on this phone. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (outcome) {
    const r = outcome.status === 'sent' ? outcome.result : null;
    return (
      <PremiumScreen>
        <Text accessibilityRole="header" style={styles.title}>{ft(r ? 'Visit recorded' : 'Visit saved on this phone')}</Text>
        <Text style={styles.text}>
          {!r
            ? ft('There is no internet right now. It will be sent by itself when you are back online and the app is open.')
            : r.matched === 'NONE'
              ? ft('No registered salon was found at this place. The visit is saved as a new storefront.')
              : r.distanceMeters === null ? r.shopName : ft('{0}, {1} m away', r.shopName, Math.round(r.distanceMeters))}
        </Text>
        <PremiumButton title={ft('Done')} onPress={() => navigation.goBack()} style={styles.gap} />
      </PremiumScreen>
    );
  }

  if (!cameraPermission || locationAllowed === null) return <View style={styles.center}><ActivityIndicator size="large" color="#f20a83" /></View>;
  if (!cameraPermission.granted || !locationAllowed) {
    const camOff = !cameraPermission.granted;
    return (
      <PremiumScreen>
        <Text accessibilityRole="header" style={styles.title}>{ft(camOff ? 'Allow the camera' : 'Allow location')}</Text>
        <Text style={styles.text}>{ft(camOff ? 'A visit needs a live photo of the shop front with its name visible.' : 'A visit needs your location, so it can be matched to the salon.')}</Text>
        <PremiumButton
          title={ft(camOff && cameraPermission.canAskAgain ? 'Allow camera' : 'Open phone settings')}
          onPress={() => void (camOff && cameraPermission.canAskAgain ? requestCamera() : Linking.openSettings())}
          style={styles.gap}
        />
      </PremiumScreen>
    );
  }

  return (
    <View style={styles.wrap}>
      {shot ? (
        <Image source={{ uri: shot.uri }} style={styles.camera} resizeMode="contain" accessibilityLabel={ft('Your photo of the shop front')} />
      ) : (
        <CameraView
          ref={camera}
          style={styles.camera}
          facing="back"
          pictureSize={size}
          onCameraReady={() => {
            setReady(true);
            void camera.current?.getAvailablePictureSizesAsync().then((sizes) => setSize(choosePictureSize(sizes) ?? undefined), () => undefined);
          }}
        />
      )}
      <Text style={styles.hint}>
        {shot
          ? ft('Can you read the salon name? If not, take it again.')
          : accuracy === null
            ? ft('Stand in front of the shop with its name board in the picture. Finding your location…')
            : ft('Stand in front of the shop with its name board in the picture. Location within {0} m.', Math.round(accuracy))}
      </Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{ft(error)}</Text> : null}
      {shot ? (
        <View style={styles.buttons}>
          <PremiumButton title={ft('Take again')} variant="secondary" disabled={busy} onPress={() => { setShot(null); setReady(false); setError(null); }} style={styles.flex} />
          <PremiumButton title={ft('Submit visit')} loading={busy} onPress={() => void send()} style={styles.flex} />
        </View>
      ) : (
        <PremiumButton title={ft('Take photo')} loading={busy} disabled={!ready} onPress={() => void take()} />
      )}
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) =>
  StyleSheet.create({
    wrap: { flex: 1, backgroundColor: '#0d0d12', padding: space[4], gap: space[3] },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: fastQue.background },
    camera: { flex: 1, borderRadius: radius.lg, overflow: 'hidden' },
    hint: { color: '#ffffff', fontFamily: font.bodyMedium, fontSize: fontSize.sm, textAlign: 'center' },
    error: { color: '#ff9ea8', fontFamily: font.bodyMedium, fontSize: fontSize.sm, textAlign: 'center' },
    buttons: { flexDirection: 'row', gap: space[3] },
    flex: { flex: 1 },
    title: { color: fastQue.text, fontFamily: font.displaySemiBold, fontSize: fontSize.xl, marginBottom: space[2], marginTop: space[4] },
    text: { color: fastQue.textSecondary, fontFamily: font.bodyRegular, fontSize: fontSize.base, lineHeight: 24 },
    gap: { marginTop: space[4] },
  });

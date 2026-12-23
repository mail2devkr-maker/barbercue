import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Language, USER_GENDERS, type UpdateUserProfileInput, type UserGender, type UserProfileDto, readsHindi } from '@barbercue/shared';
import { apiFetch, apiUploadImage, ApiError, getAccessToken, getApiBaseUrl, NativeUploadError } from '../lib/api';
import { IMAGE_UPLOAD_PREPARATION_MESSAGE, ImageUploadPreparationError, uploadImageAsset } from '../lib/image-upload';
import { useLanguage } from '../lib/language-context';
import { font, fontSize, radius, space } from '../lib/theme';
import { Button, Card, InlineError, Screen, SectionHeader, Skeleton } from '../components/ui';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';

const PROFILE_PATH = 'users/me/profile';

const GENDER_LABEL: Record<UserGender, { en: string; hi: string }> = {
  MALE: { en: 'Male', hi: 'पुरुष' },
  FEMALE: { en: 'Female', hi: 'महिला' },
  OTHER: { en: 'Other', hi: 'अन्य' },
  PREFER_NOT_TO_SAY: { en: 'Prefer not to say', hi: 'बताना नहीं चाहते' },
};

/**
 * My Profile for every signed-in account (customer, owner, staff): name, gender, contact email,
 * address and a profile picture. Website parity with the web My Profile page; it manages ONLY the
 * caller's own profile (the server reads the user id from the token). Sign-in email/phone are shown
 * read-only because they are the sign-in identity.
 */
export default function MyProfileScreen() {
  const { color, fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState<UserGender | null>(null);
  const [contactEmail, setContactEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [avatarTick, setAvatarTick] = useState(0);

  const fill = useCallback((p: UserProfileDto) => {
    setProfile(p);
    setDisplayName(p.displayName ?? '');
    setGender(p.gender);
    setContactEmail(p.contactEmail ?? '');
    setAddressLine(p.addressLine ?? '');
    setCity(p.city ?? '');
    setPostalCode(p.postalCode ?? '');
  }, []);

  const load = useCallback(async () => {
    try {
      fill(await apiFetch<UserProfileDto>(PROFILE_PATH));
      setError(null);
    } catch {
      setError(hi ? hiText('आपकी प्रोफ़ाइल अभी लोड नहीं हो सकी।') : "Couldn't load your profile.");
    } finally {
      setRefreshing(false);
    }
  }, [fill, hi]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function save() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const body: UpdateUserProfileInput = { displayName, gender, contactEmail, addressLine, city, postalCode };
      fill(await apiFetch<UserProfileDto>(PROFILE_PATH, { method: 'PUT', body: JSON.stringify(body) }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : hi ? hiText('प्रोफ़ाइल सेव नहीं हो सकी।') : "Couldn't save your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function pickPhoto() {
    setError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError(hi ? hiText('फ़ोटो चुनने के लिए गैलरी की अनुमति दें।') : 'Allow photo access to choose a picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (result.canceled || result.assets.length === 0) return;
    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > 2 * 1024 * 1024) {
      setError(hi ? hiText('फ़ोटो 2 MB से छोटी होनी चाहिए।') : 'The picture must be under 2 MB.');
      return;
    }
    setPhotoBusy(true);
    try {
      await uploadImageAsset(asset, 'avatar.jpg', (prepared) => apiUploadImage(`${PROFILE_PATH}/avatar`, prepared, {}, 'file'));
      await load();
      setAvatarTick((n) => n + 1);
    } catch (err) {
      setError(
        err instanceof ImageUploadPreparationError ? IMAGE_UPLOAD_PREPARATION_MESSAGE
          : err instanceof ApiError || err instanceof NativeUploadError ? err.message
            : hi ? hiText('फ़ोटो अपलोड नहीं हो सकी।') : 'Could not upload that picture.',
      );
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    setError(null);
    try {
      await apiFetch(`${PROFILE_PATH}/avatar`, { method: 'DELETE' });
      await load();
      setAvatarTick((n) => n + 1);
    } catch {
      setError(hi ? hiText('फ़ोटो हटाई नहीं जा सकी।') : "Couldn't remove the picture.");
    } finally {
      setPhotoBusy(false);
    }
  }

  const initial = (displayName.trim() || profile?.signInEmail || profile?.signInPhone || '?').charAt(0).toUpperCase();
  const token = getAccessToken();

  return (
    <Screen refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }}>
      <SectionHeader eyebrow={hi ? hiText('अकाउंट') : 'ACCOUNT'} title={hi ? hiText('मेरी प्रोफ़ाइल') : 'My profile'} />
      {error && <InlineError message={error} />}
      {!profile && !error && <Skeleton style={styles.skeleton} />}
      {profile && (
        <>
          <Card style={styles.card}>
            <View style={styles.avatarRow}>
              {profile.hasAvatar && token ? (
                <Image
                  source={{ uri: `${getApiBaseUrl()}/${PROFILE_PATH}/avatar?v=${avatarTick}`, headers: { Authorization: `Bearer ${token}` } }}
                  style={styles.avatar}
                  accessibilityLabel={hi ? hiText('आपकी फ़ोटो') : 'Your picture'}
                />
              ) : (
                <View style={[styles.avatar, styles.avatarEmpty]}><Text style={styles.avatarLetter}>{initial}</Text></View>
              )}
              <View style={styles.avatarActions}>
                <Button title={photoBusy ? (hi ? hiText('रुकिए…') : 'Please wait…') : hi ? hiText('फ़ोटो बदलें') : 'Change picture'} variant="outline" onPress={() => void pickPhoto()} disabled={photoBusy} />
                {profile.hasAvatar && <Button title={hi ? hiText('फ़ोटो हटाएँ') : 'Remove picture'} variant="outline" onPress={() => void removePhoto()} disabled={photoBusy} style={styles.gap} />}
              </View>
            </View>
          </Card>

          <Card style={styles.card}>
            <Text style={styles.label}>{hi ? hiText('नाम') : 'Name'}</Text>
            <TextInput value={displayName} onChangeText={setDisplayName} maxLength={80} placeholder={hi ? hiText('आपका नाम') : 'Your name'} placeholderTextColor={color.muted} style={styles.input} />

            <Text style={styles.label}>{hi ? hiText('जेंडर') : 'Gender'}</Text>
            <View style={styles.chips}>
              {USER_GENDERS.map((g) => (
                <Pressable
                  key={g}
                  onPress={() => setGender(gender === g ? null : g)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: gender === g }}
                  style={[styles.chip, gender === g && styles.chipOn]}
                >
                  <Text style={[styles.chipText, gender === g && styles.chipTextOn]}>{hi ? hiText(GENDER_LABEL[g].hi) : GENDER_LABEL[g].en}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>{hi ? hiText('संपर्क ईमेल') : 'Contact email'}</Text>
            <TextInput value={contactEmail} onChangeText={setContactEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="name@example.com" placeholderTextColor={color.muted} style={styles.input} />

            <Text style={styles.label}>{hi ? hiText('पता') : 'Address'}</Text>
            <TextInput value={addressLine} onChangeText={setAddressLine} maxLength={200} placeholder={hi ? hiText('मकान / गली / इलाका') : 'House, street, area'} placeholderTextColor={color.muted} style={styles.input} />

            <View style={styles.twoCol}>
              <View style={styles.col}>
                <Text style={styles.label}>{hi ? hiText('शहर') : 'City'}</Text>
                <TextInput value={city} onChangeText={setCity} maxLength={80} placeholder={hi ? hiText('शहर') : 'City'} placeholderTextColor={color.muted} style={styles.input} />
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>{hi ? hiText('पिन कोड') : 'Postal code'}</Text>
                <TextInput value={postalCode} onChangeText={setPostalCode} maxLength={12} keyboardType="number-pad" placeholder="110001" placeholderTextColor={color.muted} style={styles.input} />
              </View>
            </View>

            {(profile.signInEmail || profile.signInPhone) && (
              <Text style={styles.readonly}>
                {hi ? hiText('साइन-इन: ') : 'Sign-in: '}{[profile.signInEmail, profile.signInPhone].filter(Boolean).join(' · ')}
              </Text>
            )}
            {saved && <Text accessibilityRole="alert" style={[styles.saved, { color: fastQue.success }]}>{hi ? hiText('प्रोफ़ाइल सेव हो गई।') : 'Profile saved.'}</Text>}
            <Button title={saving ? (hi ? hiText('सेव हो रहा है…') : 'Saving…') : hi ? hiText('प्रोफ़ाइल सेव करें') : 'Save profile'} onPress={() => void save()} loading={saving} style={styles.save} />
          </Card>
        </>
      )}
      <View style={styles.bottom} />
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  skeleton: { height: 220, borderRadius: radius.md, marginBottom: space[3] },
  card: { marginBottom: space[3] },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  avatar: { width: 84, height: 84, borderRadius: 42 },
  avatarEmpty: { backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { fontFamily: font.bodySemiBold, fontSize: 34, color: color.accent },
  avatarActions: { flex: 1 },
  gap: { marginTop: space[2] },
  label: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink, marginTop: space[3], marginBottom: 4 },
  input: { borderWidth: 1, borderColor: color.border, borderRadius: radius.sm, paddingHorizontal: space[3], paddingVertical: 10, fontFamily: font.bodyRegular, fontSize: fontSize.base, color: color.ink, backgroundColor: color.surface },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: color.border },
  chipOn: { backgroundColor: color.accent, borderColor: color.accent },
  chipText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  chipTextOn: { color: '#ffffff' },
  twoCol: { flexDirection: 'row', gap: space[3] },
  col: { flex: 1 },
  readonly: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[3] },
  saved: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, marginTop: space[3] },
  save: { marginTop: space[4] },
  bottom: { height: space[6] },
});

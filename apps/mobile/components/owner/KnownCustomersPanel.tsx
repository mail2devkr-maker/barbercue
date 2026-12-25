import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  DASHBOARD_PATHS,
  KNOWN_CUSTOMERS_MAX_PER_REQUEST,
  joinWhatsAppText,
  parseKnownCustomerLines,
  type KnownCustomersImportInput,
  type KnownCustomersImportResultDto,
  type KnownCustomersPageDto,
  readsHindi,
} from '@barbercue/shared';
import type * as DocumentPickerModule from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { apiFetch, ApiError } from '../../lib/api';
import { contactFileToList, hasAcceptedExtension, MAX_FILE_BYTES } from '../../lib/contact-file';
import { useLanguage } from '../../lib/language-context';
import { hasExpoNativeModule } from '../../lib/native-availability';
import type { ShopLink } from '../../lib/shop-link';
import { whatsappLink } from '../../lib/whatsapp';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { ActionPill, Button, Card, InlineError } from '../ui';
import { hiText } from '../../lib/hi-text';

const EN = {
  title: 'Your existing customers',
  about: 'Add the customers your shop had before FastQue. They are then marked as existing, and everyone else is shown as new. Only you can see this list. FastQue contacts nobody on it; you can invite each person from your own WhatsApp.',
  phone: 'Phone number',
  name: 'Name (optional)',
  add: 'Add',
  many: 'Add many at once',
  invite: 'Invite',
  invited: 'Invited',
  open: 'Add or view the list',
  close: 'Close',
  hint: `One person per line: phone number, then a comma and the name if you want. Up to ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} at a time.`,
  file: 'Import a contacts file (.csv, .txt, .vcf)',
  check: 'Check',
  save: (n: number) => `Save ${n}`,
  empty: 'Add at least one phone number.',
  tooMany: `Add at most ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} numbers at a time.`,
  failed: 'Something went wrong. Please try again.',
  badFile: 'No phone numbers could be read. Use a .csv, .txt or .vcf file up to 512 KB.',
  read: (n: number) => `Numbers read from the file: ${n}. Review the list, then press Check.`,
  willAdd: (n: number) => `To be added: ${n}`,
  saved: (n: number) => `Saved: ${n}`,
  already: (n: number) => `Already on your list: ${n}`,
  repeated: (n: number) => `Repeated: ${n}`,
  invalid: (n: number) => `Not a valid number, left out: ${n}`,
  remove: 'Remove',
  cancel: 'Cancel',
  removeAsk: (who: string) => `Remove ${who} from your list?`,
  more: 'Show more',
};
const HI: typeof EN = {
  title: 'आपके पुराने ग्राहक',
  about: 'FastQue से पहले के अपने ग्राहक जोड़ें। वे पुराने ग्राहक दिखेंगे और बाकी सभी नए। यह सूची सिर्फ़ आप देख सकते हैं। FastQue इसमें किसी से संपर्क नहीं करता; आप अपने WhatsApp से हर एक को बुला सकते हैं।',
  open: 'सूची जोड़ें या देखें',
  close: 'बंद करें',
  phone: 'फ़ोन नंबर',
  name: 'नाम (चाहें तो)',
  add: 'जोड़ें',
  many: 'एक साथ कई जोड़ें',
  invite: 'बुलाएँ',
  invited: 'बुलावा भेजा',
  hint: `हर लाइन में एक व्यक्ति: फ़ोन नंबर, फिर चाहें तो कॉमा और नाम। एक बार में ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} तक।`,
  file: 'संपर्क फ़ाइल जोड़ें (.csv, .txt, .vcf)',
  check: 'जाँचें',
  save: (n) => `${n} सेव करें`,
  empty: 'कम से कम एक फ़ोन नंबर जोड़ें।',
  tooMany: `एक बार में ज़्यादा से ज़्यादा ${KNOWN_CUSTOMERS_MAX_PER_REQUEST} नंबर जोड़ें।`,
  failed: 'कुछ गड़बड़ हुई। कृपया दोबारा कोशिश करें।',
  badFile: 'कोई फ़ोन नंबर नहीं पढ़ा जा सका। 512 KB तक की .csv, .txt या .vcf फ़ाइल चुनें।',
  read: (n) => `फ़ाइल से पढ़े गए नंबर: ${n}। सूची देख लें, फिर जाँचें दबाएँ।`,
  willAdd: (n) => `जोड़े जाएँगे: ${n}`,
  saved: (n) => `सेव हुए: ${n}`,
  already: (n) => `सूची में पहले से: ${n}`,
  repeated: (n) => `दोहराए गए: ${n}`,
  invalid: (n) => `सही नंबर नहीं, छोड़े गए: ${n}`,
  remove: 'हटाएँ',
  cancel: 'रद्द करें',
  removeAsk: (who) => `${who} को अपनी सूची से हटाएँ?`,
  more: 'और दिखाएँ',
};

// Loaded only on a binary that contains the native picker (see lib/native-availability.ts).
function loadDocumentPicker(): typeof DocumentPickerModule | null {
  if (!hasExpoNativeModule('ExpoDocumentPicker')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-document-picker') as typeof DocumentPickerModule;
  } catch {
    return null;
  }
}

/**
 * Issue DropBox #11, same as apps/web/components/dashboard/KnownCustomersPanel.tsx: the owner adds the customers the shop
 * already had, so Customers can show who is existing and who is new from FastQue. One person at a time, or a whole list
 * (check first, then save). FastQue contacts nobody; the shop can open a ready WhatsApp invitation for each person.
 */
export function KnownCustomersPanel({ salonId, shop = null, onChanged }: { salonId: string; shop?: ShopLink | null; onChanged: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const l = readsHindi(language) ? hiText(HI) : EN;
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.knownCustomers}`;
  const [page, setPage] = useState<KnownCustomersPageDto | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [many, setMany] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KnownCustomersImportResultDto | null>(null);
  const [fileCount, setFileCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset = 0) => {
      try {
        const next = await apiFetch<KnownCustomersPageDto>(`${base}?offset=${offset}`);
        setPage((old) => (offset > 0 && old ? { ...next, items: [...old.items, ...next.items] } : next));
      } catch {
        // An older server without this list, or no connection: the panel stays hidden until it can be read.
        if (offset === 0) setPage(null);
      }
    },
    [base],
  );
  useEffect(() => { void load(); }, [load]);

  const send = async (contacts: KnownCustomersImportInput['contacts'], save: boolean): Promise<KnownCustomersImportResultDto | null> => {
    setError(null); setResult(null); setFileCount(0);
    if (contacts.length === 0) { setError(l.empty); return null; }
    if (contacts.length > KNOWN_CUSTOMERS_MAX_PER_REQUEST) { setError(l.tooMany); return null; }
    setBusy(true);
    try {
      const answer = await apiFetch<KnownCustomersImportResultDto>(base, { method: 'POST', body: JSON.stringify({ contacts, save }) });
      setResult(answer);
      if (answer.saved) { await load(); onChanged(); }
      return answer;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : l.failed);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (save: boolean) => {
    if ((await send(parseKnownCustomerLines(text), save))?.saved) setText('');
  };

  const addOne = async () => {
    const answer = await send(phone.trim() ? [{ phone: phone.trim(), ...(name.trim() ? { name: name.trim() } : {}) }] : [], true);
    if (answer && answer.invalid.length === 0) { setPhone(''); setName(''); }
  };

  // WhatsApp opens with the message ready; the shop presses send there itself.
  const invite = (k: KnownCustomersPageDto['items'][number], link: ShopLink) => {
    void Linking.openURL(whatsappLink(joinWhatsAppText(language, { customerName: k.name, shopName: link.name, url: link.url }), k.phone))
      .then(() => {
        const invitedAt = new Date().toISOString();
        setPage((p) => p && { ...p, items: p.items.map((x) => (x.id === k.id ? { ...x, invitedAt } : x)) });
        return apiFetch(`${base}/${k.id}/${DASHBOARD_PATHS.invited}`, { method: 'POST' });
      })
      .catch(() => undefined);
  };

  const importFile = async () => {
    const picker = loadDocumentPicker();
    if (!picker) return;
    setError(null); setResult(null); setFileCount(0);
    try {
      const picked = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
      const file = picked.canceled ? undefined : picked.assets?.[0];
      if (!file) return;
      const name = file.name ?? 'contacts';
      if (!hasAcceptedExtension(name) || (typeof file.size === 'number' && file.size > MAX_FILE_BYTES)) { setError(l.badFile); return; }
      const read = contactFileToList(await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.UTF8 }), name);
      if (read.found === 0) { setError(l.badFile); return; }
      setText(read.text);
      setFileCount(read.found);
    } catch {
      setError(l.badFile);
    }
  };

  const remove = (id: string, who: string) =>
    Alert.alert(l.removeAsk(who), undefined, [
      { text: l.cancel, style: 'cancel' },
      {
        text: l.remove,
        style: 'destructive',
        onPress: () => {
          apiFetch(`${base}/${id}`, { method: 'DELETE' })
            .then(() => load())
            .then(onChanged)
            .catch((err: unknown) => setError(err instanceof ApiError ? err.message : l.failed));
        },
      },
    ]);

  if (!page) return null;
  return (
    <Card>
      <Text style={styles.heading}>{`${l.title} (${page.total})`}</Text>
      <Text style={styles.muted}>{l.about}</Text>
      <Button title={open ? l.close : l.open} variant="outline" onPress={() => setOpen(!open)} />
      {open && (
        <>
          <TextInput accessibilityLabel={l.phone} placeholder={l.phone} placeholderTextColor={styles.muted.color} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={32} style={styles.field} />
          <TextInput accessibilityLabel={l.name} placeholder={l.name} placeholderTextColor={styles.muted.color} value={name} onChangeText={setName} maxLength={60} style={styles.field} />
          <Button title={l.add} onPress={() => void addOne()} disabled={busy || !phone.trim()} loading={busy} />
          <Button title={many ? l.close : l.many} variant="outline" onPress={() => setMany(!many)} style={styles.gap} />
          {many && <Text style={styles.muted}>{l.hint}</Text>}
          {many && hasExpoNativeModule('ExpoDocumentPicker') ? <Button title={l.file} variant="outline" onPress={() => void importFile()} /> : null}
          {many && <TextInput
            accessibilityLabel={l.title}
            value={text}
            onChangeText={(v) => { setText(v); setResult(null); }}
            placeholder="98765 43210, Asha Rao"
            multiline
            autoCorrect={false}
            autoCapitalize="none"
            style={styles.input}
          />}
          {fileCount > 0 && <Text style={styles.muted}>{l.read(fileCount)}</Text>}
          {many && <Button title={l.check} variant="outline" onPress={() => void submit(false)} disabled={busy} loading={busy} />}
          {result && (
            <View accessibilityLiveRegion="polite">
              <Text style={styles.strong}>{result.saved ? l.saved(result.added) : l.willAdd(result.added)}</Text>
              {result.alreadyOnList > 0 && <Text style={styles.muted}>{l.already(result.alreadyOnList)}</Text>}
              {result.repeatedInList > 0 && <Text style={styles.muted}>{l.repeated(result.repeatedInList)}</Text>}
              {result.invalid.length > 0 && <Text style={styles.muted}>{l.invalid(result.invalid.length)}</Text>}
            </View>
          )}
          {result && !result.saved && result.added > 0 && <Button title={l.save(result.added)} onPress={() => void submit(true)} disabled={busy} />}
          {!!error && <InlineError message={error} />}
          {page.items.map((k) => (
            <View key={k.id} style={styles.item}>
              <View style={styles.flex}>
                <Text style={styles.strong}>{k.name ?? k.phone}</Text>
                {k.name ? <Text style={styles.muted}>{k.phone}</Text> : null}
                {k.invitedAt ? <Text style={styles.done}>{l.invited}</Text> : null}
              </View>
              {shop && <ActionPill kind="whatsapp" compact title={l.invite} onPress={() => invite(k, shop)} />}
              <Pressable accessibilityRole="button" accessibilityLabel={`${l.remove} ${k.name ?? k.phone}`} hitSlop={12} onPress={() => remove(k.id, k.name ?? k.phone)}>
                <Text style={styles.remove}>{l.remove}</Text>
              </Pressable>
            </View>
          ))}
          {page.nextOffset !== null && <Button title={l.more} variant="outline" onPress={() => void load(page.nextOffset ?? 0)} />}
        </>
      )}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  heading: { fontFamily: font.bodyBold, color: color.ink, fontSize: fontSize.base, marginVertical: space[1] },
  muted: { fontFamily: font.bodyRegular, color: color.muted, fontSize: fontSize.xs, marginVertical: space[1] },
  strong: { fontFamily: font.bodySemiBold, color: color.ink, fontSize: fontSize.sm },
  done: { fontFamily: font.bodySemiBold, color: color.success, fontSize: fontSize.xs },
  gap: { marginTop: space[2] },
  field: { minHeight: 48, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, borderRadius: radius.sm, paddingHorizontal: space[3], marginBottom: space[2], color: color.ink, fontFamily: font.bodyRegular },
  remove: { fontFamily: font.bodySemiBold, color: color.accent, fontSize: fontSize.sm },
  input: { minHeight: 110, textAlignVertical: 'top', borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, borderRadius: radius.sm, padding: space[3], color: color.ink, fontFamily: font.bodyRegular, marginVertical: space[2] },
  item: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, paddingVertical: space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.border },
  flex: { flex: 1 },
});

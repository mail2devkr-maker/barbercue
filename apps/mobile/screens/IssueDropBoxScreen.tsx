import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  PROBLEM_REPORT_IMAGE_MAX_BYTES,
  PROBLEM_REPORT_MAX_IMAGES,
  PROBLEM_REPORT_PATHS as P,
  PROBLEM_REPORT_STATUS_LABEL,
  type ProblemReportDto,
} from '@barbercue/shared';
import { apiFetch, apiUploadImage, ApiError, NativeUploadError } from '../lib/api';
import { newIdempotencyKey } from '../lib/idempotency';
import { font, fontSize, radius, space } from '../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';
import { Button, Card, Screen } from '../components/ui';

type Picked = { uri: string; mimeType: string; name: string };

const STATUS_TONE: Record<string, string> = {
  NEW: '#b3261e',
  IN_REVIEW: '#4338ca',
  FIXED: '#137333',
  NOT_VALID: '#555555',
  CLOSED: '#555555',
  WAITING_FOR_OWNER: '#a15c00',
  PLANNED: '#a15c00',
};

function errorText(e: unknown): string {
  return e instanceof ApiError || e instanceof NativeUploadError ? e.message : 'Something went wrong. Please try again.';
}

/** FastQue Issue DropBox — the same reports as fastque.com/issue-dropbox, from inside the app. */
export default function IssueDropBoxScreen() {
  const styles = useThemedStyles(makeStyles);
  const [text, setText] = useState('');
  const draftKey = useRef(newIdempotencyKey());
  const [images, setImages] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<ProblemReportDto[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reply, setReply] = useState('');

  const load = useCallback(async () => {
    try {
      setMine(await apiFetch<ProblemReportDto[]>(`${P.root}/${P.mine}`));
    } catch {
      setMine([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function pick() {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Photos', 'Allow photo access to attach a screenshot.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: PROBLEM_REPORT_MAX_IMAGES - images.length,
      quality: 0.7,
    });
    if (res.canceled) return;
    const next = [...images];
    for (const a of res.assets) {
      if (next.length >= PROBLEM_REPORT_MAX_IMAGES) break;
      if (a.fileSize && a.fileSize > PROBLEM_REPORT_IMAGE_MAX_BYTES) {
        setError('One screenshot is bigger than 5 MB and was skipped.');
        continue;
      }
      const mimeType = a.mimeType ?? 'image/jpeg';
      next.push({ uri: a.uri, mimeType, name: a.fileName ?? `screenshot-${next.length + 1}.${mimeType.includes('png') ? 'png' : 'jpg'}` });
    }
    setImages(next);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Plain JSON first, then each screenshot through the native uploader: React Native's fetch
      // with FormData file parts fails on Android and showed "You're offline" (Issue DropBox #5).
      const created = await apiFetch<ProblemReportDto>(P.root, {
        method: 'POST',
        body: JSON.stringify({ description: text.trim(), platform: 'app' }),
        // One key per draft: a retried or double-tapped "Drop issue" never creates the issue twice.
        headers: { 'Idempotency-Key': draftKey.current },
      });
      draftKey.current = newIdempotencyKey();
      let attached = 0;
      let uploadError: unknown = null;
      for (const img of images) {
        try {
          await apiUploadImage<ProblemReportDto>(`${P.root}/${P.mine}/${created.id}/${P.images}`, {
            uri: img.uri,
            name: img.name,
            type: img.mimeType,
          });
          attached += 1;
        } catch (e) {
          uploadError = e;
          break;
        }
      }
      setNotice(`Issue #${created.number} was dropped in the FastQue Issue DropBox.`);
      if (uploadError) {
        setError(`${attached} of ${images.length} screenshots attached. ${errorText(uploadError)}`);
      }
      setText('');
      setImages([]);
      setOpen(created.id);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(id: string) {
    if (!reply.trim()) return;
    try {
      const updated = await apiFetch<ProblemReportDto>(`${P.root}/${P.mine}/${id}/${P.messages}`, {
        method: 'POST',
        body: JSON.stringify({ body: reply.trim() }),
      });
      setMine((cur) => cur?.map((r) => (r.id === id ? updated : r)) ?? null);
      setReply('');
    } catch (e) {
      Alert.alert('Reply', errorText(e));
    }
  }

  return (
    <Screen>
      <Text style={styles.title}>FastQue Issue DropBox</Text>
      <Text style={styles.lead}>Drop any problem you find in FastQue here. The team checks every issue and replies here.</Text>

      <Card style={styles.card}>
        <Text style={styles.label}>What happened?</Text>
        <TextInput
          style={styles.input}
          multiline
          maxLength={3000}
          value={text}
          onChangeText={(value) => {
            setText(value);
            draftKey.current = newIdempotencyKey();
          }}
          placeholder="Which page, what you did, and what happened"
          placeholderTextColor="#8a8580"
          accessibilityLabel="Describe the problem"
        />
        <View style={styles.thumbs}>
          {images.map((img, i) => (
            <Pressable key={img.uri} onPress={() => setImages(images.filter((_, j) => j !== i))} accessibilityLabel={`Remove screenshot ${i + 1}`}>
              <Image source={{ uri: img.uri }} style={styles.thumb} />
              <Text style={styles.remove}>✕</Text>
            </Pressable>
          ))}
        </View>
        <Button
          title={`Add screenshot (${images.length}/${PROBLEM_REPORT_MAX_IMAGES})`}
          variant="outline"
          onPress={() => void pick()}
          disabled={images.length >= PROBLEM_REPORT_MAX_IMAGES}
        />
        <Button title={busy ? 'Sending…' : 'Drop issue'} onPress={() => void submit()} loading={busy} disabled={text.trim().length < 10} style={styles.gap} />
        {text.trim().length > 0 && text.trim().length < 10 && <Text style={styles.muted}>Please write at least 10 characters.</Text>}
        {error && <Text style={styles.error}>{error}</Text>}
        {notice && <Text style={styles.ok}>{notice}</Text>}
      </Card>

      <Text style={styles.subtitle}>My issues</Text>
      {mine === null && <Text style={styles.muted}>Loading…</Text>}
      {mine?.length === 0 && <Text style={styles.muted}>You have not dropped any issue yet.</Text>}
      {mine?.map((r) => (
        <Card key={r.id} style={styles.card}>
          <Pressable onPress={() => setOpen(open === r.id ? null : r.id)} style={styles.head} accessibilityRole="button">
            <Text style={styles.num}>#{r.number}</Text>
            <Text style={styles.preview} numberOfLines={open === r.id ? undefined : 1}>{r.description}</Text>
            <Text style={[styles.status, { color: STATUS_TONE[r.status] ?? '#555' }]}>{PROBLEM_REPORT_STATUS_LABEL[r.status]}</Text>
          </Pressable>
          {open === r.id && (
            <View style={styles.gap}>
              {r.messages.length === 0 && <Text style={styles.muted}>No replies yet. The FastQue team will reply here.</Text>}
              {r.messages.map((m) => (
                <View key={m.id} style={[styles.msg, m.from === 'FASTQUE' ? styles.msgTeam : styles.msgMe]}>
                  <Text style={styles.msgWho}>{m.from === 'FASTQUE' ? 'FastQue team' : 'You'}</Text>
                  <Text style={styles.msgBody}>{m.body}</Text>
                </View>
              ))}
              <TextInput style={[styles.input, styles.replyInput]} multiline maxLength={2000} value={reply} onChangeText={setReply} placeholder="Add more details or reply…" placeholderTextColor="#8a8580" />
              <Button title="Send" variant="outline" onPress={() => void sendReply(r.id)} disabled={!reply.trim()} />
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) =>
  StyleSheet.create({
    title: { fontFamily: font.displaySemiBold, fontSize: fontSize.xl, color: color.ink, marginBottom: space[2] },
    subtitle: { fontFamily: font.bodyBold, fontSize: fontSize.lg, color: color.ink, marginTop: space[4], marginBottom: space[2] },
    lead: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted, marginBottom: space[3] },
    card: { marginBottom: space[3], gap: space[2] },
    label: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: color.ink },
    input: { minHeight: 110, borderWidth: 1, borderColor: color.border, borderRadius: radius.sm, padding: space[3], color: color.ink, fontFamily: font.bodyRegular, fontSize: fontSize.base, textAlignVertical: 'top' },
    replyInput: { minHeight: 60 },
    thumbs: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
    thumb: { width: 72, height: 72, borderRadius: radius.sm },
    remove: { position: 'absolute', top: 2, right: 6, color: '#fff', fontFamily: font.bodyBold, textShadowColor: '#000', textShadowRadius: 3 },
    gap: { marginTop: space[2], gap: space[2] },
    muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted },
    error: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: '#b3261e' },
    ok: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: '#137333' },
    head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    num: { fontFamily: font.bodyBold, color: color.ink },
    preview: { flex: 1, fontFamily: font.bodyRegular, color: color.ink },
    status: { fontFamily: font.bodyBold, fontSize: fontSize.xs },
    msg: { padding: space[2], borderRadius: radius.sm, maxWidth: '90%' },
    msgMe: { alignSelf: 'flex-end', backgroundColor: '#eef2ff' },
    msgTeam: { alignSelf: 'flex-start', backgroundColor: '#e6f4ea' },
    msgWho: { fontFamily: font.bodyBold, fontSize: fontSize.xs, color: '#1f2937' },
    msgBody: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: '#1f2937' },
  });

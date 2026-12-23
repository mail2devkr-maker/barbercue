import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  createSalonPhotoSchema, DASHBOARD_PATHS, PhotoType, SALON_PHOTO_UPLOAD, SALON_VIDEO_UPLOAD, type PhotoDto, type SalonPhotoActivationReadinessDto, type SalonVideoDto,
  readsHindi,
} from '@barbercue/shared';
import { apiFetch, ApiError, apiUploadImage, NativeUploadError } from '../../lib/api';
import { ImageUploadPreparationError, uploadImageAsset } from '../../lib/image-upload';
import { useSalon } from '../../lib/salon-context';
import { useLanguage } from '../../lib/language-context';
import { radius, space } from '../../lib/theme';
import { EmptyState, SafeImage, Screen } from '../../components/ui';
import { base, Btn, Box, Chip, confirmAction, Input, Loading, Note, NoteHost, Row, Split, TopNote, Txt } from '../../components/owner/kit';
import { hiText } from '../../lib/hi-text';

type Asset = ImagePicker.ImagePickerAsset;
type QueueItem = { id: string; asset: Asset; status: 'pending' | 'uploading' | 'error'; problem: string | null; blocked: boolean };
const MAX_PHOTO_MB = Math.floor(SALON_PHOTO_UPLOAD.maxBytes / (1024 * 1024));
const { maxPerSalon, maxTotalBytes, allowedExtensions } = SALON_VIDEO_UPLOAD;
const MAX_VIDEO_MB = maxTotalBytes / (1024 * 1024);
/** Rounded up, so a file that is a little over the limit never reads as exactly the limit. */
export const mb = (bytes: number) => (Math.ceil((bytes / (1024 * 1024)) * 100) / 100).toFixed(2);

function photoProblem(a: Asset): string | null {
  // The picker converts HEIC to JPEG when it re-compresses; anything else unsupported is refused here.
  if (a.mimeType && !(SALON_PHOTO_UPLOAD.allowedMimeTypes as readonly string[]).includes(a.mimeType)) return 'Not a supported image (JPG, PNG or WebP).';
  if (a.fileSize && a.fileSize > SALON_PHOTO_UPLOAD.maxBytes) return `${(a.fileSize / (1024 * 1024)).toFixed(1)} MB — over the ${MAX_PHOTO_MB} MB limit.`;
  return null;
}
/** A courtesy check before uploading; the server checks the real content and the limits again. */
export function videoProblem(file: { name: string; size: number }, usedBytes: number): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!(allowedExtensions as readonly string[]).includes(extension)) return 'That file is not a supported video. Please choose an MP4, MOV or WebM video.';
  if (usedBytes + file.size > maxTotalBytes) {
    return usedBytes === 0
      ? `That video is ${mb(file.size)} MB. Your videos can be up to ${MAX_VIDEO_MB} MB in total, so please choose a shorter or smaller one.`
      : `That video is ${mb(file.size)} MB, but all your videos together can be up to ${MAX_VIDEO_MB} MB. Remove one or choose a smaller video.`;
  }
  return null;
}
const reason = (e: unknown, fallback: string) =>
  e instanceof ApiError || e instanceof ImageUploadPreparationError || e instanceof NativeUploadError ? e.message : fallback;

/** The website's "Photos & Videos" page in the app: same records, limits and server rules. */
export default function OwnerPhotosVideosScreen() {
  const { selectedSalonId } = useSalon();
  const { language } = useLanguage();
  const [round, setRound] = useState(0);
  if (!selectedSalonId) return <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={readsHindi(language) ? hiText('दुकान चुनें') : 'Select a shop'} /></Screen>;
  return (
    <NoteHost>
    <Screen scroll edges={['bottom']} contentStyle={base.page} refreshing={false} onRefresh={() => setRound((n) => n + 1)}>
      <View style={base.gap}>
        <Photos key={`p${selectedSalonId}${round}`} salonId={selectedSalonId} />
        <Videos key={`v${selectedSalonId}${round}`} salonId={selectedSalonId} />
      </View>
    </Screen>
    </NoteHost>
  );
}

type ReadinessDto = Pick<SalonPhotoActivationReadinessDto, 'required' | 'current' | 'ready' | 'grandfathered'>;
/** The server's count of photos needed before a new shop can open. Nothing is shown when it cannot answer. */
function Readiness({ salonId, count }: { salonId: string; count: number }) {
  const [r, setR] = useState<ReadinessDto | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<ReadinessDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.photoReadiness}`).then((x) => { if (alive) setR(x); }).catch(() => undefined);
    return () => { alive = false; };
  }, [salonId, count]);
  if (!r || typeof r.required !== 'number' || typeof r.current !== 'number') return null;
  const missing = Math.max(r.required - r.current, 0);
  const title = r.grandfathered ? 'Your shop is already open' : `${Math.min(r.current, r.required)} of ${r.required} photos added`;
  const body = r.grandfathered ? 'The three-photo rule only applies to shops opening for the first time, so it does not apply to yours. More good photos still help customers choose you.'
    : r.ready ? 'You have enough photos to open your shop. You can add more at any time.'
      : `Add ${missing} more ${missing === 1 ? 'photo' : 'photos'} before you open your shop. Each photo needs its own web address or upload, so the same image added twice counts once.`;
  return <Note tone={r.ready && !r.grandfathered ? 'good' : r.ready || r.grandfathered ? 'info' : 'bad'} text={`${title}\n${body}`} />;
}

function Photos({ salonId }: { salonId: string }) {
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const path = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.photos}`;
  const [photos, setPhotos] = useState<PhotoDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [cover, setCover] = useState<Asset | null>(null);
  const [byLink, setByLink] = useState(false);
  const [coverLink, setCoverLink] = useState('');
  const [alt, setAlt] = useState('');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [galleryLink, setGalleryLink] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const nextId = useRef(0);

  useEffect(() => {
    let alive = true;
    apiFetch<PhotoDto[]>(path)
      .then((list) => { if (alive) setPhotos(list); })
      .catch((e: unknown) => { if (alive) setError(reason(e, 'Could not load your photos.')); });
    return () => { alive = false; };
  }, [path]);

  const created = useCallback((p: PhotoDto) => {
    // The server turns the previous cover into a gallery photo; show the same here.
    setPhotos((now) => [...(now ?? []).map((x) => (p.type === PhotoType.COVER && x.type === PhotoType.COVER ? { ...x, type: PhotoType.GALLERY } : x)), p]);
  }, []);
  /** One change at a time: a double tap must never add the same photo twice. */
  const once = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    setDone(null);
    try { await fn(); } finally { working.current = false; setBusy(false); }
  };

  const pick = async (from: 'library' | 'camera', many: number): Promise<Asset[]> => {
    setError(null);
    setDone(null);
    try {
      const allowed = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!allowed.granted) {
        setError(from === 'camera' ? 'Allow camera access in your phone settings to take a photo.' : 'Allow photo access in your phone settings to choose photos.');
        return [];
      }
      const r = from === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: many > 1, selectionLimit: many, orderedSelection: many > 1 });
      return r.canceled ? [] : r.assets;
    } catch {
      setError(from === 'camera' ? 'The camera could not be opened.' : 'Your photos could not be opened.');
      return [];
    }
  };
  const upload = (asset: Asset, type: PhotoType, altText?: string) =>
    uploadImageAsset(asset, 'photo.jpg', (f) => apiUploadImage<PhotoDto>(`${path}/${DASHBOARD_PATHS.photoUpload}`, f, { type, ...(altText ? { altText } : {}) }));

  const chooseCover = async (from: 'library' | 'camera') => {
    const [a] = await pick(from, 1);
    if (!a) return;
    const bad = photoProblem(a);
    setError(bad ? `That file isn’t usable: ${bad}` : null);
    setCover(bad ? null : a);
  };
  const saveCover = () => once(async () => {
    try {
      if (byLink) {
        const parsed = createSalonPhotoSchema.safeParse({ url: coverLink.trim(), altText: alt.trim() || undefined, type: PhotoType.COVER });
        if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Please check the photo link.'); return; }
        created(await apiFetch<PhotoDto>(path, { method: 'POST', body: JSON.stringify(parsed.data) }));
      } else {
        if (!cover) { setError('Please choose a photo to upload.'); return; }
        created(await upload(cover, PhotoType.COVER, alt.trim()));
      }
      setCover(null); setCoverLink(''); setAlt('');
      setDone('Cover photo updated.');
    } catch (e) {
      setError(reason(e, 'Could not upload that photo. Please try again.'));
    }
  });

  const addToQueue = async (from: 'library' | 'camera') => {
    const room = SALON_PHOTO_UPLOAD.maxBatchCount - queue.length;
    const picked = await pick(from, Math.max(room, 1));
    if (!picked.length) return;
    const taken = picked.slice(0, room);
    setQueue((q) => [...q, ...taken.map((asset) => {
      const problem = photoProblem(asset);
      nextId.current += 1;
      return { id: `q${nextId.current}`, asset, status: 'pending' as const, problem, blocked: !!problem };
    })]);
    if (taken.length < picked.length) setError(`Only added ${taken.length} of ${picked.length} photos — a batch can hold up to ${SALON_PHOTO_UPLOAD.maxBatchCount} at once. Upload this batch first, then add the rest.`);
  };
  const patch = (id: string, p: Partial<QueueItem>) => setQueue((q) => q.map((x) => (x.id === id ? { ...x, ...p } : x)));
  /** One after another, so the photos appear in the order they were chosen and one bad file never stops the rest. */
  const uploadItems = (items: QueueItem[]) => once(async () => {
    let added = 0;
    for (const item of items) {
      patch(item.id, { status: 'uploading', problem: null });
      try {
        created(await upload(item.asset, PhotoType.GALLERY));
        added += 1;
        setQueue((q) => q.filter((x) => x.id !== item.id));
      } catch (e) {
        patch(item.id, { status: 'error', problem: reason(e, 'Upload failed. Please try again.') });
      }
    }
    if (added) setDone(`Added ${added} photo${added === 1 ? '' : 's'} to your gallery.`);
  });
  const addGalleryLink = () => once(async () => {
    const parsed = createSalonPhotoSchema.safeParse({ url: galleryLink.trim(), type: PhotoType.GALLERY });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Please check the photo link.'); return; }
    try {
      created(await apiFetch<PhotoDto>(path, { method: 'POST', body: JSON.stringify(parsed.data) }));
      setGalleryLink('');
      setDone('Photo added to your gallery.');
    } catch (e) {
      setError(reason(e, 'Could not add that photo.'));
    }
  });
  const remove = (p: PhotoDto) => confirmAction('Remove this photo from your shop? This only removes this photo record.', () => void once(async () => {
    try {
      await apiFetch(`${path}/${p.id}`, { method: 'DELETE' });
      setPhotos((now) => (now ?? []).filter((x) => x.id !== p.id));
    } catch (e) {
      setError(reason(e, 'Could not remove that photo.'));
    }
  }), 'Remove', 'Keep');

  const now = photos?.find((p) => p.type === PhotoType.COVER) ?? null;
  const ready = queue.filter((q) => q.status === 'pending' && !q.blocked);
  const full = queue.length >= SALON_PHOTO_UPLOAD.maxBatchCount;
  return (
    <>
      <TopNote text={error ?? done} tone={error ? 'bad' : 'good'} />
      <Readiness salonId={salonId} count={photos?.length ?? 0} />
      <Box>
        <Txt kind="h2">{hi ? hiText('कवर फ़ोटो') : 'Cover photo'}</Txt>
        <Txt kind="muted">One photo, shown first everywhere your shop appears. Uploading a new one replaces it.</Txt>
        <SafeImage url={cover?.uri ?? now?.url ?? null} alt={cover ? 'Preview of the photo you selected' : now?.altText ?? "Your shop's cover photo"} style={s.cover} />
        <Row>
          <Btn label="Upload photo" kind={byLink ? 'ghost' : 'primary'} disabled={busy} onPress={() => { setByLink(false); void chooseCover('library'); }} />
          <Btn label="📷 Take a photo" disabled={busy} a11y="Take a cover photo" onPress={() => { setByLink(false); void chooseCover('camera'); }} />
          <Btn label="Paste photo link" kind={byLink ? 'primary' : 'ghost'} disabled={busy} onPress={() => { setByLink(true); setCover(null); }} />
        </Row>
        {!byLink && <Txt kind="muted">JPG, PNG or WebP, up to {MAX_PHOTO_MB} MB.</Txt>}
        {byLink && <Input label="Photo link" value={coverLink} onChange={setCoverLink} keyboard="url" placeholder="https://…" />}
        {(byLink || cover) && (
          <>
            <Input label="Describe the photo (optional)" value={alt} onChange={setAlt} max={200} placeholder="The front of your shop" />
            <Row>
              <Btn label={busy ? 'Saving…' : 'Set cover photo'} kind="primary" disabled={busy || (byLink && !coverLink.trim())} onPress={() => void saveCover()} />
              {cover && <Btn label="Cancel" disabled={busy} onPress={() => setCover(null)} />}
            </Row>
          </>
        )}
      </Box>

      <Box>
        <Txt kind="h2">{hi ? hiText('गैलरी') : 'Gallery'}</Txt>
        <Txt kind="muted">Add up to {SALON_PHOTO_UPLOAD.maxBatchCount} photos at once — from your phone or straight from the camera — review them below, then upload the batch.</Txt>
        <Row>
          <Btn label="Choose photos" disabled={busy || full} onPress={() => void addToQueue('library')} />
          <Btn label="📷 Take a photo" disabled={busy || full} a11y="Take a gallery photo" onPress={() => void addToQueue('camera')} />
        </Row>
        <Txt kind="muted">JPG, PNG or WebP, up to {MAX_PHOTO_MB} MB each. {queue.length}/{SALON_PHOTO_UPLOAD.maxBatchCount} queued.</Txt>
        {queue.map((q) => (
          <View key={q.id} style={s.queued}>
            <SafeImage url={q.asset.uri} alt="Photo waiting to be uploaded" style={s.thumb} />
            <View style={[base.grow, base.gap]}>
              <Txt kind={q.problem ? 'strong' : 'muted'}>{q.status === 'uploading' ? 'Uploading…' : q.problem ?? 'Ready to upload'}</Txt>
              <Row>
                {q.status === 'error' && <Btn label="Retry" disabled={busy} onPress={() => void uploadItems([q])} />}
                {q.status !== 'uploading' && <Btn label="Remove" disabled={busy} onPress={() => setQueue((all) => all.filter((x) => x.id !== q.id))} />}
              </Row>
            </View>
          </View>
        ))}
        {queue.length > 0 && <Btn label={busy ? 'Uploading…' : `Upload All (${ready.length})`} kind="primary" disabled={busy || !ready.length} onPress={() => void uploadItems(ready)} />}
        <Input label="Or paste a photo link" value={galleryLink} onChange={setGalleryLink} keyboard="url" placeholder="https://…" hint="Use a direct https link to an image. Google Business or Instagram share-page links may not work." />
        <Row><Btn label="Add link" disabled={busy || !galleryLink.trim()} onPress={() => void addGalleryLink()} /></Row>
      </Box>

      <Txt kind="muted">Photos from Instagram or Facebook? FastQue is not connected to your social accounts, so it cannot import them for you. Save the photo to your phone, then choose it above. Only photos you own or have permission to use should be added.</Txt>

      <Txt kind="h2">{hi ? hiText('आपकी फ़ोटो') : 'Your photos'}</Txt>
      {photos === null && !error && <Loading />}
      {photos?.length === 0 && <Txt kind="muted">No photos yet. Set your cover photo above.</Txt>}
      <View style={s.grid}>
        {[...(photos ?? [])].sort((a, b) => Number(b.type === PhotoType.COVER) - Number(a.type === PhotoType.COVER)).map((p) => (
          <Box key={p.id} style={s.tile}>
            <SafeImage url={p.url} alt={p.altText ?? 'Shop photo'} style={s.photo} />
            <Row><Chip text={p.type === PhotoType.COVER ? 'Cover' : 'Gallery'} tone={p.type === PhotoType.COVER ? 'ok' : 'plain'} /></Row>
            <Btn label="Remove" disabled={busy} onPress={() => remove(p)} />
          </Box>
        ))}
      </View>
    </>
  );
}

function Clip({ uri, label }: { uri: string; label: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls contentFit="contain" style={s.video} accessibilityLabel={label} />;
}

function Videos({ salonId }: { salonId: string }) {
  const { language } = useLanguage();
  const path = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.videos}`;
  const [videos, setVideos] = useState<SalonVideoDto[] | null>(null);
  const [chosen, setChosen] = useState<{ uri: string; name: string; type: string; size: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch<SalonVideoDto[]>(path)
      .then((list) => { if (alive) setVideos(list); })
      .catch((e: unknown) => { if (alive) setError(reason(e, 'Could not load your videos.')); });
    return () => { alive = false; };
  }, [path]);

  const used = (videos ?? []).reduce((n, v) => n + v.sizeBytes, 0);
  const full = (videos?.length ?? 0) >= maxPerSalon;
  const choose = async () => {
    setError(null);
    setDone(null);
    try {
      const allowed = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!allowed.granted) { setError('Allow photo and video access in your phone settings to choose a video.'); return; }
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      const name = a.fileName || a.uri.split(/[\\/]/).pop() || 'video.mp4';
      const problem = videoProblem({ name, size: a.fileSize ?? 0 }, used);
      setError(problem);
      setChosen(problem ? null : { uri: a.uri, name, type: a.mimeType ?? 'video/mp4', size: a.fileSize ?? 0 });
    } catch {
      setError('Your videos could not be opened.');
    }
  };
  const run = async (fn: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try { await fn(); } catch (e) { setError(reason(e, fallback)); } finally { setBusy(false); }
  };
  const upload = () => chosen && void run(async () => {
    const v = await apiUploadImage<SalonVideoDto>(path, chosen, {}, 'video');
    setVideos((now) => [...(now ?? []), v]);
    setChosen(null);
    setDone('Video added.');
  }, 'Could not upload that video. Please try again.');
  const remove = (v: SalonVideoDto) => confirmAction('Delete this video from your shop? This cannot be undone.', () => void run(async () => {
    await apiFetch(`${path}/${v.id}`, { method: 'DELETE' });
    setVideos((now) => (now ?? []).filter((x) => x.id !== v.id));
    setDone('Video deleted.');
  }, 'Could not delete that video.'), 'Delete', 'Keep');

  return (
    <Box>
      <Txt kind="h2">{readsHindi(language) ? hiText('वीडियो') : 'Videos'}</Txt>
      <Txt kind="muted">Add up to {maxPerSalon} short videos, {MAX_VIDEO_MB} MB in total. MP4, MOV or WebM. Customers see them on your public shop page.</Txt>
      <TopNote text={error ?? done} tone={error ? 'bad' : 'good'} />
      {videos === null && !error && <Loading />}
      {videos?.map((v, i) => (
        <View key={v.id} style={base.gap}>
          <Clip uri={v.url} label={`Shop video ${i + 1}`} />
          <Split><Txt kind="muted">Video {i + 1} · {mb(v.sizeBytes)} MB</Txt><Btn label="Delete" a11y={`Delete video ${i + 1}`} kind="danger" disabled={busy} onPress={() => remove(v)} /></Split>
        </View>
      ))}
      {chosen ? (
        <View style={base.gap}>
          <Clip key={chosen.uri} uri={chosen.uri} label="Preview of the video you selected" />
          <Txt kind="muted">{chosen.name}{chosen.size ? ` · ${mb(chosen.size)} MB` : ''}</Txt>
          <Row><Btn label={busy ? 'Uploading…' : 'Upload video'} kind="primary" disabled={busy} onPress={upload} /><Btn label="Cancel" disabled={busy} onPress={() => setChosen(null)} /></Row>
        </View>
      ) : (
        <Row><Btn label="Choose video" disabled={videos === null || full || busy} onPress={() => void choose()} /></Row>
      )}
      {videos && <Txt kind="muted">{videos.length} of {maxPerSalon} videos added, {mb(used)} of {MAX_VIDEO_MB} MB used.{full ? ' Delete one to add another.' : ''}</Txt>}
    </Box>
  );
}

const s = StyleSheet.create({
  cover: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 150, padding: space[2], gap: space[2] },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.sm },
  queued: { flexDirection: 'row', gap: space[3], alignItems: 'center' },
  thumb: { width: 84, height: 84, borderRadius: radius.sm },
  video: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: '#000', overflow: 'hidden' },
});

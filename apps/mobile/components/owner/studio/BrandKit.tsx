import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { AI_STUDIO_PATHS as P, type AiStudioBrandDto } from '@barbercue/shared';
import { apiFetch, apiUploadImage } from '../../../lib/api';
import { json, studioError, studioFile, studioPath } from '../../../lib/ai-studio';
import { uploadImageAsset } from '../../../lib/image-upload';
import { radius } from '../../../lib/theme';
import { SafeImage } from '../../ui';
import { Box, Btn, Facts, Field, Input, Row, TopNote, Txt } from '../kit';
import { useL } from './words';

const COLOURS = ['#E62E2E', '#FF7A1A', '#F2B705', '#2E8B78', '#3D7DCA', '#7C4DFF', '#E0457B', '#B99B6B', '#141414'];
export function Colours({ label, value, onChange, auto }: { label: string; value: string | null; onChange: (c: string | null) => void; auto: string }) {
  return (
    <Field label={label}>
      <Row>
        <Btn label={value ? auto : `✓ ${auto}`} onPress={() => onChange(null)} />
        {COLOURS.map((c) => <Pressable key={c} onPress={() => onChange(c)} accessibilityRole="button" accessibilityLabel={`${label} ${c}`} accessibilityState={{ selected: value === c }} style={[s.colour, { backgroundColor: c }, value === c && s.on]} />)}
      </Row>
    </Field>
  );
}

export function BrandKit({ salonId, brand, onChange }: { salonId: string; brand: AiStudioBrandDto; onChange: (b: AiStudioBrandDto) => void }) {
  const { hi, L } = useL();
  const [tagline, setTagline] = useState(brand.tagline);
  const [instagram, setInstagram] = useState(brand.instagram);
  const [colour, setColour] = useState(brand.accentColor);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);
  const run = async (fn: () => Promise<AiStudioBrandDto | null>) => {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const b = await fn();
      if (b) { onChange(b); setNote({ text: L('Saved.', 'सेव हो गया।'), tone: 'good' }); }
    } catch (e) { setNote({ text: studioError(e, hi), tone: 'bad' }); } finally { setBusy(false); }
  };
  const logo = () => run(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled) return null;
    return uploadImageAsset(r.assets[0], 'logo.png', (f) => apiUploadImage<AiStudioBrandDto>(studioPath(salonId, `${P.brand}/${P.logo}`), f));
  });
  return (
    <>
      <TopNote text={note?.text} tone={note?.tone} />
      <Box>
        <Txt kind="h2">{L('Used on every video', 'हर वीडियो में दिखेगा')}</Txt>
        <Facts rows={[[L('Salon', 'सैलून'), brand.salonName], [L('Phone', 'फ़ोन'), brand.phone ?? L('Hidden', 'छिपा हुआ')], [L('Address', 'पता'), brand.address]]} />
        {/* The link has no spaces, so beside its label it would run out of the card. */}
        <Txt kind="muted">{L('Booking link', 'बुकिंग लिंक')}: {brand.bookingUrl}</Txt>
        <Txt kind="muted">{L('These come from your shop page. Your phone number is shown only if customers may see it there.', 'ये आपकी दुकान के पेज से आते हैं। फ़ोन नंबर तभी दिखता है जब वह ग्राहकों को दिखाया जाता है।')}</Txt>
      </Box>
      <Box>
        <Txt kind="h2">{L('Logo', 'लोगो')}</Txt>
        {brand.logoUrl && <View style={s.logoBox}><SafeImage url={studioFile(brand.logoUrl)} alt={L('Your logo', 'आपका लोगो')} style={s.logo} resizeMode="contain" /></View>}
        <Row><Btn label={brand.logoUrl ? L('Change logo', 'लोगो बदलें') : L('Add logo', 'लोगो जोड़ें')} disabled={busy} onPress={() => void logo()} />
          {brand.logoUrl && <Btn label={L('Remove', 'हटाएँ')} disabled={busy} onPress={() => void run(() => apiFetch<AiStudioBrandDto>(studioPath(salonId, `${P.brand}/${P.logo}`), json('DELETE')))} />}</Row>
      </Box>
      <Box>
        <Colours label={L('Brand colour', 'ब्रांड का रंग')} value={colour} onChange={setColour} auto={L('Template’s own', 'टेम्पलेट वाला')} />
        <Input label={L('Tagline', 'टैगलाइन')} value={tagline} onChange={setTagline} max={60} />
        <Input label="Instagram" value={instagram} onChange={setInstagram} max={31} placeholder="@yoursalon" />
        <Btn kind="primary" label={busy ? L('Saving…', 'सेव हो रहा है…') : L('Save', 'सेव करें')} disabled={busy} onPress={() => void run(() => apiFetch<AiStudioBrandDto>(studioPath(salonId, P.brand), json('PATCH', { tagline, instagram, accentColor: colour })))} />
      </Box>
    </>
  );
}
const s = StyleSheet.create({
  colour: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: '#8884' },
  on: { borderWidth: 4, borderColor: '#888' },
  logoBox: { alignSelf: 'flex-start', backgroundColor: '#8882', borderRadius: radius.sm, padding: 8 },
  logo: { width: 140, height: 90 },
});

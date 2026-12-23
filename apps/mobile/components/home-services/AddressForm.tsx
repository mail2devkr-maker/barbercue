import type { TKey } from '../../lib/home';
import { useLang } from '../../lib/home';
import { Input } from '../owner/kit';
import { PIN } from './HomeUi';

export interface Addr { id: string; label: string; house: string; building: string | null; street: string | null; locality: string; landmark: string | null; city: string; state: string; postalCode: string }
export const EMPTY_ADDRESS = { label: 'HOME', house: '', building: '', street: '', locality: '', landmark: '', city: '', state: '', postalCode: '', accessNotes: '', contactPhone: '' };
export type AddressDraft = typeof EMPTY_ADDRESS;
export const addressReady = (a: AddressDraft) => !!a.house.trim() && !!a.locality.trim() && !!a.city.trim() && !!a.state.trim() && PIN.test(a.postalCode);
/** Only what was filled in; the server refuses empty fields. */
export const addressBody = (a: AddressDraft) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));

const FIELDS: [Exclude<keyof AddressDraft, 'label'>, TKey][] = [
  ['house', 'house'], ['building', 'building'], ['street', 'street'], ['locality', 'locality'], ['landmark', 'landmark'], ['city', 'city'], ['state', 'state'], ['postalCode', 'pincode'], ['accessNotes', 'access'], ['contactPhone', 'mobile'],
];
export function AddressForm({ value, onChange }: { value: AddressDraft; onChange: (a: AddressDraft) => void }) {
  const { t } = useLang();
  return (
    <>
      {FIELDS.map(([k, l]) => (
        <Input key={k} label={t(l)} value={value[k]} keyboard={k === 'postalCode' ? 'number-pad' : k === 'contactPhone' ? 'phone-pad' : undefined} max={k === 'postalCode' ? 6 : undefined}
          placeholder={k === 'contactPhone' ? '+919812345678' : undefined} onChange={(v) => onChange({ ...value, [k]: v })} />
      ))}
    </>
  );
}

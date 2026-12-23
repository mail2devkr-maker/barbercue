import * as Location from 'expo-location';

/** The phone's position, asked only when the person taps a button. null: not allowed or not found. */
export async function askHere(decimals = 3): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) return null;
    const fix = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const late = new Promise<null>((r) => { setTimeout(() => r(null), 10_000); });
    const p = (await Promise.race([fix, late])) ?? (await Location.getLastKnownPositionAsync());
    return p ? { lat: Number(p.coords.latitude.toFixed(decimals)), lng: Number(p.coords.longitude.toFixed(decimals)) } : null;
  } catch {
    return null;
  }
}

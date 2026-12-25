// Chrome on Android lets a page ask for contacts the person picks in the phone's own list. The page sees only those.
interface PickedContact {
  name?: string[];
  tel?: string[];
}
interface ContactsManager {
  select(properties: string[], options: { multiple: boolean }): Promise<PickedContact[]>;
}

const manager = (): ContactsManager | null =>
  typeof navigator !== "undefined" && "contacts" in navigator && typeof window !== "undefined" && "ContactsManager" in window
    ? (navigator as unknown as { contacts: ContactsManager }).contacts
    : null;

export const canPickContacts = (): boolean => manager() !== null;

/** Everyone picked who has a phone number, with the first name written there. */
export async function pickContacts(): Promise<Array<{ phone: string; name?: string }>> {
  const picked = (await manager()?.select(["name", "tel"], { multiple: true })) ?? [];
  return picked.flatMap((c) => {
    const phone = c.tel?.find((t) => t.trim())?.trim().slice(0, 32);
    const name = c.name?.find((n) => n.trim())?.trim().slice(0, 60);
    return phone ? [{ phone, ...(name ? { name } : {}) }] : [];
  });
}

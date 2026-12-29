import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { apiFetch } from './api';

/** "Salon requests" is in the menu only for a customer who has asked a salon for a time, and while the server has it on. */
export function useHasSalonRequests(): boolean {
  const [has, setHas] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      const mine = await apiFetch<unknown>('salon-requests');
      if (active) setHas(Array.isArray(mine) && mine.length > 0);
    })().catch(() => { if (active) setHas(false); });
    return () => { active = false; };
  }, []));
  return has;
}

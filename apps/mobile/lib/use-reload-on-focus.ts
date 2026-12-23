import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';

/** Reloads a page when the person comes back to it (the first opening already loads by itself). */
export function useReloadOnFocus(reload: () => void): void {
  const first = useRef(true);
  // Kept in a ref: a page may pass a new function on every render, and that alone must not reload anything.
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; }, [reload]);
  useFocusEffect(useCallback(() => {
    if (first.current) first.current = false;
    else latest.current();
  }, []));
}

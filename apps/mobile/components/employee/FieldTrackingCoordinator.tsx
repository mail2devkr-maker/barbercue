import { useEffect } from 'react';
import { AppState } from 'react-native';
import { isAuthorizedEmployeeSession } from '../../lib/auth-routing';
import { useAuth } from '../../lib/auth-context';
import { fieldTrackingAvailable, flushField, sendVisits, stopField, syncField } from '../../lib/field/field-tracking';
import { isFieldTrackingEnabled } from '../../lib/feature-flags';

const CHECK_MS = 60_000;

/** Starts and stops field tracking by itself: at sign-in, when the app is opened, and when the hours begin or end. */
export function FieldTrackingCoordinator() {
  const { status, user } = useAuth();
  const employeeId = status === 'authenticated' && user && isAuthorizedEmployeeSession(user) ? user.id : null;
  const someoneElse = status === 'authenticated' && !employeeId;

  useEffect(() => {
    if (!isFieldTrackingEnabled()) return;
    if (someoneElse) {
      // A customer, owner or staff member uses this phone now: nothing may keep recording.
      if (fieldTrackingAvailable()) void stopField().then(flushField).catch(() => undefined);
      return;
    }
    if (!employeeId) return;
    const check = (ask = false) => {
      if (AppState.currentState !== 'active') return;
      void syncField(employeeId, ask).then(() => sendVisits(employeeId)).catch(() => undefined);
    };
    check(true);
    const timer = setInterval(() => check(), CHECK_MS);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [employeeId, someoneElse]);

  return null;
}

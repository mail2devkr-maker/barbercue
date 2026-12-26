import { IdleGate } from '../common/idle-gate/idle-gate';

/** Lets the tips check rest (and the database sleep) while no tip is waiting for anything. */
export const tipReconcileGate = new IdleGate();

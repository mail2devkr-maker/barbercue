import { IdleGate } from '../idle-gate/idle-gate';

/** Armed when a shop goes live and when a service is completed: the two moments a trial can become due. */
export const trialGate = new IdleGate();

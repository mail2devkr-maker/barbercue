import type { AdminOnboardingStage, OwnerLinkState } from "@barbercue/shared";

/** New Shop Onboarding helpers (pure, unit-tested). */
export const ONBOARDING_STEPS: AdminOnboardingStage[] = [
  "REGISTERED",
  "VERIFIED",
  "CONFIGURED",
  "LIVE",
  "FIRST_CUSTOMER",
];

const LABEL: Record<AdminOnboardingStage, string> = {
  REGISTERED: "Registered",
  VERIFIED: "Verified",
  CONFIGURED: "Set up",
  LIVE: "Open",
  FIRST_CUSTOMER: "First customer",
};

export function stageLabel(stage: AdminOnboardingStage): string {
  return LABEL[stage];
}

/** Share of registered shops that reached a step, as a whole percent ("—" when none registered). */
export function conversion(reached: number, registered: number): string {
  if (registered <= 0) return "—";
  return `${Math.round((reached / registered) * 100)}%`;
}

/** What to do about an approved shop whose owner has not set a password yet (null: nothing). */
export function ownerLinkNote(state: OwnerLinkState | undefined): string | null {
  if (state === "RUN_OUT") return "Owner's link has run out: open Review and send a new one";
  if (state === "NOT_SENT") return "Owner has no link yet: open Review and send one";
  return null;
}

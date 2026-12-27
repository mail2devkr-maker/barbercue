import { apiFetch } from "./api";
import { salesAgentEnabled } from "./dashboard-flags";

const KEY = "fq.join";

/** Kept only in this browser tab, until the owner has an account. */
export function rememberJoin(token: string) {
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // Without storage the owner can still register; only the link to the sales talk is lost.
  }
}
/** Tells the sales agent that this account came from its link. It never blocks registration. */
export async function claimJoin(): Promise<void> {
  if (!salesAgentEnabled()) return;
  try {
    const token = sessionStorage.getItem(KEY);
    if (!token) return;
    sessionStorage.removeItem(KEY);
    await apiFetch("sales-agent/join/claim", { method: "POST", body: JSON.stringify({ token }) });
  } catch {
    // Nothing for the owner to do.
  }
}

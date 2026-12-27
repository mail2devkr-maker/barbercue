import { NextResponse, type NextRequest } from "next/server";
import { marketingAgentEnabled } from "../../../../lib/dashboard-flags";
import { fetchDiscoveryOrNull } from "../../../../lib/discovery-api";

/**
 * Links and QR codes in FastQue's own videos (/go/<code>). The backend counts the click and answers with
 * WhatsApp, the enquiry form or our account. An unknown code lands on the home page.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const safe = marketingAgentEnabled() && /^M[A-Z0-9]{3,11}$/i.test(code) ? code.toUpperCase() : null;
  const to = safe ? await fetchDiscoveryOrNull<{ url: string }>(`marketing/go/${safe}`, 0).catch(() => null) : null;
  return NextResponse.redirect(to?.url.startsWith("https://") ? to.url : new URL("/", request.url), { status: 302, headers: { "Cache-Control": "no-store" } });
}

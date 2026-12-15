import { NextResponse } from "next/server";
import { hasUnlimitedTokens } from "@/lib/admin";
import { RATE_LIMITS, rateLimitByUser, requireUser } from "@/lib/security/api-guard";
import { getPlan } from "@/lib/tokens";
import { paceForecast, readToolBreakdown, readUsageSnapshot, WEEK_MS } from "@/lib/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the Usage page shows: both windows, bonus credits, pace and per-tool breakdown. */
export async function GET(req: Request) {
  const authResult = await requireUser(req, "usage:get");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = rateLimitByUser(userId, "usage:get", RATE_LIMITS.generalApi);
  if (rateLimited) return rateLimited;

  const plan = await getPlan(userId);
  const unlimited = hasUnlimitedTokens(userId);
  const snapshot = await readUsageSnapshot(userId, plan, unlimited);
  if (!snapshot) {
    return NextResponse.json(
      { error: "Usage details are being set up. Check back soon.", setupPending: true },
      { status: 503 }
    );
  }

  const since = snapshot.week.startedAt ?? new Date(Date.now() - WEEK_MS).toISOString();
  const breakdown = await readToolBreakdown(userId, since);

  return NextResponse.json({
    ...snapshot,
    pace: paceForecast(snapshot),
    breakdown,
    now: new Date().toISOString(),
  });
}

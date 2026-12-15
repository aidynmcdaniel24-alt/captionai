import { NextResponse } from "next/server";
import { guardTopic } from "@/lib/content-moderation";
import { getGroqClient } from "@/lib/groq-client";
import { groqChatParams, groqMaxTokens } from "@/lib/groq-models";
import { sanitizeHashtagList } from "@/lib/hashtag-sanitize";
import { isSpamHashtag } from "@/lib/caption-quality";
import { withGroqRetry } from "@/lib/groq-retry";
import {
  RATE_LIMITS,
  rateLimitByUserDurable,
  requireUser,
  safeErrorMessage,
} from "@/lib/security/api-guard";
import {
  readJsonWithLimit,
  REQUEST_SIZE_LIMITS,
} from "@/lib/security/request-size";
import { sanitizeText } from "@/lib/security/sanitize";
import { refundTokens, spendTokens, TOKEN_COSTS, tokenInfoPayload } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseHashtags(raw: string): string[] | null {
  try {
    const j = JSON.parse(raw) as { hashtags?: string[] };
    if (!j.hashtags?.length) {
      return null;
    }
    // Strip spaces ("#SmallTown Charm" → "#SmallTownCharm") and underscores
    // ("#fall_events" → "#fallevents") from every tag, drop dupes/empties.
    const cleaned = sanitizeHashtagList(j.hashtags).filter((t) => !isSpamHashtag(t)).slice(0, 30);
    return cleaned.length ? cleaned : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const authResult = await requireUser(req, "tools:hashtags");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = await rateLimitByUserDurable(userId, "tools:hashtags", RATE_LIMITS.captionGenerate);
  if (rateLimited) return rateLimited;

  const bodyResult = await readJsonWithLimit<Record<string, unknown>>(
    req,
    REQUEST_SIZE_LIMITS.captionGenerate
  );
  if (!bodyResult.ok) return bodyResult.response;
  const body = bodyResult.data;

  const topic = sanitizeText(body.topic, { maxLength: 500, allowLineBreaks: true });
  const platform = sanitizeText(body.platform ?? "Instagram", { maxLength: 80 });
  const count = Math.min(20, Math.max(5, Number(body.count) || 12));

  if (!topic) {
    return NextResponse.json({ error: "Topic is required." }, { status: 400 });
  }

  const moderation = await guardTopic(topic, {
    userId,
    feature: "tools:hashtags",
  });
  if (!moderation.ok) return moderation.response;

  const groq = getGroqClient();
  if (!groq) {
    return NextResponse.json({ error: "AI unavailable." }, { status: 503 });
  }

  const spend = await spendTokens(userId, TOKEN_COSTS.hashtag, "tools:hashtags");
  if (!spend.ok) {
    return spend.response;
  }

  try {
    const completion = await withGroqRetry(() =>
      groq.chat.completions.create({
        ...groqChatParams(),
        temperature: 0.7,
        max_tokens: groqMaxTokens(500),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You generate social media hashtag sets. Output must be a single JSON object only — no markdown fences, no commentary, no text before or after the JSON.",
          },
          {
            role: "user",
            content: `Generate ${count} relevant hashtags (with #) for the topic: "${topic}" on ${platform}. Mix broad-reach and niche tags, all specific to this topic. Never use generic reach-bait tags like #instagood, #photooftheday, #love, #followforfollow, #viral. Return JSON exactly in this shape: {"hashtags":["#tag1","#tag2"]}`,
          },
        ],
      })
    );

    const content = completion.choices[0]?.message?.content ?? "";
    const hashtags = parseHashtags(content);
    if (!hashtags) {
      await refundTokens(userId, spend);
      return NextResponse.json({ error: "Could not parse hashtags." }, { status: 502 });
    }
    return NextResponse.json({ hashtags, tokens: tokenInfoPayload(spend) });
  } catch (e) {
    await refundTokens(userId, spend);
    return NextResponse.json(
      { error: safeErrorMessage(e, "Could not generate hashtags.") },
      { status: 500 }
    );
  }
}

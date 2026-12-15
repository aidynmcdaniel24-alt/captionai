import { polishCaption } from "@/lib/caption-formatter";

/** Prompt rule shared by every tool that writes caption text. */
export const NO_INVENTED_FACTS_RULE = `NO INVENTED FACTS: never add numbers, prices, times, dates, statistics, percentages, names, awards, reviews, follower counts, years in business or claims that the user did not give you. Never give people, customers, staff or pets a name unless the topic names them. Use sensory or concrete details from the topic instead.`;

/** Final cleanup for any AI-written caption: drop spam tags, then the standard polish pass. */
export function cleanCaptionOutput(text: string): string {
  return polishCaption(removeSpamHashtags(text));
}

/**
 * Deterministic quality checks run on every generated caption batch.
 *
 * The prompt already asks for these things, but models don't always comply.
 * These checks catch the most visible failures so the route can ask the model
 * to fix them once (with the exact problems listed) before showing the result.
 */

const BANNED_PHRASES = [
  "today marks the beginning",
  "a mix of emotions",
  "excitement and trepidation",
  "nervous but excited",
  "stay tuned",
  "documenting my journey",
  "sharing my journey",
  "embark on",
  "dive in",
  "game-changer",
  "game changer",
  "revolutionize",
  "leverage",
  "in today's world",
  "in a world where",
  "imagine a place where",
  "buckle up",
  "level up",
  "unlock your potential",
  "unlock potential",
  "double tap if you agree",
  "smash that like button",
  "elevate your",
  "next level",
  "stop scrolling",
];

/** Platform → allowed hashtag count range [min, max]. */
function hashtagRange(platform: string): [number, number] | null {
  const p = platform.trim().toLowerCase();
  if (p.includes("insta")) return [5, 12];
  if (p.includes("tiktok")) return [3, 5];
  if (p.includes("linkedin")) return [0, 3];
  if (p.includes("twitter") || p === "x" || p.includes(" x")) return [0, 2];
  if (p.includes("facebook")) return [0, 3];
  return null;
}

/** Generic tags that add reach-bait noise, not topic. */
const SPAM_HASHTAGS = new Set([
  "#instagood",
  "#photooftheday",
  "#love",
  "#followforfollow",
  "#follow4follow",
  "#like4like",
  "#likeforlike",
  "#f4f",
  "#l4l",
  "#yum",
  "#instadaily",
  "#picoftheday",
  "#viral",
  "#explorepage",
]);

/**
 * Deletes generic spam hashtags in place (no extra AI call needed).
 * Only touches whole tags, so "#lovebaking" stays.
 */
export function removeSpamHashtags(caption: string): string {
  return caption
    .replace(/#[\p{L}\p{N}_]+/gu, (tag) => (SPAM_HASHTAGS.has(tag.toLowerCase()) ? "" : tag))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "");
}

export function isSpamHashtag(tag: string): boolean {
  const t = tag.trim().toLowerCase();
  return SPAM_HASHTAGS.has(t.startsWith("#") ? t : `#${t}`);
}

function hashtagsIn(text: string): string[] {
  return text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
}

/** Text with hashtags and list markers ("1." / "2)") removed. */
function bodyForNumberCheck(text: string): string {
  return text
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/(^|\s)\d{1,2}[.)](?=\s)/g, "$1 ")
    .replace(/\d️?⃣/g, " ");
}

/** Number tokens (e.g. "375", "12:07", "38%", "5,000") the user did not provide. */
export function inventedNumbers(caption: string, topic: string): string[] {
  const allowed = new Set((topic.match(/\d+/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, "")));
  const found = bodyForNumberCheck(caption).match(/\d[\d,.:]*\d%?|\d%?/g) ?? [];
  const invented: string[] = [];
  for (const token of found) {
    // Plain single digits ("3 reasons") are harmless; flag figures like
    // 375, 12:07, 38%, 5,000 that look like made-up facts.
    if (/^\d$/.test(token)) continue;
    const digits = token.match(/\d+/g) ?? [];
    const allKnown = digits.every((d) => allowed.has(d.replace(/^0+(?=\d)/, "")));
    if (!allKnown) invented.push(token);
  }
  return [...new Set(invented)];
}

function firstWords(text: string, n = 3): string {
  return text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .slice(0, n)
    .join(" ");
}

export type CaptionIssues = { index: number; problems: string[] };

/**
 * Returns one entry per caption that has problems (empty array = all good).
 */
export function findCaptionIssues(
  captions: string[],
  topic: string,
  platform: string
): CaptionIssues[] {
  const range = hashtagRange(platform);
  const openers = captions.map((c) => firstWords(c));
  const out: CaptionIssues[] = [];

  captions.forEach((caption, index) => {
    const problems: string[] = [];
    const lower = caption.toLowerCase();

    const numbers = inventedNumbers(caption, topic);
    if (numbers.length > 0) {
      problems.push(
        `uses numbers the user never gave (${numbers.slice(0, 4).join(", ")}) — remove them or replace with a sensory detail`
      );
    }

    const banned = BANNED_PHRASES.filter((p) => lower.includes(p));
    if (banned.length > 0) {
      problems.push(`uses banned cliché(s): ${banned.map((b) => `"${b}"`).join(", ")}`);
    }

    if (range) {
      const count = hashtagsIn(caption).length;
      if (count < range[0] || count > range[1]) {
        problems.push(`has ${count} hashtags; ${platform} needs ${range[0]}-${range[1]}`);
      }
    }

    const opener = openers[index];
    if (opener && openers.some((o, j) => j !== index && o === opener)) {
      problems.push(`starts the same way as another caption ("${opener}…") — use a different opener`);
    }

    if (problems.length > 0) out.push({ index, problems });
  });

  return out;
}

/** Total number of problems across a batch (lower is better). */
export function issueScore(issues: CaptionIssues[]): number {
  return issues.reduce((sum, i) => sum + i.problems.length, 0);
}

/** Feedback block appended to the prompt for the one repair attempt. */
export function issuesFeedback(issues: CaptionIssues[]): string {
  const lines = issues.map(
    (i) => `- Caption ${i.index + 1}: ${i.problems.join("; ")}.`
  );
  return `QUALITY CHECK FAILED on your previous attempt. Write a fresh batch that keeps the same rules and fixes these problems:\n${lines.join("\n")}`;
}

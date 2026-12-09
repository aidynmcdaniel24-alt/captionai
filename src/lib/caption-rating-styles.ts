export type CaptionRatingKey = "worst" | "medium" | "best";

export const CAPTION_RATING_LABELS: Record<CaptionRatingKey, string> = {
  worst: "Needs work",
  medium: "Medium",
  best: "Best",
};

export const CAPTION_RATING_ACTIVE: Record<CaptionRatingKey, string> = {
  worst:
    "border-red-600 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-950/50 dark:text-red-300",
  medium:
    "border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-200",
  best:
    "border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200",
};

export const CAPTION_RATING_IDLE =
  "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-800";

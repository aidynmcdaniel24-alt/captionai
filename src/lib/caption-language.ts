/** Caption languages offered in the Studio, and the user's saved default. */
export const CAPTION_LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Italian",
  "Japanese",
  "Korean",
] as const;

export type CaptionLanguage = (typeof CAPTION_LANGUAGES)[number];

const STORAGE_KEY = "captionai.captionLanguage";
export const CAPTION_LANGUAGE_EVENT = "captionai:caption-language";

export function readCaptionLanguage(): CaptionLanguage | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return (CAPTION_LANGUAGES as readonly string[]).includes(v ?? "") ? (v as CaptionLanguage) : null;
  } catch {
    return null;
  }
}

/** Save the default and tell open Studio tabs to switch. */
export function saveCaptionLanguage(lang: CaptionLanguage) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage blocked: still switch this tab */
  }
  window.dispatchEvent(new CustomEvent(CAPTION_LANGUAGE_EVENT, { detail: lang }));
}

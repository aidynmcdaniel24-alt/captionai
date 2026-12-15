/** Settings sections, in sidebar order. /settings is Account; the rest are /settings/<id>. */
export const SETTINGS_SECTIONS = ["account", "billing", "usage", "appearance", "security", "data"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

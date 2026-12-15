/**
 * Clerk component colors that follow the site theme (light / dark), so the
 * profile and security windows match the rest of CaptionAI.
 */
export function clerkAppearance(theme: "light" | "dark") {
  const dark = theme === "dark";
  return {
    variables: {
      colorPrimary: "#7c3aed",
      colorPrimaryForeground: "#ffffff",
      colorForeground: dark ? "#f4f4f5" : "#18181b",
      colorMutedForeground: dark ? "#a1a1aa" : "#52525b",
      colorMuted: dark ? "#27272a" : "#f4f4f5",
      colorBackground: dark ? "#18181b" : "#ffffff",
      colorInput: dark ? "#09090b" : "#ffffff",
      colorInputForeground: dark ? "#f4f4f5" : "#18181b",
      colorBorder: dark ? "#3f3f46" : "#d4d4d8",
      colorRing: "#9333ea",
      colorNeutral: dark ? "#fafafa" : "#18181b",
      colorDanger: dark ? "#f87171" : "#dc2626",
      colorModalBackdrop: "rgba(9, 9, 11, 0.65)",
      borderRadius: "0.75rem",
      fontFamily: "inherit",
    },
  };
}

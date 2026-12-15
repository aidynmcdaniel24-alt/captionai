"use client";

import { useTheme } from "@/components/ThemeProvider";
import { SectionTitle } from "@/components/settings/ui";

const OPTIONS = [
  { value: "light", label: "Light", preview: "bg-white border-zinc-200", bar: "bg-zinc-200", text: "bg-zinc-300" },
  { value: "dark", label: "Dark", preview: "bg-zinc-900 border-zinc-700", bar: "bg-zinc-700", text: "bg-zinc-600" },
] as const;

export function AppearanceSection() {
  const { theme, setTheme } = useTheme();

  return (
    <div>
      <SectionTitle description="Choose how CaptionAI looks on this device.">Color mode</SectionTitle>
      <div className="mt-4 grid max-w-md grid-cols-2 gap-3" role="radiogroup" aria-label="Color mode">
        {OPTIONS.map((o) => {
          const selected = theme === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setTheme(o.value)}
              className={`rounded-xl border-2 p-2 text-left transition ${
                selected
                  ? "border-purple-500"
                  : "border-transparent hover:border-zinc-300 dark:hover:border-zinc-700"
              }`}
            >
              <span className={`block h-20 rounded-lg border p-2 ${o.preview}`} aria-hidden>
                <span className={`block h-2 w-1/2 rounded ${o.bar}`} />
                <span className={`mt-2 block h-1.5 w-3/4 rounded ${o.text}`} />
                <span className={`mt-1 block h-1.5 w-2/3 rounded ${o.text}`} />
                <span className="mt-2 block h-2.5 w-1/3 rounded bg-purple-500" />
              </span>
              <span className="mt-2 block text-sm font-medium text-zinc-900 dark:text-zinc-100">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

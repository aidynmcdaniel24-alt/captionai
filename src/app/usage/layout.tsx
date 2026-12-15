import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "Your usage",
  description: "CaptionAI usage — your 5-hour and weekly limits, bonus credits and where your tokens went.",
  path: "/usage",
  noIndex: true,
});

export default function UsageLayout({ children }: { children: React.ReactNode }) {
  return children;
}

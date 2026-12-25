import { buildPageMetadata } from "@/lib/seo";
import { PLAN_LIMITS } from "@/lib/tokens-shared";

export const metadata = buildPageMetadata({
  title: "Upgrade to Pro",
  description: `Upgrade CaptionAI — ${PLAN_LIMITS.pro.week.toLocaleString("en-US")} tokens a week on Pro ($9/month) or ${PLAN_LIMITS.annual.week.toLocaleString("en-US")} a week on Annual ($79/year) for Instagram, TikTok, and LinkedIn captions.`,
  path: "/upgrade",
  noIndex: true,
});

export default function UpgradeLayout({ children }: { children: React.ReactNode }) {
  return children;
}

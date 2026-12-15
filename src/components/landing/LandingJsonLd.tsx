import { SITE_URL as siteUrl } from "@/lib/site-url";

export function LandingJsonLd() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: "CaptionAI",
        description:
          "Free AI caption generator for Instagram, TikTok, LinkedIn, and more. Generate social media captions in seconds.",
        inLanguage: "en-US",
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#app`,
        name: "CaptionAI",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
          description: "Free tier with 1,000 tokens a week; Pro (3,000 a week) and Annual (6,000 a week) plans available, plus one-time token packs.",
        },
        description:
          "AI caption generator for social media — create Instagram captions, TikTok captions, and LinkedIn captions with one click.",
        url: siteUrl,
      },
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "CaptionAI",
        url: siteUrl,
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}

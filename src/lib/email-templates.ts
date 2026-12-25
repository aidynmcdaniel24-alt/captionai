import { PLAN_LIMITS } from "@/lib/tokens-shared";

/**
 * Customer email templates. Pure functions: they build content and send nothing.
 *
 * Email clients (Outlook, Gmail) ignore flexbox, grid and most stylesheets, so
 * layout uses tables and inline styles only. Escape anything a user typed.
 */

export type EmailContent = { subject: string; html: string; text: string };

export type ScoreBreakdown = {
  hook: number;
  emotion: number;
  cta: number;
  platformFit: number;
  originality: number;
};

export type ScoreEmailInput = {
  appUrl: string;
  firstName?: string;
  score: number;
  caption: string;
  platform: string;
  breakdown: ScoreBreakdown;
};

export type WelcomeEmailInput = { appUrl: string; firstName?: string };

export type PlanEmailInput = {
  appUrl: string;
  firstName?: string;
  interval: "month" | "year" | "unknown";
};

type LayoutInput = {
  appUrl: string;
  preheader: string;
  title: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  footer: string;
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = "#18181b";
const MUTED = "#63636b";
const LINE = "#e4e4e7";
const BRAND = "#7c3aed";

const P = `margin:0 0 16px;font-size:15px;line-height:24px;color:${INK};`;
const H2 = `margin:28px 0 12px;font-size:15px;line-height:22px;font-weight:600;color:${INK};`;
const LINK = `color:${MUTED};text-decoration:underline;`;

const formatTokens = (n: number) => n.toLocaleString("en-US");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function greeting(firstName?: string): string {
  const name = firstName?.trim();
  return name ? `Hi ${name},` : "Hi there,";
}

function layout(o: LayoutInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${o.title}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${o.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:10px;"><img src="${o.appUrl}/icons/icon-192.png" width="32" height="32" alt="" style="display:block;border:0;border-radius:8px;"></td>
<td style="font-size:17px;line-height:32px;font-weight:700;color:${INK};">CaptionAI</td>
</tr></table>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid ${LINE};border-radius:12px;padding:32px 28px;">
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;font-weight:700;color:${INK};">${o.title}</h1>
${o.body}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;"><tr>
<td style="background:${BRAND};border-radius:8px;"><a href="${o.ctaUrl}" style="display:inline-block;padding:12px 22px;font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">${o.ctaLabel}</a></td>
</tr></table>
</td></tr>
<tr><td style="padding:20px 4px 0;font-size:12px;line-height:19px;color:${MUTED};">
${o.footer}<br>
<a href="${o.appUrl}/support" style="${LINK}">Support</a> &nbsp;&middot;&nbsp;
<a href="${o.appUrl}/privacy" style="${LINK}">Privacy</a> &nbsp;&middot;&nbsp;
<a href="${o.appUrl}/terms" style="${LINK}">Terms</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Two-column list: bold label, muted detail underneath. */
function featureList(items: { label: string; detail: string }[]): string {
  const rows = items
    .map(
      (item, i) => `<tr><td style="padding:12px 0;${i > 0 ? `border-top:1px solid ${LINE};` : ""}">
<div style="font-size:15px;line-height:22px;font-weight:600;color:${INK};">${item.label}</div>
<div style="font-size:14px;line-height:21px;color:${MUTED};">${item.detail}</div>
</td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

function scoreRow(label: string, value: number, max: number): string {
  const percent = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
  const fill = percent > 0 ? `<td width="${percent}%" style="background:${BRAND};height:6px;line-height:6px;font-size:0;border-radius:3px;">&nbsp;</td>` : "";
  const rest = percent < 100 ? `<td width="${100 - percent}%" style="height:6px;line-height:6px;font-size:0;">&nbsp;</td>` : "";
  return `<tr>
<td width="104" style="padding:7px 12px 7px 0;font-size:14px;line-height:20px;color:${INK};white-space:nowrap;">${label}</td>
<td style="padding:7px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ededf0;border-radius:3px;"><tr>${fill}${rest}</tr></table></td>
<td width="52" align="right" style="padding:7px 0 7px 12px;font-size:14px;line-height:20px;color:${MUTED};white-space:nowrap;">${value}/${max}</td>
</tr>`;
}

const SCORE_PARTS = [
  {
    key: "hook",
    label: "Hook",
    max: 25,
    tip: "Make the first line more specific. A number, a name, or a detail people don't expect gives them a reason to keep reading.",
  },
  {
    key: "emotion",
    label: "Emotion",
    max: 25,
    tip: "Add one small detail about how the moment felt, so readers can picture it.",
  },
  {
    key: "cta",
    label: "Call to action",
    max: 20,
    tip: "End with a question people can answer in a few words, or tell them exactly what to do next.",
  },
  {
    key: "platformFit",
    label: "Platform fit",
    max: 20,
    tip: "Check the length and the number of hashtags against what usually works on this platform.",
  },
  {
    key: "originality",
    label: "Originality",
    max: 10,
    tip: "Swap one common phrase for something only you would say.",
  },
] as const;

export function buildScoreEmail(o: ScoreEmailInput): EmailContent {
  const score = Math.max(0, Math.min(100, Math.round(o.score)));
  const platform = o.platform.replace(/\s+/g, " ").trim().slice(0, 40) || "social";
  const parts = SCORE_PARTS.map((p) => ({ ...p, value: o.breakdown[p.key] }));
  const weakest = [...parts].sort((a, b) => a.value / a.max - b.value / b.max)[0];
  const showTip = weakest.value / weakest.max < 0.9;
  const settingsUrl = `${o.appUrl}/settings/account#emails`;
  const historyUrl = `${o.appUrl}/history`;
  const title = `Your caption scored ${score} out of 100`;
  const intro = `This was the strongest ${platform} caption in your latest batch. It's saved in your History, ready to copy.`;

  const html = layout({
    appUrl: o.appUrl,
    preheader: escapeHtml(intro),
    title,
    body: `<p style="${P}">${escapeHtml(greeting(o.firstName))}</p>
<p style="${P}">${escapeHtml(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="background:#fafafa;border:1px solid ${LINE};border-radius:8px;padding:18px 20px;font-size:15px;line-height:24px;color:${INK};">${escapeHtml(o.caption.trim()).replace(/\r?\n/g, "<br>")}</td>
</tr></table>
<h2 style="${H2}">Score breakdown</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${parts.map((p) => scoreRow(p.label, p.value, p.max)).join("")}</table>
${showTip ? `<h2 style="${H2}">To push it higher</h2><p style="${P}margin-bottom:0;"><b>${weakest.label}:</b> ${escapeHtml(weakest.tip)}</p>` : ""}`,
    ctaUrl: historyUrl,
    ctaLabel: "View in History",
    footer: `We send this at most once a day, when a caption scores 80 or more. <a href="${settingsUrl}" style="${LINK}">Turn off score emails</a>`,
  });

  const text = `${title}

${greeting(o.firstName)}

${intro}

${o.caption.trim()}

Score breakdown
${parts.map((p) => `- ${p.label}: ${p.value}/${p.max}`).join("\n")}
${showTip ? `\nTo push it higher\n${weakest.label}: ${weakest.tip}\n` : ""}
View in History: ${historyUrl}

We send this at most once a day, when a caption scores 80 or more.
Turn off score emails: ${settingsUrl}`;

  return { subject: `Your ${platform} caption scored ${score}/100`, html, text };
}

export function buildWelcomeEmail(o: WelcomeEmailInput): EmailContent {
  const dashboard = `${o.appUrl}/dashboard`;
  const free = PLAN_LIMITS.free;
  const intro = "Your account is ready. Here's how to get your first caption.";
  const steps = [
    { label: "1. Describe your post", detail: "One line is enough, like \"coffee shop opening in New Orleans\"." },
    { label: "2. Pick a platform and tone", detail: "Instagram, TikTok, LinkedIn, X, or type your own." },
    { label: "3. Generate and choose", detail: "You get three options, each with a score. Copy the one you like." },
  ];
  const allowance = `Your free plan includes ${formatTokens(free.week)} tokens a week, up to ${formatTokens(free.session)} every 5 hours. A set of captions costs 10.`;

  const html = layout({
    appUrl: o.appUrl,
    preheader: escapeHtml(intro),
    title: "Welcome to CaptionAI",
    body: `<p style="${P}">${escapeHtml(greeting(o.firstName))}</p>
<p style="${P}">${escapeHtml(intro)}</p>
${featureList(steps.map((s) => ({ label: escapeHtml(s.label), detail: escapeHtml(s.detail) })))}
<p style="${P}margin:20px 0 0;">${escapeHtml(allowance)}</p>`,
    ctaUrl: dashboard,
    ctaLabel: "Write your first caption",
    footer: "You're receiving this because you created a CaptionAI account.",
  });

  const text = `Welcome to CaptionAI

${greeting(o.firstName)}

${intro}

${steps.map((s) => `${s.label}\n   ${s.detail}`).join("\n")}

${allowance}

Write your first caption: ${dashboard}

You're receiving this because you created a CaptionAI account.`;

  return { subject: "Welcome to CaptionAI", html, text };
}

export function buildPlanEmail(o: PlanEmailInput): EmailContent {
  const annual = o.interval === "year";
  const planName = annual ? "Pro annual" : o.interval === "month" ? "Pro monthly" : "Pro";
  const limits = annual ? PLAN_LIMITS.annual : PLAN_LIMITS.pro;
  const dashboard = `${o.appUrl}/dashboard`;
  const billingUrl = `${o.appUrl}/settings/billing`;
  const title = `Your ${planName} plan is active`;
  const intro = "Thanks for subscribing. Here's what your plan includes.";
  const features = [
    {
      label: `${formatTokens(limits.week)} tokens a week`,
      detail: `Up to ${formatTokens(limits.session)} every 5 hours.`,
    },
    annual
      ? { label: "7 options per caption", detail: "Written with our Elite quality setting." }
      : { label: "5 options per caption", detail: "Written with our Pro quality setting." },
    { label: "Editing tools", detail: "Rewriter, translator, emoji suggestions, and length optimizer." },
    { label: "Analytics and collections", detail: "See what you use most and keep your best captions organized." },
    ...(annual
      ? [{ label: "Annual-only tools", detail: "Hashtag analyzer, caption grader, competitor analyzer, calendar, and brand tone." }]
      : []),
  ];
  const guarantee =
    "You're covered by our 30-day money back guarantee. If it isn't for you, contact support within 30 days for a full refund.";

  const html = layout({
    appUrl: o.appUrl,
    preheader: escapeHtml(intro),
    title,
    body: `<p style="${P}">${escapeHtml(greeting(o.firstName))}</p>
<p style="${P}">${escapeHtml(intro)}</p>
${featureList(features)}
<p style="${P}margin:20px 0 0;">${escapeHtml(guarantee)}</p>`,
    ctaUrl: dashboard,
    ctaLabel: "Open CaptionAI",
    footer: `You can change or cancel your plan anytime in <a href="${billingUrl}" style="${LINK}">Billing settings</a>.`,
  });

  const text = `${title}

${greeting(o.firstName)}

${intro}

${features.map((f) => `- ${f.label}: ${f.detail}`).join("\n")}

${guarantee}

Open CaptionAI: ${dashboard}
Change or cancel your plan: ${billingUrl}`;

  return { subject: title, html, text };
}

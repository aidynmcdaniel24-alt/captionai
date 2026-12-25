import "server-only";
import { getGmailMailer, verifyGmailMailer } from "@/lib/gmail-mailer";
import { buildPlanEmail, buildScoreEmail, buildWelcomeEmail, type EmailContent, type ScoreBreakdown } from "@/lib/email-templates";

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") || "https://captionai-phi.vercel.app";

type SendOpts = EmailContent & { to: string };

async function sendTransactional(opts: SendOpts): Promise<{ ok: boolean; error?: string }> {
  const mailer = getGmailMailer();
  if (!mailer) {
    console.warn("[emails] GMAIL_SMTP_USER / GMAIL_SMTP_APP_PASSWORD not configured — skipping send.");
    return { ok: false, error: "smtp-not-configured" };
  }

  try {
    await verifyGmailMailer(mailer);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "verify-failed";
    console.error("[emails] SMTP verify failed:", msg);
    return { ok: false, error: msg };
  }

  try {
    const info = await mailer.transporter.sendMail({
      from: `"CaptionAI" <${mailer.user}>`,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
    console.info("[emails] sent", {
      to: opts.to,
      subject: opts.subject,
      messageId: info.messageId,
    });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "send-failed";
    console.error("[emails] send failed:", msg);
    return { ok: false, error: msg };
  }
}

export async function sendWelcomeEmail(to: string, firstName?: string) {
  return sendTransactional({ to, ...buildWelcomeEmail({ appUrl: APP_URL, firstName }) });
}

export async function sendHighScoreCaptionEmail(
  to: string,
  opts: { firstName?: string; score: number; caption: string; platform: string; breakdown: ScoreBreakdown }
) {
  return sendTransactional({ to, ...buildScoreEmail({ appUrl: APP_URL, ...opts }) });
}

export async function sendProUpgradeEmail(
  to: string,
  opts: { interval: "month" | "year" | "unknown"; firstName?: string }
) {
  return sendTransactional({ to, ...buildPlanEmail({ appUrl: APP_URL, ...opts }) });
}

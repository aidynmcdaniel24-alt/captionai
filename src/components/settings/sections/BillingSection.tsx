"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonClass, Notice, primaryButtonClass, Row, SectionTitle } from "@/components/settings/ui";
import { formatUsd } from "@/lib/tokens-shared";

type BillingInfo = {
  plan: "free" | "pro" | "annual";
  interval: "month" | "year" | null;
  priceLabel: string | null;
  nextBillingDate: string | null;
  cancelAtPeriodEnd: boolean;
};

type Invoice = {
  id: string;
  date: string;
  totalCents: number;
  status: string;
  pdfUrl: string | null;
  hostedUrl: string | null;
};

type Purchase = { id: string; date: string; tokens: number; amountCents: number; refundedCents?: number | null };

function purchaseStatus(p: Purchase): string {
  if (!p.refundedCents) return "Paid";
  return p.refundedCents >= p.amountCents ? "Refunded" : "Partly refunded";
}

const PLAN_TITLE = { free: "Free plan", pro: "Pro plan", annual: "Annual plan" } as const;

function longDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function BillingSection() {
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [bonus, setBonus] = useState<number | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [b, u, inv] = await Promise.allSettled([
        fetch("/api/billing/subscription").then((r) => r.json() as Promise<BillingInfo & { error?: string }>),
        fetch("/api/usage", { cache: "no-store" }).then((r) => r.json() as Promise<{ bonus?: { balance: number } }>),
        fetch("/api/billing/invoices").then((r) => r.json() as Promise<{ invoices?: Invoice[]; purchases?: Purchase[] }>),
      ]);
      if (cancelled) return;
      if (b.status === "fulfilled" && b.value.plan) setInfo(b.value);
      else setInfo({ plan: "free", interval: null, priceLabel: null, nextBillingDate: null, cancelAtPeriodEnd: false });
      setBonus(u.status === "fulfilled" ? (u.value.bonus?.balance ?? 0) : 0);
      setInvoices(inv.status === "fulfilled" ? (inv.value.invoices ?? []) : []);
      setPurchases(inv.status === "fulfilled" ? (inv.value.purchases ?? []) : []);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const openPortal = async () => {
    setPortalLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const body = (await res.json()) as { url?: string; error?: string };
      if (res.ok && body.url) {
        window.location.assign(body.url);
        return;
      }
      setError(body.error ?? "Couldn't open billing. Try again.");
    } catch {
      setError("Couldn't open billing. Try again.");
    }
    setPortalLoading(false);
  };

  if (!info) {
    return <div className="h-40 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" aria-busy />;
  }

  const paid = info.plan !== "free";
  const renewText = !paid
    ? "Upgrade for 3× the token limits and the Pro tools."
    : !info.nextBillingDate
      ? "No Stripe subscription on file for this plan."
      : info.cancelAtPeriodEnd
        ? `Your subscription ends on ${longDate(info.nextBillingDate)}.`
        : `Your subscription will auto renew on ${longDate(info.nextBillingDate)}.`;

  return (
    <div>
      {error ? <Notice kind="error">{error}</Notice> : null}

      <div className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-purple-100 text-xl dark:bg-purple-950/60" aria-hidden>
            ✦
          </span>
          <div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{PLAN_TITLE[info.plan]}</p>
            {paid && info.interval ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                {info.interval === "year" ? "Yearly" : "Monthly"}
                {info.priceLabel ? ` · ${info.priceLabel}` : ""}
              </p>
            ) : null}
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{renewText}</p>
          </div>
        </div>
        <Link href="/pricing" className={paid ? buttonClass : primaryButtonClass}>
          {paid ? "Adjust plan" : "Upgrade"}
        </Link>
      </div>

      {paid ? (
        <>
          <SectionTitle>Payment</SectionTitle>
          <Row label="Payment method and subscription" hint="Update your card, change or cancel your plan in the secure Stripe billing portal.">
            <button type="button" className={buttonClass} disabled={portalLoading} onClick={() => void openPortal()}>
              {portalLoading ? "Opening…" : "Manage billing"}
            </button>
          </Row>
        </>
      ) : null}

      <SectionTitle>Token credits</SectionTitle>
      <Row
        label={bonus === null ? "…" : `${bonus.toLocaleString()} tokens`}
        hint="Current balance. Bought tokens are used before your plan limits and never expire."
      >
        <Link href="/settings/usage#buy" className={buttonClass}>
          Buy tokens
        </Link>
      </Row>

      <SectionTitle>Invoices</SectionTitle>
      <div className="mt-3 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 text-zinc-800 dark:divide-zinc-800 dark:text-zinc-200">
            {invoices === null ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-zinc-500">
                  Loading…
                </td>
              </tr>
            ) : invoices.length === 0 && purchases.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-zinc-500 dark:text-zinc-400">
                  No invoices yet.
                </td>
              </tr>
            ) : (
              <>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2.5">{longDate(inv.date)}</td>
                    <td className="px-3 py-2.5">Subscription</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatUsd(inv.totalCents)}</td>
                    <td className="px-3 py-2.5 capitalize">{inv.status}</td>
                    <td className="px-3 py-2.5">
                      {inv.pdfUrl || inv.hostedUrl ? (
                        <a
                          href={inv.pdfUrl ?? inv.hostedUrl ?? "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-purple-700 hover:underline dark:text-purple-300"
                        >
                          {inv.pdfUrl ? "Download PDF" : "View"}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2.5">{longDate(p.date)}</td>
                    <td className="px-3 py-2.5">{p.tokens.toLocaleString()} tokens</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatUsd(p.amountCents)}</td>
                    <td className="px-3 py-2.5">{purchaseStatus(p)}</td>
                    <td className="px-3 py-2.5 text-zinc-500 dark:text-zinc-400">—</td>
                  </tr>
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

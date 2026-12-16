"use client";

import { useEffect, useState } from "react";
import { CREDIT_PACKS, formatUsd, type CreditPackId } from "@/lib/tokens-shared";

type Notice = { kind: "ok" | "warn"; text: string } | null;

/**
 * "Buy more tokens" packs (Stripe one-time payment). After Stripe sends the
 * user back with ?credits=success&session_id=…, confirm the purchase so the
 * tokens show up right away even if the webhook is slow.
 */
export function BuyCredits({ onPurchased }: { onPurchased: () => void }) {
  const [loading, setLoading] = useState<CreditPackId | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  // "Buy more tokens" links go to …/usage#buy, but this section only renders
  // after usage loads, so the browser's own jump misses it. Scroll here instead.
  useEffect(() => {
    if (window.location.hash !== "#buy") return;
    const id = window.requestAnimationFrame(() => {
      document.getElementById("buy")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("credits");
    const sessionId = params.get("session_id");
    if (!status) return;

    const clearParams = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete("credits");
      url.searchParams.delete("session_id");
      window.history.replaceState(null, "", url.toString());
    };

    if (status === "cancel") {
      clearParams();
      void Promise.resolve().then(() => setNotice({ kind: "warn", text: "Purchase canceled. You weren't charged." }));
      return;
    }
    if (status !== "success" || !sessionId) return;

    void (async () => {
      try {
        const res = await fetch("/api/credits/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        const body = (await res.json()) as { ok?: boolean; tokens?: number; error?: string };
        if (res.ok && body.ok) {
          setNotice({ kind: "ok", text: `Thanks! ${body.tokens?.toLocaleString() ?? ""} tokens were added to your bonus credits.` });
          onPurchased();
        } else {
          setNotice({ kind: "warn", text: body.error ?? "We couldn't confirm the purchase yet. Refresh in a minute." });
        }
      } catch {
        setNotice({ kind: "warn", text: "We couldn't confirm the purchase yet. Refresh in a minute." });
      } finally {
        clearParams();
      }
    })();
  }, [onPurchased]);

  const buy = async (pack: CreditPackId) => {
    setLoading(pack);
    setNotice(null);
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pack }),
      });
      const body = (await res.json()) as { url?: string; error?: string };
      if (res.ok && body.url) {
        window.location.assign(body.url);
        return;
      }
      setNotice({ kind: "warn", text: body.error ?? "Checkout is unavailable right now. Try again soon." });
    } catch {
      setNotice({ kind: "warn", text: "Checkout is unavailable right now. Try again soon." });
    }
    setLoading(null);
  };

  return (
    <section id="buy" className="scroll-mt-6 border-b border-zinc-200 dark:border-zinc-800 py-4">
      <h3 className="text-sm font-semibold">Buy more tokens</h3>
      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
        One-time packs. They&apos;re added to your bonus credits, used first, and never expire.
      </p>

      {notice ? (
        <p
          role="status"
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${
            notice.kind === "ok"
              ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
          }`}
        >
          {notice.text}
        </p>
      ) : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {CREDIT_PACKS.map((pack) => (
          <button
            key={pack.id}
            type="button"
            disabled={loading !== null}
            onClick={() => void buy(pack.id)}
            className="flex flex-col items-start rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 text-left transition hover:border-purple-400 hover:shadow-sm disabled:opacity-60"
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{pack.label}</span>
              {"tag" in pack ? (
                <span className="rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
                  {pack.tag}
                </span>
              ) : null}
            </span>
            <span className="mt-1 text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{formatUsd(pack.priceCents)}</span>
            <span className="mt-1 text-xs font-medium text-purple-700 dark:text-purple-300">
              {loading === pack.id ? "Opening checkout…" : "Buy"}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

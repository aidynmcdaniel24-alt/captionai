"use client";

import { MoneyBackBadge } from "@/components/landing/MoneyBackBadge";
import { TrustBadges } from "@/components/TrustBadges";
import { friendlyError } from "@/lib/friendly-error";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

function UpgradeCheckout() {
  const searchParams = useSearchParams();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  // Only ever send one checkout request per page visit, even if the effect
  // re-runs (React Strict Mode, or searchParams changing identity).
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;
    const annual =
      searchParams.get("billing") === "annual" || searchParams.get("plan") === "annual";

    async function startCheckout() {
      try {
        const res = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(annual ? { interval: "year" } : {}),
        });
        const data = (await res.json()) as { url?: string; error?: string };

        if (!res.ok) {
          throw new Error(data.error || "Could not start checkout.");
        }
        if (data.url && !cancelled) {
          window.location.href = data.url;
          return;
        }
        throw new Error("Checkout URL missing.");
      } catch (e) {
        if (!cancelled) {
          setError(friendlyError(e instanceof Error ? e.message : undefined));
          setPending(false);
        }
      }
    }

    startCheckout();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-950 via-zinc-950 to-zinc-900 px-4 py-12 text-white sm:px-6 sm:py-16">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 text-center sm:p-8">
        {pending && !error ? (
          <>
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-purple-500 border-t-transparent" />
            <p className="mt-6 text-lg font-medium">Opening secure Stripe checkout…</p>
            <p className="mt-2 text-sm text-zinc-400">You will be redirected to enter payment details.</p>
            <div className="mt-8 flex flex-col items-center gap-3">
              <MoneyBackBadge size="lg" />
              <TrustBadges tone="dark" />
            </div>
          </>
        ) : null}

        {error ? (
          <>
            <h1 className="text-xl font-semibold text-red-400">Checkout could not start</h1>
            <p className="mt-3 text-zinc-300">{error}</p>
            <Link
              href="/dashboard"
              className="mt-8 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-zinc-800 px-5 py-3 font-medium transition hover:bg-zinc-700 sm:w-auto"
            >
              Return to dashboard
            </Link>
          </>
        ) : null}
      </div>
    </main>
  );
}

export default function UpgradePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-950 via-zinc-950 to-zinc-900 px-4 py-12 text-white sm:px-6 sm:py-16">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-purple-500 border-t-transparent" />
        </main>
      }
    >
      <UpgradeCheckout />
    </Suspense>
  );
}

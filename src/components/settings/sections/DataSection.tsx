"use client";

import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  buttonClass,
  dangerButtonClass,
  inputClass,
  Notice,
  Row,
  SectionTitle,
} from "@/components/settings/ui";

export function DataSection() {
  const clerk = useClerk();
  const [plan, setPlan] = useState<"free" | "pro" | "annual" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/subscription")
      .then((r) => r.json() as Promise<{ plan?: string }>)
      .then((d) => {
        if (!cancelled) setPlan(d.plan === "annual" ? "annual" : d.plan === "pro" ? "pro" : "free");
      })
      .catch(() => {
        if (!cancelled) setPlan("free");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const paid = plan === "pro" || plan === "annual";

  const exportHistory = async () => {
    setExporting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/captions/history/export");
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice({ kind: "warn", text: body.error ?? "Couldn't export your history." });
      } else {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `captionai-history-${new Date().toISOString().split("T")[0]}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }
    } catch {
      setNotice({ kind: "error", text: "Couldn't export your history." });
    }
    setExporting(false);
  };

  const deleteAccount = async () => {
    setDeleting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: confirmText }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        await clerk.signOut({ redirectUrl: "/" });
        return;
      }
      setNotice({ kind: "error", text: body.error ?? "Couldn't delete your account." });
    } catch {
      setNotice({ kind: "error", text: "Couldn't delete your account." });
    }
    setDeleting(false);
  };

  return (
    <div>
      {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}

      <SectionTitle>Your data</SectionTitle>
      <Row label="Export caption history" hint={paid ? "Download every saved caption as a CSV file." : "CSV export is a Pro feature."}>
        {paid ? (
          <button type="button" className={buttonClass} disabled={exporting} onClick={() => void exportHistory()}>
            {exporting ? "Exporting…" : "Export data"}
          </button>
        ) : (
          <Link href="/pricing" className={buttonClass}>
            Upgrade
          </Link>
        )}
      </Row>
      <Row label="Caption history" hint="See, favorite and delete past generations.">
        <Link href="/history" className={buttonClass}>
          Manage
        </Link>
      </Row>

      <SectionTitle>Delete account</SectionTitle>
      {paid ? (
        <Row
          label="Delete account"
          hint={
            <>
              To delete your account, cancel your subscription first.{" "}
              <Link href="/settings/billing" className="font-medium text-purple-700 underline dark:text-purple-300">
                Billing
              </Link>
            </>
          }
        >
          <button type="button" className={dangerButtonClass} disabled>
            Delete account
          </button>
        </Row>
      ) : (
        <Row
          label="Delete account"
          hint="Permanently deletes your captions, collections, usage and login. This can't be undone."
        >
          {confirmOpen ? (
            <>
              <input
                className={`${inputClass} sm:w-36`}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Type DELETE"
                aria-label="Type DELETE to confirm"
              />
              <button
                type="button"
                className={dangerButtonClass}
                disabled={confirmText !== "DELETE" || deleting}
                onClick={() => void deleteAccount()}
              >
                {deleting ? "Deleting…" : "Delete forever"}
              </button>
              <button type="button" className={buttonClass} onClick={() => setConfirmOpen(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className={dangerButtonClass} disabled={plan === null} onClick={() => setConfirmOpen(true)}>
              Delete account
            </button>
          )}
        </Row>
      )}
    </div>
  );
}

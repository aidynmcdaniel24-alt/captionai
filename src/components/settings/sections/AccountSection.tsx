"use client";

import { useClerk, useSession, useUser } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import { clerkAppearance } from "@/lib/clerk-appearance";
import {
  buttonClass,
  inputClass,
  Notice,
  primaryButtonClass,
  Row,
  SectionTitle,
} from "@/components/settings/ui";

type ClerkUser = NonNullable<ReturnType<typeof useUser>["user"]>;
type SessionWithActivitiesResource = Awaited<ReturnType<ClerkUser["getSessions"]>>[number];

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

function formatDate(d: Date | null | undefined) {
  if (!d) return "—";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function AccountSection() {
  const { user, isLoaded } = useUser();
  const { session: current } = useSession();
  const clerk = useClerk();
  const { theme } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingEmails, setSavingEmails] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [sessions, setSessions] = useState<SessionWithActivitiesResource[] | null>(null);

  useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fill the form once the Clerk user loads
    setFirstName(user.firstName ?? "");
    setLastName(user.lastName ?? "");
  }, [user]);

  const loadSessions = useCallback(async () => {
    if (!user) return;
    try {
      setSessions(await user.getSessions());
    } catch {
      setSessions([]);
    }
  }, [user]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; state is set after the response arrives
    void loadSessions();
  }, [loadSessions]);

  if (!isLoaded || !user) {
    return <div className="h-40 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" aria-busy />;
  }

  const saveName = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await user.update({ firstName: firstName.trim(), lastName: lastName.trim() });
      setNotice({ kind: "ok", text: "Name saved." });
    } catch {
      setNotice({ kind: "error", text: "Couldn't save your name. Try again." });
    }
    setSaving(false);
  };

  const scoreEmailsOn = user.unsafeMetadata?.scoreEmails !== false;

  const toggleScoreEmails = async () => {
    setNotice(null);
    setSavingEmails(true);
    try {
      await user.update({ unsafeMetadata: { ...user.unsafeMetadata, scoreEmails: !scoreEmailsOn } });
    } catch {
      setNotice({ kind: "error", text: "Couldn't change your email setting. Try again." });
    }
    setSavingEmails(false);
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > MAX_PHOTO_BYTES) {
      setNotice({ kind: "error", text: "Use a PNG, JPEG or WebP image up to 10 MB." });
      return;
    }
    setNotice(null);
    try {
      await user.setProfileImage({ file });
      setNotice({ kind: "ok", text: "Profile photo updated." });
    } catch {
      setNotice({ kind: "error", text: "Couldn't upload that photo. Try another image." });
    }
  };

  const revoke = async (s: SessionWithActivitiesResource) => {
    try {
      await s.revoke();
      await loadSessions();
    } catch {
      setNotice({ kind: "error", text: "Couldn't log that device out. Try again." });
    }
  };

  const revokeOthers = async () => {
    const others = (sessions ?? []).filter((s) => s.id !== current?.id);
    await Promise.allSettled(others.map((s) => s.revoke()));
    await loadSessions();
    setNotice({ kind: "ok", text: "Logged out of all other devices." });
  };

  const nameChanged = firstName.trim() !== (user.firstName ?? "") || lastName.trim() !== (user.lastName ?? "");
  const initials = (user.firstName?.[0] ?? user.primaryEmailAddress?.emailAddress?.[0] ?? "?").toUpperCase();

  return (
    <div>
      {!user.twoFactorEnabled ? (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/40 dark:bg-amber-950/30">
          <div>
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">Protect your account with two-step verification</p>
            <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-200/80">
              If someone gets your password, they still can&apos;t sign in without your phone or authenticator app.
            </p>
          </div>
          <button
            type="button"
            className={primaryButtonClass}
            onClick={() => clerk.openUserProfile({ appearance: clerkAppearance(theme) })}
          >
            Turn on
          </button>
        </div>
      ) : null}

      <SectionTitle>Profile</SectionTitle>
      {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}

      <Row label="Profile photo" hint="PNG, JPEG or WebP, up to 10 MB.">
        {user.hasImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- Clerk-hosted avatar
          <img src={user.imageUrl} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-purple-500/40" />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-600 text-lg font-semibold text-white">
            {initials}
          </span>
        )}
        <button type="button" className={buttonClass} onClick={() => fileRef.current?.click()}>
          Change
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            void onPhoto(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Row>

      <Row label="Full name">
        <input
          className={`${inputClass} sm:w-36`}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          placeholder="First"
          aria-label="First name"
          maxLength={60}
        />
        <input
          className={`${inputClass} sm:w-36`}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          placeholder="Last"
          aria-label="Last name"
          maxLength={60}
        />
        <button type="button" className={primaryButtonClass} disabled={!nameChanged || saving} onClick={() => void saveName()}>
          {saving ? "Saving…" : "Save"}
        </button>
      </Row>

      <Row label="Email" hint={user.primaryEmailAddress?.emailAddress ?? "—"}>
        <button
          type="button"
          className={buttonClass}
          onClick={() => clerk.openUserProfile({ appearance: clerkAppearance(theme) })}
        >
          Manage
        </button>
      </Row>

      <div id="emails" className="scroll-mt-24">
        <Row label="Score emails" hint="Get an email when a caption scores 80 or more. At most one a day.">
          <button
            type="button"
            role="switch"
            aria-checked={scoreEmailsOn}
            aria-label="Score emails"
            disabled={savingEmails}
            onClick={() => void toggleScoreEmails()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
              scoreEmailsOn ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
            }`}
          >
            <span
              aria-hidden
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${scoreEmailsOn ? "translate-x-[22px]" : "translate-x-0.5"}`}
            />
          </button>
        </Row>
      </div>

      <SectionTitle description="Devices that are signed in to your CaptionAI account.">Where you&apos;re logged in</SectionTitle>
      <div className="mt-3 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-medium">Device</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Location</th>
              <th className="px-3 py-2 font-medium">Last active</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {sessions === null ? (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-zinc-500">
                  Loading…
                </td>
              </tr>
            ) : (
              sessions.map((s) => {
                const a = s.latestActivity;
                const device = [a?.browserName, a?.deviceType].filter(Boolean).join(" · ") || "Unknown device";
                const place = [a?.city, a?.country].filter(Boolean).join(", ") || "—";
                const isCurrent = s.id === current?.id;
                return (
                  <tr key={s.id} className="text-zinc-800 dark:text-zinc-200">
                    <td className="px-3 py-2.5">
                      {device}
                      {isCurrent ? (
                        <span className="ml-2 rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
                          Current
                        </span>
                      ) : null}
                    </td>
                    <td className="hidden px-3 py-2.5 sm:table-cell">{place}</td>
                    <td className="px-3 py-2.5">{formatDate(s.lastActiveAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {isCurrent ? null : (
                        <button type="button" className="text-xs font-medium text-red-600 hover:underline dark:text-red-400" onClick={() => void revoke(s)}>
                          Log out
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {sessions && sessions.length > 1 ? (
        <div className="mt-3">
          <button type="button" className={buttonClass} onClick={() => void revokeOthers()}>
            Log out of all other devices
          </button>
        </div>
      ) : null}
    </div>
  );
}

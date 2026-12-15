"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "@/components/ThemeProvider";

const PLAN_LABEL = { free: "Free", pro: "Pro", annual: "Annual" } as const;
const MENU_WIDTH = 260;

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0" aria-hidden>
    {d}
  </svg>
);

const ICONS = {
  settings: icon(
    <>
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
    </>
  ),
  usage: icon(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.5 1.5" />
    </>
  ),
  billing: icon(
    <>
      <rect x="3" y="5" width="14" height="10" rx="2" />
      <path d="M3 8.5h14" />
    </>
  ),
  help: icon(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M8 8a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5M10 14h.01" />
    </>
  ),
  theme: icon(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 3a7 7 0 0 0 0 14Z" fill="currentColor" />
    </>
  ),
  upgrade: icon(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 13.5v-7M7 9l3-3 3 3" />
    </>
  ),
  logout: icon(<path d="M8 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3M12 13.5 15.5 10 12 6.5M15.5 10H8" />),
};

const itemClass =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-zinc-800 transition hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

function Avatar({ src, initial, size }: { src: string | null; initial: string; size: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- Clerk-hosted avatar
    <img src={src} alt="" className={`${size} rounded-full object-cover ring-2 ring-purple-500/40`} />
  ) : (
    <span className={`${size} flex items-center justify-center rounded-full bg-purple-600 text-sm font-semibold text-white`}>{initial}</span>
  );
}

/** Put the menu under the button, right-aligned, kept on screen. */
function place(el: HTMLElement): CSSProperties {
  const r = el.getBoundingClientRect();
  const width = Math.min(MENU_WIDTH, window.innerWidth - 24);
  return { top: r.bottom + 8, left: Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)), width };
}

/**
 * Profile button + menu (avatar, name and plan; menu with Settings, Usage,
 * Billing, Help, theme switch, Upgrade and Log out). Follows light/dark.
 */
export function ProfileMenu({ plan }: { plan: "free" | "pro" | "annual" | null }) {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const { theme, toggle } = useTheme();
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = position !== null;
  const close = useCallback(() => setPosition(null), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setPosition(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPosition(null);
        buttonRef.current?.focus();
      }
    };
    const reposition = () => {
      if (buttonRef.current) setPosition(place(buttonRef.current));
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  if (!isLoaded || !user) {
    return <span className="h-11 w-11 animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden />;
  }

  const name = user.fullName || user.firstName || user.username || "Account";
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  const initial = (user.firstName?.[0] ?? email[0] ?? "?").toUpperCase();
  const avatarSrc = user.hasImage ? user.imageUrl : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => setPosition(open ? null : place(e.currentTarget))}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 transition hover:bg-zinc-100 sm:pr-3 dark:hover:bg-zinc-800"
      >
        <Avatar src={avatarSrc} initial={initial} size="h-10 w-10" />
        <span className="hidden min-w-0 text-left sm:block">
          <span className="block max-w-[11rem] truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{name}</span>
          {plan ? <span className="block text-xs text-zinc-500 dark:text-zinc-400">{PLAN_LABEL[plan]} plan</span> : null}
        </span>
        <span aria-hidden className="hidden text-xs text-zinc-400 sm:inline">
          ▾
        </span>
      </button>

      {position
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label="Account menu"
              style={position}
              className="fixed z-[100] rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl shadow-black/10 dark:border-zinc-700 dark:bg-zinc-900 dark:shadow-black/40"
            >
              <div className="flex items-center gap-2.5 px-2.5 pb-2 pt-1.5">
                <Avatar src={avatarSrc} initial={initial} size="h-8 w-8" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{name}</p>
                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{email}</p>
                </div>
              </div>
              <div className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" />
              <Link role="menuitem" href="/settings" className={itemClass} onClick={close}>
                {ICONS.settings}Settings
              </Link>
              <Link role="menuitem" href="/settings/usage" className={itemClass} onClick={close}>
                {ICONS.usage}Usage
              </Link>
              <Link role="menuitem" href="/settings/billing" className={itemClass} onClick={close}>
                {ICONS.billing}Billing
              </Link>
              <Link role="menuitem" href="/support" className={itemClass} onClick={close}>
                {ICONS.help}Help &amp; support
              </Link>
              <button role="menuitemcheckbox" aria-checked={theme === "dark"} type="button" className={itemClass} onClick={toggle}>
                {ICONS.theme}
                <span className="flex-1">Dark mode</span>
                <span
                  aria-hidden
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${theme === "dark" ? "bg-purple-600" : "bg-zinc-300"}`}
                >
                  <span className={`h-4 w-4 rounded-full bg-white shadow transition ${theme === "dark" ? "translate-x-4" : "translate-x-0.5"}`} />
                </span>
              </button>
              {plan !== "annual" ? (
                <>
                  <div className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  <Link role="menuitem" href="/pricing" className={itemClass} onClick={close}>
                    {ICONS.upgrade}
                    {plan === "pro" ? "Upgrade to Annual" : "Upgrade plan"}
                  </Link>
                </>
              ) : null}
              <div className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" />
              <button role="menuitem" type="button" className={itemClass} onClick={() => void signOut({ redirectUrl: "/" })}>
                {ICONS.logout}Log out
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

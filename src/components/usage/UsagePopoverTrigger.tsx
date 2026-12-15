"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { UsagePopover } from "@/components/usage/UsagePopover";

const POPOVER_WIDTH = 320;
const GAP = 8;

/** Place the popup under (or above) the trigger, kept inside the screen. */
function popoverPosition(button: HTMLElement, placement: "below" | "above"): CSSProperties {
  const rect = button.getBoundingClientRect();
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - 32);
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16));
  return placement === "above"
    ? { bottom: window.innerHeight - rect.top + GAP, left }
    : { top: rect.bottom + GAP, left };
}

/**
 * A button that opens the "Plan usage limits" popup (5-hour + weekly bars,
 * See all → Settings → Usage). The popup is portaled to <body> so headers,
 * tab bars and cards can't cover it.
 */
export function UsagePopoverTrigger({
  label,
  className,
  placement = "below",
  children,
}: {
  label: string;
  className: string;
  placement?: "below" | "above";
  children: ReactNode;
}) {
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const open = position !== null;
  const close = useCallback(() => setPosition(null), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setPosition(null);
    };
    const reposition = () => {
      if (buttonRef.current) setPosition(popoverPosition(buttonRef.current, placement));
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, placement]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => setPosition(open ? null : popoverPosition(e.currentTarget, placement))}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className={className}
      >
        {children}
      </button>
      {position
        ? createPortal(<UsagePopover onClose={close} style={position} panelRef={panelRef} />, document.body)
        : null}
    </>
  );
}

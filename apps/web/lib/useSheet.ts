"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";

export type Snap = "peek" | "half" | "full";
const ORDER: Snap[] = ["peek", "half", "full"];
const DRAG_START_PX = 6;
/** How far a flick carries on, in ms of release velocity. */
const PROJECT_MS = 180;

const isPhone = () => matchMedia("(max-width: 760px)").matches;

/**
 * Bottom sheet for phones: follows the finger 1:1, can be caught mid-flight, and settles on the snap point
 * the flick was heading for. The whole sheet is the handle; only when fully open does its content scroll,
 * and pulling down from the top of the content moves the sheet again. On wide screens it does nothing. The `[data-peek]` element is what stays visible at "peek".
 */
export function useSheet(ref: RefObject<HTMLElement | null>, contentKey: unknown) {
  const [snap, setSnap] = useState<Snap>("peek");
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const drag = useRef<{ id: number; startY: number; from: number; active: boolean; fromTop: boolean; y: number; t: number; v: number } | null>(null);
  const dragged = useRef(false);

  const offsets = useCallback((): Record<Snap, number> => {
    const el = ref.current!;
    const h = el.offsetHeight;
    const peek = el.querySelector<HTMLElement>("[data-peek]");
    const visible = peek ? peek.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 160;
    el.parentElement!.style.setProperty("--peek", `${visible}px`);
    return { full: 0, half: Math.round(h * 0.42), peek: Math.max(0, h - visible) };
  }, [ref]);

  const settle = useCallback(
    (to: Snap, animate = true) => {
      const el = ref.current;
      if (!el) return;
      if (!isPhone()) {
        el.style.transform = el.style.transition = "";
        el.style.removeProperty("--hidden");
        return;
      }
      if (to !== "full") el.querySelector("[data-scroll]")?.scrollTo({ top: 0, behavior: animate ? "smooth" : "instant" });
      const y = offsets()[to];
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.style.transition = animate && !still ? "transform 420ms cubic-bezier(0.32, 0.72, 0, 1)" : "none";
      el.style.transform = `translateY(${y}px)`;
      el.style.setProperty("--hidden", `${y}px`);
    },
    [offsets, ref],
  );

  useEffect(() => settle(snap), [snap, contentKey, settle]);

  // Peek height follows its content (language, legend, slider) and the screen.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => !drag.current?.active && settle(snapRef.current, false));
    ro.observe(el);
    // A panel may come only once its data is loaded.
    let peek: Element | null = null;
    const follow = () => {
      const next = el.querySelector("[data-peek]");
      if (next === peek) return;
      if (peek) ro.unobserve(peek);
      if (next) ro.observe(next);
      peek = next;
    };
    follow();
    const mo = new MutationObserver(follow);
    mo.observe(el, { childList: true, subtree: true });
    return () => (ro.disconnect(), mo.disconnect());
  }, [ref, settle, contentKey]);

  // Claim a downward pull at the top of the content before the browser turns it into a scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      const d = drag.current;
      if (d && e.cancelable && (d.active || (d.fromTop && e.touches[0]!.clientY > d.startY))) e.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  }, [ref]);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    if (drag.current || !isPhone() || !e.isPrimary) return;
    const target = e.target as HTMLElement;
    if (target.closest("input[type=range]")) return;
    const el = ref.current!;
    const inContent = snapRef.current === "full" && !target.closest("[data-grab]");
    if (inContent && (el.querySelector("[data-scroll]")?.scrollTop ?? 0) > 0) return;
    drag.current = { id: e.pointerId, startY: e.clientY, from: new DOMMatrix(getComputedStyle(el).transform).m42, active: false, fromTop: inContent, y: e.clientY, t: e.timeStamp, v: 0 };
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      if (Math.abs(e.clientY - d.startY) < DRAG_START_PX) return;
      if (d.fromTop && e.clientY < d.startY) {
        drag.current = null; // upwards at full height is an ordinary scroll
        return;
      }
      d.active = dragged.current = true;
      d.startY = e.clientY;
      ref.current!.setPointerCapture(e.pointerId);
      ref.current!.style.transition = "none";
    }
    const max = offsets().peek;
    let y = d.from + e.clientY - d.startY;
    if (y < 0) y *= 0.2; // resist past the ends instead of stopping dead
    else if (y > max) y = max + (y - max) * 0.2;
    ref.current!.style.transform = `translateY(${y}px)`;
    const dt = e.timeStamp - d.t;
    if (dt > 0) d.v = 0.6 * ((e.clientY - d.y) / dt) + 0.4 * d.v;
    d.y = e.clientY;
    d.t = e.timeStamp;
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.active) return;
    const v = e.timeStamp - d.t > 80 ? 0 : d.v;
    const end = d.from + d.y - d.startY + v * PROJECT_MS;
    const o = offsets();
    const to = ORDER.reduce((a, b) => (Math.abs(o[b] - end) < Math.abs(o[a] - end) ? b : a));
    setSnap(to);
    settle(to);
  };

  // Keyboard and screen reader users must not land on something below the edge.
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    if (snapRef.current !== "full" && isPhone() && e.target.matches(":focus-visible") && !e.target.closest("[data-peek], [data-grab]")) setSnap("full");
  };

  return {
    snap,
    setSnap,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onFocus },
    /** A tap on the lowered sheet, beside its buttons, opens it. */
    open: (e: MouseEvent<HTMLElement>) => {
      if (dragged.current || snapRef.current !== "peek" || !isPhone() || (e.target as HTMLElement).closest("button, a, input, label, select")) return;
      setSnap("half");
    },
    /** For the grab button: tap or keyboard steps through the sizes. */
    toggle: () => {
      if (dragged.current) return;
      setSnap((s) => (s === "peek" ? "half" : s === "half" ? "full" : "peek"));
    },
  };
}

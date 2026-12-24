"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Camera } from "@puls/shared";
import { useLang } from "../lib/i18n";
import { cameraDirection, pictureUrl } from "./Cameras";
import { Icon } from "./Icons";

const REFRESH_MS = 60_000;

/** One camera beside the map or over the whole screen; swipe, arrows or arrow keys go to the next one along the road. */
export function CameraViewer({ cameras, id, onShow, onClose }: { cameras: Camera[]; id: string; onShow: (id: string) => void; onClose: () => void }) {
  const { t } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const track = useRef<HTMLUListElement>(null);
  const index = Math.max(0, cameras.findIndex((c) => c.id === id));
  const setIndex = (i: number) => cameras[i] && cameras[i]!.id !== id && onShow(cameras[i]!.id);
  const [full, setFull] = useState(false);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [, refresh] = useState(0);
  const at = useRef(index);
  /** Scrolling to a camera that is already chosen. */
  const moving = useRef(false);
  at.current = index;

  useEffect(() => {
    const el = track.current!;
    // Turning the phone changes the width: stay on the same camera.
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.scrollLeft = at.current * width;
    });
    ro.observe(el);
    const id = setInterval(() => {
      setBroken(new Set());
      refresh((n) => n + 1);
    }, REFRESH_MS);
    return () => {
      ro.disconnect();
      clearInterval(id);
    };
  }, []);

  useLayoutEffect(() => {
    const d = dialog.current!;
    const el = track.current!;
    if (d.open) d.close();
    if (full) d.showModal();
    else d.show();
    d.focus(); // not the first button: that would draw a ring around it
    el.scrollLeft = at.current * el.clientWidth;
  }, [full]);
  // Another camera chosen on the map.
  useEffect(() => {
    const el = track.current!;
    if (Math.round(el.scrollLeft / el.clientWidth) !== index && !moving.current) el.scrollLeft = index * el.clientWidth;
  }, [index]);

  const go = (step: number) => {
    const el = track.current!;
    const next = Math.min(cameras.length - 1, Math.max(0, at.current + step));
    if (next === at.current) return;
    at.current = next;
    moving.current = true;
    setIndex(next);
    el.scrollTo({ left: next * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  const settle = () => {
    const el = track.current!;
    moving.current = false;
    if (el.clientWidth) setIndex(Math.min(cameras.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
  };
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const current = cameras[index];
  // Events would otherwise reach the sheet and the page behind.
  const keep = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return createPortal(
    <dialog
      ref={dialog}
      tabIndex={-1}
      className={full ? "viewer" : "viewer docked"}
      aria-label={t.cameras}
      // Changing size closes and reopens it at once; that is not the end.
      onClose={() => !dialog.current?.open && onClose()}
      onCancel={(e) => {
        e.preventDefault();
        setFull(false);
      }}
      onPointerDown={keep}
      onPointerMove={keep}
      onPointerUp={keep}
      onFocus={keep}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          return full ? setFull(false) : onClose();
        }
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        go(e.key === "ArrowRight" ? 1 : -1);
      }}
    >
      <div className="viewer-head">
        <p aria-live="polite">
          <strong>{current?.title}</strong>
          <span>
            {index + 1} / {cameras.length}
          </span>
          {current && <span className="viewer-way">{cameraDirection(current, t)}</span>}
        </p>
        <button className="icon-btn" onClick={() => setFull(!full)} aria-label={full ? t.cameraSmall : t.cameraFull} title={full ? t.cameraSmall : t.cameraFull}>
          <Icon name={full ? "shrink" : "expand"} />
        </button>
        <button className="icon-btn" onClick={onClose} aria-label={t.close} title={t.close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="viewer-stage">
      <ul
        ref={track}
        className="viewer-track"
        onScroll={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(settle, 90);
        }}
      >
        {cameras.map((c, i) => (
          <li key={c.id} aria-hidden={i !== index}>
            {/* Only the neighbours load; the rest wait their turn. */}
            {Math.abs(i - index) <= 1 &&
              (broken.has(c.id) ? (
                <p>{t.cameraOff}</p>
              ) : (
                <img src={pictureUrl(c.url)} alt={t.cameraAlt(c.title)} referrerPolicy="no-referrer" draggable={false} onClick={() => !full && setFull(true)} onError={() => setBroken((b) => new Set(b).add(c.id))} />
              ))}
          </li>
        ))}
      </ul>
      {cameras.length > 1 && (
        <>
          <button className="viewer-step prev" onClick={() => go(-1)} disabled={index === 0} aria-label={t.cameraPrev} title={t.cameraPrev}>
            <Icon name="back" size={28} />
          </button>
          <button className="viewer-step next" onClick={() => go(1)} disabled={index === cameras.length - 1} aria-label={t.cameraNext} title={t.cameraNext}>
            <Icon name="back" size={28} />
          </button>
        </>
      )}
      </div>
    </dialog>,
    document.body,
  );
}

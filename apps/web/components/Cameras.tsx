"use client";

import { useEffect, useState } from "react";
import type { Camera } from "@puls/shared";
import { useLang } from "../lib/i18n";
import { CameraViewer } from "./CameraViewer";

/** Operators replace the pictures every few minutes; the minute keeps the browser from showing an old copy. */
export const pictureUrl = (url: string) => `${url}${url.includes("?") ? "&" : "?"}t=${Math.floor(Date.now() / 60_000)}`;

const REFRESH_MS = 2 * 60_000;

/** A row of road pictures to swipe through. A camera that sends nothing disappears. */
export function Cameras({ cameras, title }: { cameras: Camera[]; title: string }) {
  const { t } = useLang();
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = setInterval(() => refresh((n) => n + 1), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  const shown = cameras.filter((c) => !broken.has(c.id));
  if (shown.length === 0) return null;
  return (
    <section>
      <h3>
        {title} <span className="muted count">{shown.length}</span>
      </h3>
      <ul className="cams" data-swipe tabIndex={0} aria-label={title}>
        {shown.map((c) => (
          <li key={c.id}>
            <figure>
              <button type="button" onClick={() => setOpen(c.id)} aria-label={t.cameraOpen(c.title)}>
                <img src={pictureUrl(c.url)} alt={t.cameraAlt(c.title)} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => new Set(b).add(c.id))} />
              </button>
              <figcaption className="small">{c.title}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <p className="muted small">{t.camerasNote}</p>
      {open && <CameraViewer cameras={shown} startId={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

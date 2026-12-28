"use client";

import { useEffect, useState } from "react";
import type { Camera } from "@puls/shared";
import { useLang } from "../lib/i18n";

/** Operators replace the pictures every few minutes; the minute keeps the browser from showing an old copy. */
export const pictureUrl = (url: string) => `${url}${url.includes("?") ? "&" : "?"}t=${Math.floor(Date.now() / 60_000)}`;

/** Which way the picture looks, or at least which carriageway it stands by. */
export const cameraDirection = (c: Camera, t: ReturnType<typeof useLang>["t"]) => (c.looks ? t.cameraLooks(c.looks.to) : c.towards ? t.cameraWay(c.towards) : t.cameraWayUnknown);

const REFRESH_MS = 2 * 60_000;

/** A row of road pictures to swipe through. A camera that sends nothing disappears. */
export function Cameras({ cameras, title, onOpen, bare = false }: { bare?: boolean; cameras: Camera[]; title: string; onOpen: (id: string) => void }) {
  const { t } = useLang();
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = setInterval(() => refresh((n) => n + 1), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  const shown = cameras.filter((c) => !broken.has(c.id));
  if (shown.length === 0) return null;
  return (
    <section>
      {!bare && (
        <h3>
          {title} <span className="muted count">{shown.length}</span>
        </h3>
      )}
      <ul className="cams" data-swipe tabIndex={0} aria-label={title}>
        {shown.map((c) => (
          <li key={c.id}>
            <figure>
              <button type="button" onClick={() => onOpen(c.id)} aria-label={t.cameraOpen(c.title)}>
                <img src={pictureUrl(c.url)} alt={t.cameraAlt(c.title)} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => new Set(b).add(c.id))} />
              </button>
              <figcaption className="small">
                {c.title}
                {c.towards && <span className="muted">{cameraDirection(c, t)}</span>}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <p className="muted small">{t.camerasNote}</p>
    </section>
  );
}

"use client";

import { useLang } from "../lib/i18n";

export function Tolls() {
  const { t } = useLang();
  return (
    <main className="page">
      <h1>{t.tollsTitle}</h1>
      <p>{t.tollsPending}</p>
    </main>
  );
}
